/**
 * The AI features end to end, using the real Anthropic SDK. Only the network is replaced:
 * a fake `fetch` returns the same server-sent events the API streams.
 */
import Anthropic from "@anthropic-ai/sdk";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { claudeGenerator } from "../src/ai/claude.ts";
import { config } from "../src/config.ts";
import { AiRun } from "../src/db/models.ts";
import { processNextJob } from "../src/worker.ts";
import { signUp, startTestApp, stopTestApp, type Agent } from "./helpers.ts";

let owner: Agent;
beforeAll(async () => {
  owner = await signUp(await startTestApp(), "ai@example.com");
});
afterAll(stopTestApp);
const budget = config.AI_MONTHLY_BUDGET_USD;
afterEach(async () => {
  config.AI_MONTHLY_BUDGET_USD = budget;
  await AiRun.deleteMany({});
});

/** What the prompt sent to the model, as the fake model sees it. */
interface Data {
  business: { id: string; statement: string }[];
  measured: { id: string; statement: string }[];
  findings: { ref: string; evidence: { id: string }[] }[];
  dismissed?: unknown[];
}
interface Sent {
  body: Record<string, unknown> & { system: string; messages: { content: string }[] };
  headers: Headers;
}

const events = (text: string, stopReason: string) =>
  [
    ["message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, usage: { input_tokens: 1000, output_tokens: 1 } } }],
    ["content_block_start", { index: 0, content_block: { type: "text", text: "" } }],
    ["content_block_delta", { index: 0, delta: { type: "text_delta", text } }],
    ["content_block_stop", { index: 0 }],
    ["message_delta", { delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 500 } }],
    ["message_stop", {}],
  ]
    .map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...(data as object) })}\n\n`)
    .join("");

function fakeClaude(reply: (data: Data, attempt: number) => unknown, options: { stop?: string; status?: number } = {}) {
  const sent: Sent[] = [];
  const fetch = async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init!.body));
    sent.push({ body, headers: new Headers(init!.headers) });
    if (options.status) {
      return new Response(JSON.stringify({ type: "error", error: { type: "api_error", message: "nope" } }), {
        status: options.status,
        headers: { "content-type": "application/json" },
      });
    }
    const data = JSON.parse(body.messages[0].content.match(/<data>\n([\s\S]*)\n<\/data>/)[1]);
    const output = reply(data, sent.length);
    const text = typeof output === "string" ? output : JSON.stringify(output);
    return new Response(events(text, options.stop ?? "end_turn"), { headers: { "content-type": "text/event-stream" } });
  };
  const generator = claudeGenerator(new Anthropic({ apiKey: "test-key", maxRetries: 0, fetch: fetch as typeof globalThis.fetch }));
  return { generator, sent };
}

type Kind = "advisor" | "personas" | "reports";

async function run(kind: Kind, fake: ReturnType<typeof fakeClaude>, client?: string) {
  client ??= `/api/v1/clients/${(await owner.post("/api/v1/clients/sample").send({}).expect(201)).body.id}`;
  const { jobId } = (await owner.post(`${client}/${kind}/runs`).send({}).expect(202)).body;
  await processNextJob(fake.generator);
  return { client, job: (await owner.get(`${client}/jobs/${jobId}`).expect(200)).body };
}

const advice = (reasoning: string, extra: object = {}) => (data: Data) => ({
  recommendations: [
    {
      findingRef: data.findings[0]!.ref,
      kind: "optimisation",
      title: "Pause the weak campaign",
      action: "Move the budget.",
      steps: ["Pause it.", "Check the cost next week."],
      reasoning,
      effort: "low",
      metricKey: "cpl",
      evidenceRefs: [data.findings[0]!.evidence[0]!.id, data.business[0]!.id],
      hypotheses: ["The audience may be too broad."],
      ...extra,
    },
  ],
  dataGaps: ["No call tracking."],
});

describe("advisor", () => {
  it("sends the client's own data and saves advice with all three evidence types", async () => {
    const fake = fakeClaude(advice("It brings no leads."));
    const { client, job } = await run("advisor", fake);
    expect(job.result).toMatchObject({ created: 1, rejected: 0, generatedBy: "ai", dataGaps: ["No call tracking."] });

    const [{ body, headers }] = fake.sent as [Sent];
    expect(body).toMatchObject({ model: "claude-opus-5-5", stream: true, fallbacks: "default" });
    expect(headers.get("anthropic-beta")).toContain("server-side-fallback");
    expect(body.output_config).toMatchObject({ effort: "medium", format: { type: "json_schema" } });
    expect(body.system).toContain("never write a number");
    expect(body.messages[0]!.content).toContain("Hinjawadi");
    expect(body.messages[0]!.content).toContain("Whole account. Cost per lead");

    const [rec] = (await owner.get(`${client}/recommendations`)).body;
    expect(rec).toMatchObject({ generatedBy: "ai", steps: ["Pause it.", "Check the cost next week."] });
    expect(rec.evidence.map((e: { type: string }) => e.type)).toEqual(["measured", "sourced", "hypothesis"]);
    const [logged] = await AiRun.find().lean();
    expect(logged).toMatchObject({ task: "advisor", status: "ok", inputTokens: 1000, outputTokens: 500 });
    expect(logged!.costUsd).toBeCloseTo(0.014);
  });

  it("retries once with the reason, then drops advice that states its own figures", async () => {
    const fake = fakeClaude(advice("This will cut cost by thirty percent."));
    const { job } = await run("advisor", fake);
    expect(fake.sent).toHaveLength(2);
    expect(fake.sent[1]!.body.messages[0]!.content).toContain("Text states a figure");
    expect(job).toMatchObject({ status: "succeeded", result: { created: 0, rejected: 1 } });
    expect(await AiRun.countDocuments()).toBe(2);
  });

  it("keeps the retry's answer when it is clean", async () => {
    const fake = fakeClaude((data, attempt) => advice(attempt === 1 ? "Costs ₹900 a day." : "Costs more than the rest.")(data));
    const { job } = await run("advisor", fake);
    expect(job.result).toMatchObject({ created: 1, rejected: 0 });
  });

  it("rejects invented evidence", async () => {
    const { job } = await run("advisor", fakeClaude(advice("Fine.", { evidenceRefs: ["M999"] })));
    expect(job.result).toMatchObject({ created: 0, rejected: 1 });
  });

  it.each([
    ["a declined request", { stop: "refusal" }, "", "Claude declined this request"],
    ["a cut-off answer", { stop: "max_tokens" }, '{"recommendations":[', "Claude's answer was cut off"],
    ["text that is not JSON", {}, "Sorry, here is some prose.", "Claude returned an unreadable answer"],
    ["the wrong shape", {}, '{"hello":"world"}', /unreadable|unexpected/],
  ])("fails the job clearly on %s, and still records the cost", async (_label, options, text, message) => {
    const { job } = await run("advisor", fakeClaude(() => text, options));
    expect(job.status).toBe("failed");
    expect(job.error).toMatch(message);
    const [logged] = await AiRun.find().lean();
    expect(logged!.status).toBe("failed");
    expect(logged!.costUsd).toBeGreaterThan(0);
  });

  it.each([
    [401, "The Claude API key was rejected"],
    [403, "The Claude API key is not allowed to use this model"],
    [429, "Claude is rate limiting requests. Try again shortly"],
    [529, "The Claude API request failed. Try again shortly"],
  ])("explains an HTTP %i without leaking details, and keeps earlier advice", async (status, message) => {
    const { client, job } = await run("advisor", fakeClaude(() => "", { status }));
    expect(job).toMatchObject({ status: "failed", error: message });
    expect((await owner.get(`${client}/recommendations`)).body.length).toBeGreaterThan(0);
  });

  it("stops before calling when the monthly budget is spent", async () => {
    config.AI_MONTHLY_BUDGET_USD = 0;
    const fake = fakeClaude(advice("x"));
    const { job } = await run("advisor", fake);
    expect(job.error).toBe("This month's AI budget has been used up");
    expect(fake.sent).toHaveLength(0);
  });
});

describe("personas", () => {
  const persona = (data: Data, name = "Priya") => ({
    name,
    summary: "Furnishing a first home.",
    ageRange: "25-34",
    characteristics: [{ text: "Owns a new flat.", sourceRefs: [data.business[0]!.id] }],
    painPoints: [
      { text: "Fears a growing bill.", sourceRefs: ["S999"] },
      { text: "Loses 40% of weekends to contractors.", sourceRefs: [] },
    ],
    interests: [],
    motivations: [{ text: "Wants to move in soon.", sourceRefs: [data.measured[0]!.id] }],
    channels: [{ channel: "meta", reason: "Browses reels." }],
    messageAngles: ["One team, one quote."],
    validationSteps: ["Interview recent buyers."],
  });

  it("decides what is sourced itself and adds the measured channel facts", async () => {
    const { client, job } = await run("personas", fakeClaude((data) => ({ personas: [persona(data)], dataGaps: [] })));
    expect(job.result).toMatchObject({ created: 1, generatedBy: "ai" });
    const personas = (await owner.get(`${client}/personas`)).body;
    expect(personas).toHaveLength(1);
    const [saved] = personas;
    expect(saved.characteristics[0].basis).toBe("sourced");
    // A citation that doesn't exist, or points at campaign figures, is not a source about people.
    expect(saved.painPoints).toEqual([{ text: "Fears a growing bill.", basis: "hypothesis", sources: [] }]);
    expect(saved.motivations[0].basis).toBe("hypothesis");
    expect(saved.channels[0].measured).toMatch(/of spend/);
  });

  it("keeps the existing personas when nothing passes the checks", async () => {
    const fake = fakeClaude((data) => ({ personas: [persona(data, "The 30-year-old")], dataGaps: [] }));
    const { client, job } = await run("personas", fake);
    expect(job.status).toBe("failed");
    expect(fake.sent).toHaveLength(2);
    expect((await owner.get(`${client}/personas`)).body[0].generatedBy).toBe("sample");
  });
});

describe("report", () => {
  const block = (title: string, text: string, evidenceRefs: string[]) => ({ title, text, evidenceRefs, hypotheses: [] });

  it("saves only commentary that cites real evidence and states no figures", async () => {
    const fake = fakeClaude((data) => ({
      summary: [block("Overview", "Lead cost is the thing to watch.", [data.measured[0]!.id])],
      channelAnalysis: [block("Unsupported", "Looks good.", [])],
      campaignAnalysis: [block("Invented", "Cost is ₹12.", [data.findings[0]!.evidence[0]!.id])],
      opportunities: [block("Made up", "Try radio.", ["M999"])],
      nextSteps: [block("First", "Fix the weakest campaign.", [data.findings[0]!.evidence[0]!.id])],
      dataGaps: [],
    }));
    const { client, job } = await run("reports", fake);
    expect(job.result).toMatchObject({ generatedBy: "ai", rejected: 3 });
    const report = (await owner.get(`${client}/reports/${job.result.reportId}`)).body;
    expect(report.generatedBy).toBe("ai");
    expect(report.commentary.summary).toHaveLength(1);
    expect(report.commentary.channelAnalysis).toEqual([]);
    expect(report.commentary.campaignAnalysis).toEqual([]);
    expect(report.commentary.nextSteps).toHaveLength(1);
    expect(report.channels.length).toBeGreaterThan(0);
  });

  it("creates no report when Claude fails", async () => {
    const { client, job } = await run("reports", fakeClaude(() => "", { status: 500 }));
    expect(job.status).toBe("failed");
    // Only the rule-based sample report is there.
    expect((await owner.get(`${client}/reports`)).body).toHaveLength(1);
  });
});
