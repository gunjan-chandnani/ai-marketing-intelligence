import { randomUUID } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claudeAdvisor, type AdvisorInput } from "../src/ai/advisor.ts";
import { ruleAdvisor } from "../src/ai/rule-advisor.ts";
import { createApp } from "../src/app.ts";
import { AiRun, allModels } from "../src/db/models.ts";
import { addDays, todayIn } from "../src/domain/dates.ts";
import { processNextJob } from "../src/worker.ts";

// A throwaway database, created for this run and dropped afterwards.
const database = `ami_test_${randomUUID().slice(0, 8)}`;
const base = process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017";
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  await mongoose.connect(`${base}/${database}`);
  await Promise.all(allModels.map((m) => m.init()));
  app = createApp({ aiEnabled: false });
});

afterAll(async () => {
  await mongoose.connection.db!.dropDatabase();
  await mongoose.disconnect();
});

async function signUp(email: string) {
  const agent = request.agent(app);
  await agent
    .post("/api/v1/auth/register")
    .send({ name: "Test User", organizationName: "Test Agency", email, password: "a-long-password" })
    .expect(201);
  return agent;
}

const csv = (days: number) => {
  const lines = ["Date,Campaign,Spend,Impressions,Clicks,Leads"];
  const end = addDays(todayIn(), -1);
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(end, -i);
    lines.push(`${date},Good,1000,20000,400,20`, `${date},Waste,900,15000,150,0`);
  }
  return lines.join("\n");
};
const mapping = {
  mapping: { date: "Date", campaign: "Campaign", spend: "Spend", impressions: "Impressions", clicks: "Clicks", leads: "Leads" },
  dateFormat: "YYYY-MM-DD",
  defaultChannel: "meta",
};

