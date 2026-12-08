import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, Recommendation, User } from "../src/db/models.ts";
import { addDays, todayIn } from "../src/domain/dates.ts";
import { processNextJob } from "../src/worker.ts";
import { csv, importCsv, mapping, newClient, signUp, startTestApp, stopTestApp, yesterday, type Agent } from "./helpers.ts";

let app: Awaited<ReturnType<typeof startTestApp>>;
let owner: Agent;
let path: string;

beforeAll(async () => {
  app = await startTestApp();
  owner = await signUp(app, "owner@example.com");
  path = await newClient(owner);
});
afterAll(stopTestApp);

const run = async (client: string, kind: "advisor" | "personas" | "reports", body: object = {}) => {
  const { jobId } = (await owner.post(`${client}/${kind}/runs`).send(body).expect(202)).body;
  await processNextJob(null);
  return (await owner.get(`${client}/jobs/${jobId}`).expect(200)).body;
};

describe("authentication", () => {
  it("requires sign-in and rejects foreign origins and form posts", async () => {
    await request(app).get("/api/v1/clients").expect(401);
    await request(app).get(path).expect(401);
    await owner.post("/api/v1/clients").set("Origin", "https://evil.example").send({ name: "X", profile: {} }).expect(403);
    await owner.post("/api/v1/clients").type("form").send("name=X").expect(415);
  });

  it("forbids caching of anything tied to a session, including errors and PDF downloads", async () => {
    const visitor = request.agent(app);
    const responses = [await visitor.get("/api/v1/auth/me").expect(401), await visitor.get("/api/v1/clients").expect(401)];
    responses.push(await visitor.post("/api/v1/auth/demo").send({}).expect(200));
    responses.push(await visitor.get("/api/v1/auth/me").expect(200));
    const clients = await visitor.get("/api/v1/clients").expect(200);
    const reports = `/api/v1/clients/${clients.body[0].id}/reports`;
    const list = await visitor.get(reports).expect(200);
    responses.push(clients, list, await visitor.get(`${reports}/${list.body[0].id}/pdf`).expect(200));
    responses.push(await visitor.post("/api/v1/clients").send({}).expect(403));
    for (const response of responses) expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrong = await request(app).post("/api/v1/auth/login").send({ email: "owner@example.com", password: "nope" }).expect(401);
    const unknown = await request(app).post("/api/v1/auth/login").send({ email: "no@example.com", password: "nope" }).expect(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it("stores only a password hash and refuses weak or duplicate registrations", async () => {
    const user = await User.findOne({ email: "owner@example.com" }).lean();
    expect(user!.passwordHash).toMatch(/^\$argon2/);
    const register = (email: string, password: string) =>
      request(app).post("/api/v1/auth/register").send({ name: "Asha", organizationName: "Agency", email, password });
    await register("new@example.com", "short").expect(400);
    await register("OWNER@example.com", "a-long-password").expect(409);
  });

  it("ends the session on sign-out", async () => {
    const agent = await signUp(app, "leaver@example.com");
    await agent.get("/api/v1/auth/me").expect(200);
    await agent.post("/api/v1/auth/logout").send({}).expect(200);
    await agent.get("/api/v1/clients").expect(401);
  });

  it("keeps the demo read-only but lets it download its sample report", async () => {
    const demo = request.agent(app);
    await demo.post("/api/v1/auth/demo").send({}).expect(200);
    const [client] = (await demo.get("/api/v1/clients").expect(200)).body;
    expect(client.openRecommendations).toBeGreaterThan(0);
    expect(client.reviewsDue).toBe(1);
    expect(client.snapshot.spend).toBeGreaterThan(0);
    const base = `/api/v1/clients/${client.id}`;
    for (const kind of ["advisor", "personas", "reports"]) await demo.post(`${base}/${kind}/runs`).send({}).expect(403);
    const personas = (await demo.get(`${base}/personas`).expect(200)).body;
    expect(personas).toHaveLength(2);
    expect(personas[0].generatedBy).toBe("sample");
    await demo.delete(`${base}/personas/${personas[0].id}`).expect(403);
    const [report] = (await demo.get(`${base}/reports`).expect(200)).body;
    await demo.get(`${base}/reports/${report.id}/pdf`).expect(200);
    await demo.get(path).expect(404);
  });
});

describe("agency data isolation", () => {
  it("never lets another organisation read or change a client or anything under it", async () => {
    const sample = `/api/v1/clients/${(await owner.post("/api/v1/clients/sample").send({}).expect(201)).body.id}`;
    const ids = {
      persona: (await owner.get(`${sample}/personas`)).body[0].id,
      report: (await owner.get(`${sample}/reports`)).body[0].id,
      recommendation: (await owner.get(`${sample}/recommendations`)).body[0].id,
      decision: (await owner.get(`${sample}/decisions`)).body[0].id,
    };
    const other = await signUp(app, "other@example.com");
    expect((await other.get("/api/v1/clients").expect(200)).body).toEqual([]);

    const reads = [
      "", "/sources", "/imports", "/analytics/summary", "/analytics/trend", "/analytics/channels", "/analytics/campaigns",
      "/analytics/funnel", "/analytics/findings", "/recommendations", "/decisions", "/personas", "/reports",
      `/reports/${ids.report}`, `/reports/${ids.report}/pdf`, "/jobs?type=advisor",
    ];
    for (const url of reads) await other.get(`${sample}${url}`).expect(404);
    for (const url of ["/advisor/runs", "/personas/runs", "/reports/runs", `/decisions/${ids.decision}/abandon`]) {
      await other.post(`${sample}${url}`).send({}).expect(404);
    }
    await other.post(`${sample}/recommendations/${ids.recommendation}/dismiss`).send({ reason: "not needed" }).expect(404);
    await other.delete(`${sample}/personas/${ids.persona}`).expect(404);
    await other.delete(`${sample}/reports/${ids.report}`).expect(404);
    await other.patch(sample).send({ name: "Taken", profile: {} }).expect(404);
    await other.post(`${sample}/imports`).send({ filename: "a.csv", csv: csv(2) }).expect(404);

    // Another organisation's record IDs are not usable through your own client either.
    const theirs = await newClient(other, { name: "Theirs", profile: {} });
    await other.get(`${theirs}/reports/${ids.report}`).expect(404);
    await other.get(`${theirs}/reports/${ids.report}/pdf`).expect(404);
    await other.delete(`${theirs}/personas/${ids.persona}`).expect(404);
    await other.post(`${theirs}/decisions/${ids.decision}/abandon`).send({}).expect(404);
    await other.post(`${theirs}/recommendations/${ids.recommendation}/dismiss`).send({ reason: "not needed" }).expect(404);
    // Nor through a different client of the same organisation.
    await owner.get(`${path}/reports/${ids.report}`).expect(404);
  });

  it("closes an archived client", async () => {
    const archived = await newClient(owner, { name: "Gone", profile: {} });
    await owner.post(`${archived}/archive`).send({}).expect(200);
    await owner.get(archived).expect(404);
    await owner.post(`${archived}/advisor/runs`).send({}).expect(404);
    expect((await Client.findById(archived.split("/").pop()))!.status).toBe("archived");
  });
});

describe("CSV import and duplicate prevention", () => {
  const totals = async (client: string) => (await owner.get(`${client}/analytics/summary`).expect(200)).body.metrics;
  const campaigns = async (client: string) => (await owner.get(`${client}/analytics/campaigns`).expect(200)).body.campaigns;
  const header = "Date,Campaign ID,Campaign,Spend";
  const columns = { date: "Date", campaignId: "Campaign ID", campaign: "Campaign", spend: "Spend" };
  const withId = { mapping: columns, dateFormat: "YYYY-MM-DD", defaultChannel: "meta" };
  const nameOnly = { ...withId, mapping: { date: "Date", campaign: "Campaign", spend: "Spend" } };

  it("replaces rather than adds when a file is imported again", async () => {
    const client = await newClient(owner);
    await importCsv(owner, client, csv(40));
    const first = await totals(client);
    await importCsv(owner, client, csv(40));
    expect((await totals(client)).spend.value).toBe(first.spend.value);
    expect(await campaigns(client)).toHaveLength(2);
  });

  it("keeps one campaign when an ID column appears or disappears between exports", async () => {
    const client = await newClient(owner);
    const date = yesterday();
    await importCsv(owner, client, `${header}\n${date},,Brand,100`, nameOnly);
    await importCsv(owner, client, `${header}\n${date},77,Brand,100`, withId);
    await importCsv(owner, client, `${header}\n${date},,Brand,150`, nameOnly);
    // Renamed in the ad platform: the ID still identifies it.
    await importCsv(owner, client, `${header}\n${date},77,Brand (new name),150`, withId);
    expect(await campaigns(client)).toHaveLength(1);
    expect((await totals(client)).spend.value).toBe(15_000);
  });

  it("refuses to guess between two campaigns with the same name", async () => {
    const client = await newClient(owner);
    const date = yesterday();
    await importCsv(owner, client, `${header}\n${date},1,Brand,100\n${date},2,Brand,200`, withId);
    const result = await importCsv(owner, client, `${header}\n${date},,Brand,50`, nameOnly);
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe("AMBIGUOUS_CAMPAIGN");
    expect((await totals(client)).spend.value).toBe(30_000);
  });

  it("does not blank columns that a narrower file leaves out", async () => {
    const client = await newClient(owner);
    await importCsv(owner, client, csv(10));
    const before = await totals(client);
    const spendOnly = ["Date,Campaign,Spend", ...csv(10).split("\n").slice(1).map((l) => l.split(",").slice(0, 3).join(","))].join("\n");
    await importCsv(owner, client, spendOnly, { ...mapping, mapping: { date: "Date", campaign: "Campaign", spend: "Spend" } });
    expect((await totals(client)).leads.value).toBe(before.leads.value);
  });

  it("warns when the same campaign name already exists on another channel", async () => {
    const client = await newClient(owner);
    await importCsv(owner, client, `Date,Campaign,Spend\n${yesterday()},Brand,100`, nameOnly);
    const upload = await owner.post(`${client}/imports`).send({ filename: "b.csv", csv: `Date,Campaign,Spend\n${yesterday()},Brand,100` });
    const preview = await owner
      .post(`${client}/imports/${upload.body.id}/preview`)
      .send({ ...nameOnly, defaultChannel: "google_search" })
      .expect(200);
    expect(preview.body.warnings[0]).toContain("Brand");
  });

  it("commits an upload only once", async () => {
    const client = await newClient(owner);
    const upload = await owner.post(`${client}/imports`).send({ filename: "a.csv", csv: csv(3) }).expect(201);
    await owner.post(`${client}/imports/${upload.body.id}/commit`).send(mapping).expect(200);
    await owner.post(`${client}/imports/${upload.body.id}/commit`).send(mapping).expect(409);
  });
});

describe("analytics", () => {
  let client: string;
  beforeAll(async () => {
    client = await newClient(owner, { name: "Numbers", profile: { monthlyBudgetMinor: 10_000_000 } });
    await importCsv(owner, client, csv(45));
  });

  it("matches totals and ratios worked out by hand", async () => {
    const { metrics, comparable } = (await owner.get(`${client}/analytics/summary`).expect(200)).body;
    // 30 days × (₹1,000 + ₹900), 20 leads, 550 clicks and 35,000 impressions a day.
    expect(metrics.spend.value).toBe(5_700_000);
    expect(metrics.leads.value).toBe(600);
    expect(metrics.cpl.value).toBe(9_500);
    expect(metrics.cpc.value).toBe(Math.round(190_000 / 550));
    expect(metrics.ctr.value).toBeCloseTo(550 / 35_000);
    // Only 15 of the previous 30 days have data, so no change is claimed.
    expect(comparable).toBe(false);
    expect(metrics.spend.changePct).toBeNull();
  });

  it("compares with a fully covered previous period", async () => {
    const to = yesterday();
    const body = (await owner.get(`${client}/analytics/summary`).query({ from: addDays(to, -6), to }).expect(200)).body;
    expect(body.comparable).toBe(true);
    expect(body.metrics.spend.changePct).toBeCloseTo(0);
  });

  it("splits channel shares and funnel rates", async () => {
    const channels = (await owner.get(`${client}/analytics/channels`).expect(200)).body.performance;
    expect(channels).toEqual([expect.objectContaining({ channel: "meta", spendShare: 1, resultShare: 1, results: 600 })]);
    const { stages } = (await owner.get(`${client}/analytics/funnel`).expect(200)).body;
    expect(stages.map((s: { key: string }) => s.key)).toEqual(["impressions", "clicks", "leads"]);
    expect(stages[2].rateFromPrevious).toBeCloseTo(20 / 550);
  });

  it("paces the month's spend against the budget", async () => {
    const { budget } = (await owner.get(`${client}/analytics/summary`).expect(200)).body;
    expect(budget.spentMinor).toBe(budget.daysElapsed * 190_000);
    expect(budget.pace).toBeCloseTo(budget.spentMinor / ((10_000_000 * budget.daysElapsed) / budget.daysInMonth));
  });
});

describe("the decision loop", () => {
  beforeAll(async () => {
    await importCsv(owner, path, csv(60));
  });

  it("advises, records a decision and reviews it", async () => {
    const { jobId } = (await owner.post(`${path}/advisor/runs`).send({}).expect(202)).body;
    await owner.post(`${path}/advisor/runs`).send({}).expect(409);
    expect((await owner.get(`${path}/jobs?type=advisor`)).body).toMatchObject({ id: jobId, status: "queued" });
    await processNextJob(null);
    expect((await owner.get(`${path}/jobs/${jobId}`).expect(200)).body.status).toBe("succeeded");

    const [rec] = (await owner.get(`${path}/recommendations`).expect(200)).body;
    expect(rec.generatedBy).toBe("rules");
    expect(rec.steps.length).toBeGreaterThan(0);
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

  it("does not bring back dismissed advice on the next run", async () => {
    const client = await newClient(owner);
    await importCsv(owner, client, csv(30));
    await run(client, "advisor");
    const before = (await owner.get(`${client}/recommendations`)).body;
    expect(before.length).toBeGreaterThan(0);
    for (const rec of before) {
      await owner.post(`${client}/recommendations/${rec.id}/dismiss`).send({ reason: "Client wants it kept" }).expect(200);
    }
    const job = await run(client, "advisor");
    expect(job.result.created).toBe(0);
    expect(await Recommendation.countDocuments({ clientId: client.split("/").pop(), status: "new" })).toBe(0);
  });

  it("lists advice with the most money at stake first", async () => {
    const sample = `/api/v1/clients/${(await owner.post("/api/v1/clients/sample").send({}).expect(201)).body.id}`;
    const stakes = (await owner.get(`${sample}/recommendations`)).body.map((r: { spendAtStakeMinor: number }) => r.spendAtStakeMinor);
    expect(stakes.length).toBeGreaterThan(2);
    expect(stakes).toEqual([...stakes].sort((a, b) => b - a));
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
});

describe("personas and reports without an AI key", () => {
  it("drafts an outline persona that claims nothing as measured about people", async () => {
    const client = await newClient(owner, { name: "Bakery", profile: { industry: "Bakery", locations: "Nashik" } });
    const job = await run(client, "personas");
    expect(job).toMatchObject({ status: "succeeded", result: { created: 1, generatedBy: "rules" } });
    const [persona] = (await owner.get(`${client}/personas`)).body;
    expect(persona.characteristics[0].basis).toBe("sourced");
    expect(persona.painPoints[0].basis).toBe("hypothesis");
    // Running again replaces the set instead of piling up.
    await run(client, "personas");
    expect((await owner.get(`${client}/personas`)).body).toHaveLength(1);
  });

  it("explains what is missing instead of inventing", async () => {
    const empty = await newClient(owner);
    expect((await run(empty, "personas")).error).toMatch(/Describe the business/);
    expect((await run(empty, "reports")).error).toMatch(/no campaign data/);
  });

  it("builds a report with evidence on every paragraph and exports it as PDF", async () => {
    const client = await newClient(owner, { name: "Report Co", profile: { industry: "Retail" } });
    await importCsv(owner, client, csv(60));
    const job = await run(client, "reports");
    expect(job.status).toBe("succeeded");
    const report = (await owner.get(`${client}/reports/${job.result.reportId}`).expect(200)).body;
    expect(report.kpis.find((k: { key: string }) => k.key === "cpl").value).toBe(9_500);
    const blocks = Object.values(report.commentary).flat() as { evidence: { type: string }[] }[];
    expect(blocks.length).toBeGreaterThan(2);
    expect(blocks.every((b) => b.evidence.some((e) => e.type !== "hypothesis"))).toBe(true);

    const pdf = await owner.get(`${client}/reports/${report.id}/pdf`).buffer(true).parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => done(null, Buffer.concat(chunks)));
    });
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.headers["content-disposition"]).toContain("report-co-");
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");

    await owner.delete(`${client}/reports/${report.id}`).expect(200);
    await owner.get(`${client}/reports/${report.id}`).expect(404);
  });
});