describe("API", () => {
  let owner: Awaited<ReturnType<typeof signUp>>;
  let clientId: string;
  let path: string;

  beforeAll(async () => {
    owner = await signUp("owner@example.com");
    const created = await owner.post("/api/v1/clients").send({ name: "Acme", profile: {} }).expect(201);
    clientId = created.body.id;
    path = `/api/v1/clients/${clientId}`;
  });

  const importFile = async () => {
    const upload = await owner.post(`${path}/imports`).send({ filename: "a.csv", csv: csv(60) }).expect(201);
    await owner.post(`${path}/imports/${upload.body.id}/commit`).send(mapping).expect(200);
  };

  it("requires sign-in and rejects wrong passwords and foreign origins", async () => {
    await request(app).get("/api/v1/clients").expect(401);
    await request(app).post("/api/v1/auth/login").send({ email: "owner@example.com", password: "nope" }).expect(401);
    await owner.post("/api/v1/clients").set("Origin", "https://evil.example").send({ name: "X", profile: {} }).expect(403);
    await owner.post("/api/v1/clients").type("form").send("name=X").expect(415);
  });

  it("never shows one organisation's client to another", async () => {
    const other = await signUp("other@example.com");
    expect((await other.get("/api/v1/clients").expect(200)).body).toEqual([]);
    for (const url of ["", "/sources", "/imports", "/analytics/summary", "/recommendations", "/decisions"]) {
      await other.get(`${path}${url}`).expect(404);
    }
    await other.post(`${path}/advisor/runs`).send({}).expect(404);
    await other.post(`${path}/imports`).send({ filename: "a.csv", csv: csv(2) }).expect(404);
  });

  it("does not double count when the same file is imported again", async () => {
    await importFile();
    const first = (await owner.get(`${path}/analytics/summary`).expect(200)).body.metrics;
    await importFile();
    const second = (await owner.get(`${path}/analytics/summary`).expect(200)).body.metrics;
    expect(first.spend.value).toBe(30 * 190_000);
    expect(second.spend.value).toBe(first.spend.value);
    expect(second.cpl.value).toBe(9_500);
  });

  it("runs the whole loop: advise, decide, review", async () => {
    const { jobId } = (await owner.post(`${path}/advisor/runs`).send({}).expect(202)).body;
    await owner.post(`${path}/advisor/runs`).send({}).expect(409);
    await processNextJob(ruleAdvisor);
    expect((await owner.get(`${path}/jobs/${jobId}`).expect(200)).body.status).toBe("succeeded");

    const [rec] = (await owner.get(`${path}/recommendations`).expect(200)).body;
    expect(rec.generatedBy).toBe("rules");
    expect(rec.evidence.some((e: { type: string }) => e.type === "measured")).toBe(true);

    // A past start date, so the review period already has data.
    const startDate = addDays(todayIn(), -15);
    const accept = { scopeLevel: "client", targetValue: 9_000, startDate, reviewDate: addDays(startDate, 14) };
    const options = await owner
      .get(`${path}/recommendations/${rec.id}/target-options`)
      .query({ ...accept, scopeLevel: "campaign" })
      .expect(200);
    // The account-wide reference is measured across all campaigns, not copied from the campaign baseline.
    const account = options.body.options.find((o: { label: string }) => o.label === "Match the whole account");
    expect(account.value).toBe(9_500);
    expect(options.body.baseline.value).not.toBe(9_500);
    const { id } = (await owner.post(`${path}/recommendations/${rec.id}/accept`).send(accept).expect(201)).body;
    await owner.post(`${path}/recommendations/${rec.id}/accept`).send(accept).expect(409);

    const [decision] = (await owner.get(`${path}/decisions`).expect(200)).body;
    expect(decision).toMatchObject({ id, due: true, baseline: { value: 9_500 } });

    const review = await owner.post(`${path}/decisions/${id}/review`).send({ notes: "done" }).expect(200);
    expect(review.body.verdict).toBe("not_met");
  });

  it("will not review before the review date", async () => {
    const startDate = todayIn();
    const { id } = (
      await owner
        .post(`${path}/decisions`)
        .send({ title: "Manual", hypothesis: "Test it", metricKey: "cpl", direction: "decrease", targetValue: 1, startDate, reviewDate: addDays(startDate, 14) })
        .expect(201)
    ).body;
    await owner.post(`${path}/decisions/${id}/review`).send({}).expect(409);
  });

  it("keeps the demo read-only", async () => {
    const demo = request.agent(app);
    await demo.post("/api/v1/auth/demo").send({}).expect(200);
    const [client] = (await demo.get("/api/v1/clients").expect(200)).body;
    expect(client.openRecommendations).toBeGreaterThan(0);
    expect(client.reviewsDue).toBe(1);
    await demo.post(`/api/v1/clients/${client.id}/advisor/runs`).send({}).expect(403);
    await demo.get(path).expect(404);
  });

  /** Stands in for the network only; request building, parsing and checks are the real code. */
  function fakeClaude(reply: (data: AdvisorInput) => unknown, stop_reason = "end_turn") {
    const requests: Record<string, unknown>[] = [];
    const client = {
      beta: {
        messages: {
          create: async (body: { messages: { content: string }[] }) => {
            requests.push(body);
            const json = body.messages[0]!.content.match(/<data>\n(.*)\n<\/data>/)![1]!;
            return {
              model: "claude-opus-5-5",
              stop_reason,
              usage: { input_tokens: 1000, output_tokens: 500 },
              content: [{ type: "text", text: JSON.stringify(reply(JSON.parse(json))) }],
            };
          },
        },
      },
    } as unknown as Anthropic;
    return { advisor: claudeAdvisor(client), requests };
  }

  const answer = (reasoning: string) => (data: AdvisorInput) => ({
    recommendations: [
      {
        findingRef: data.findings[0]!.ref,
        kind: "optimisation",
        title: "Pause the weak campaign",
        action: "Move the budget.",
        reasoning,
        effort: "low",
        metricKey: "cpl",
        evidenceRefs: [data.findings[0]!.evidence[0]!.ref],
        hypotheses: [],
      },
    ],
    dataGaps: [],
  });

  const runWith = async (advisor: Parameters<typeof processNextJob>[0]) => {
    const client = (await owner.post("/api/v1/clients/sample").send({}).expect(201)).body.id;
    const { jobId } = (await owner.post(`/api/v1/clients/${client}/advisor/runs`).send({}).expect(202)).body;
    await processNextJob(advisor);
    return { client, job: (await owner.get(`/api/v1/clients/${client}/jobs/${jobId}`)).body };
  };

  it("saves valid Claude advice and records its cost", async () => {
    const { advisor, requests } = fakeClaude(answer("It produces no leads."));
    const { client, job } = await runWith(advisor);
    expect(job.result).toMatchObject({ created: 1, generatedBy: "ai" });
    const [rec] = (await owner.get(`/api/v1/clients/${client}/recommendations`)).body;
    expect(rec.generatedBy).toBe("ai");
    expect(requests[0]).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default" });
    expect((await AiRun.findOne({ status: "ok" }))!.costUsd).toBeCloseTo(0.014);
  });

  it("retries once, then drops advice that types its own figures", async () => {
    const { advisor, requests } = fakeClaude(answer("This will cut cost by 30%."));
    const { job } = await runWith(advisor);
    expect(requests).toHaveLength(2);
    expect(job.result).toMatchObject({ created: 0, rejected: 1 });
  });

  it("reports a declined request as a failed job", async () => {
    const { job } = await runWith(fakeClaude(answer("x"), "refusal").advisor);
    expect(job).toMatchObject({ status: "failed", error: "Claude declined this request" });
  });
});
