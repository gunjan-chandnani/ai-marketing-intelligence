/**
 * The AI features end to end through the real Gemini adapter. Only the network is replaced:
 * a fake `fetch` returns responses in the shape of Gemini's REST API. No call leaves the machine.
 */
import { inspect } from "node:util";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createProvider } from "../src/ai/index.ts";
import { geminiProvider } from "../src/ai/providers/gemini.ts";
import { config } from "../src/config.ts";
import { AiRun } from "../src/db/models.ts";
import { processNextJob } from "../src/worker.ts";
import { csv, importCsv, newClient, signUp, startTestApp, stopTestApp, type Agent } from "./helpers.ts";

let owner: Agent;
beforeAll(async () => {
  owner = await signUp(await startTestApp(), "ai@example.com");
});
afterAll(stopTestApp);
const saved = { ...config };
afterEach(async () => {
  Object.assign(config, saved);
  await AiRun.deleteMany({});
});

/** What the prompt sent to the model, as the fake model sees it. */
interface Data {
  business: { id: string; statement: string }[];
  measured: { id: string; statement: string }[];
  findings: { ref: string; evidence: { id: string }[] }[];
}
interface Sent {
  url: string;
  headers: Headers;
  body: {
    systemInstruction: { parts: { text: string }[] };
    contents: { parts: { text: string }[] }[];
    generationConfig: Record<string, unknown>;
    store: boolean;
  };
}

interface Options {
  finishReason?: string;
  blockReason?: string;
  /** HTTP statuses to return, one per request, before answering normally. */
  statuses?: number[];
  errorBody?: string;
}

function fakeGemini(reply: (data: Data, attempt: number) => unknown, options: Options = {}) {
  const sent: Sent[] = [];
  const statuses = [...(options.statuses ?? [])];
  let answered = 0;
  const fetch = async (url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init!.body));
    sent.push({ url: String(url), headers: new Headers(init!.headers), body });
    const status = statuses.shift();
    if (status) return new Response(options.errorBody ?? '{"error":{"message":"secret detail"}}', { status });
    const usageMetadata = { promptTokenCount: 1000, candidatesTokenCount: 400, thoughtsTokenCount: 100 };
    if (options.blockReason) return Response.json({ promptFeedback: { blockReason: options.blockReason }, usageMetadata });
    const data = JSON.parse(body.contents[0].parts[0].text.match(/<data>\n([\s\S]*)\n<\/data>/)[1]);
    const output = reply(data, ++answered);
    return Response.json({
      candidates: [
        {
          finishReason: options.finishReason ?? "STOP",
          content: {
            parts: [
              { thought: true, text: "private reasoning, not part of the answer" },
              { text: typeof output === "string" ? output : JSON.stringify(output) },
            ],
          },
        },
      ],
      usageMetadata,
      modelVersion: "gemini-3.8-flash",
    });
  };
  const generator = geminiProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    effort: "medium",
    fetch: fetch as typeof globalThis.fetch,
    retryDelaysMs: [0, 0],
  });
  return { generator, sent };
}

type Kind = "advisor" | "personas" | "reports";

async function run(kind: Kind, fake: ReturnType<typeof fakeGemini>, client?: string) {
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

describe("provider choice", () => {
  it("is off without a key or when switched off, and builds Gemini otherwise", () => {
    config.GEMINI_API_KEY = undefined;
    expect(createProvider()).toBeNull();
    config.GEMINI_API_KEY = "k";
    expect(createProvider()).toMatchObject({ name: "Gemini", model: "gemini-3.5-flash-lite" });
    config.AI_PROVIDER = "none";
    expect(createProvider()).toBeNull();
  });

  it("never sends a real client's data unless allowed", async () => {
    const client = await newClient(owner, { name: "Real Co", profile: { industry: "Retail" } });
    await importCsv(owner, client, csv(30));
    const fake = fakeGemini(advice("It brings no leads."));
    for (const kind of ["advisor", "personas", "reports"] as const) {
      const { job } = await run(kind, fake, client);
      expect(job).toMatchObject({ status: "succeeded", result: { generatedBy: "rules" } });
    }
    expect(fake.sent).toHaveLength(0);

    config.AI_CLIENT_DATA = "all";
    const { job } = await run("advisor", fake, client);
    expect(fake.sent.length).toBeGreaterThan(0);
    expect(job.result.generatedBy).toBe("ai");
  });
});

describe("advisor", () => {
  it("sends the client's own data and saves advice with all three evidence types", async () => {
    const fake = fakeGemini(advice("It brings no leads."));
    const { client, job } = await run("advisor", fake);
    expect(job.result).toMatchObject({ created: 1, rejected: 0, generatedBy: "ai", dataGaps: ["No call tracking."] });

    const [{ url, headers, body }] = fake.sent as [Sent];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
    expect(url).not.toContain("test-key");
    expect(headers.get("x-goog-api-key")).toBe("test-key");
    expect(body.store).toBe(false);
    expect(body.generationConfig).toMatchObject({
      thinkingConfig: { thinkingLevel: "MEDIUM" },
      responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: { type: "object" } } },
    });
    expect(JSON.stringify(body.generationConfig)).not.toContain("$schema");
    expect(body.systemInstruction.parts[0]!.text).toContain("never write a number");
    const prompt = body.contents[0]!.parts[0]!.text;
    expect(prompt).toContain("Hinjawadi");
    expect(prompt).toContain("Whole account. Cost per lead");

    const [rec] = (await owner.get(`${client}/recommendations`)).body;
    expect(rec).toMatchObject({ generatedBy: "ai", steps: ["Pause it.", "Check the cost next week."] });
    expect(rec.evidence.map((e: { type: string }) => e.type)).toEqual(["measured", "sourced", "hypothesis"]);
    const [logged] = await AiRun.find().lean();
    expect(logged).toMatchObject({ task: "advisor", status: "ok", inputTokens: 1000, outputTokens: 500 });
  });

  it("retries once with the reason, then drops advice that states its own figures", async () => {
    const fake = fakeGemini(advice("This will cut cost by thirty percent."));
    const { job } = await run("advisor", fake);
    expect(fake.sent).toHaveLength(2);
    expect(fake.sent[1]!.body.contents[0]!.parts[0]!.text).toContain("Text states a figure");
    expect(job).toMatchObject({ status: "succeeded", result: { created: 0, rejected: 1 } });
    expect(await AiRun.countDocuments()).toBe(2);
  });

  it("keeps the retry's answer when it is clean", async () => {
    const fake = fakeGemini((data, attempt) => advice(attempt === 1 ? "Costs ₹900 a day." : "Costs more than the rest.")(data));
    const { job } = await run("advisor", fake);
    expect(job.result).toMatchObject({ created: 1, rejected: 0 });
  });

  it("rejects invented evidence", async () => {
    const { job } = await run("advisor", fakeGemini(advice("Fine.", { evidenceRefs: ["M999"] })));
    expect(job.result).toMatchObject({ created: 0, rejected: 1 });
  });

  it.each([
    ["a blocked prompt", { blockReason: "SAFETY" }, "", "Gemini declined this request"],
    ["a safety stop", { finishReason: "SAFETY" }, "", "Gemini declined this request"],
    ["a cut-off answer", { finishReason: "MAX_TOKENS" }, '{"recommendations":[', "Gemini's answer was cut off"],
    ["text that is not JSON", {}, "Sorry, here is some prose.", "Gemini returned an unreadable answer"],
    ["the wrong shape", {}, '{"hello":"world"}', "Gemini returned an unexpected format"],
  ])("fails the job clearly on %s", async (_label, options, text, message) => {
    const { job } = await run("advisor", fakeGemini(() => text, options));
    expect(job).toMatchObject({ status: "failed", error: message });
    const [logged] = await AiRun.find().lean();
    expect(logged).toMatchObject({ status: "failed", inputTokens: 1000 });
  });

  it.each([
    [[400], '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}', "The Gemini API key was rejected", 1],
    [[403], undefined, "The Gemini API key is not allowed to use this model", 1],
    [[404], undefined, "The Gemini model was not found. Check AI_MODEL", 1],
    [[429, 429, 429], undefined, "Gemini's usage limit was reached. Try again later", 3],
    [[401], undefined, "The Gemini API key was rejected", 1],
    [[500, 500, 500], undefined, "The Gemini API request failed. Try again shortly", 3],
    [[503, 503, 503], undefined, "Gemini is temporarily unavailable or overloaded. Try again in a few minutes", 3],
  ])("explains HTTP %j without leaking details, and keeps earlier advice", async (statuses, errorBody, message, requests) => {
    const fake = fakeGemini(() => "", { statuses, errorBody });
    const { client, job } = await run("advisor", fake);
    expect(job).toMatchObject({ status: "failed", error: message });
    expect(fake.sent).toHaveLength(requests);
    expect((await owner.get(`${client}/recommendations`)).body.length).toBeGreaterThan(0);
  });

  it("recovers from a passing rate limit", async () => {
    const fake = fakeGemini(advice("It brings no leads."), { statuses: [429] });
    const { job } = await run("advisor", fake);
    expect(fake.sent).toHaveLength(2);
    expect(job.result.created).toBe(1);
  });

  it("reports a network failure", async () => {
    const offline = geminiProvider({ apiKey: "k", model: "m", effort: "low", fetch: () => Promise.reject(new Error("ENOTFOUND")) });
    const { job } = await run("advisor", { generator: offline, sent: [] });
    expect(job.error).toBe("Could not reach the Gemini API. Check the connection and try again");
  });

  it("recovers from a passing 503", async () => {
    const fake = fakeGemini(advice("It brings no leads."), { statuses: [503, 503] });
    const { job } = await run("advisor", fake);
    expect(fake.sent).toHaveLength(3);
    expect(job.result.created).toBe(1);
  });

  const timeout = "Gemini took too long to answer, so the request timed out. Try again later";

  it("reports a timeout as a timeout, without retrying it", async () => {
    let calls = 0;
    // Never answers; fails only when the adapter's own time limit aborts the request.
    const silent = (_url: unknown, init?: RequestInit) => {
      calls++;
      return new Promise<Response>((_resolve, reject) => {
        init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason));
      });
    };
    const slow = geminiProvider({ apiKey: "k", model: "m", effort: "low", fetch: silent, timeoutMs: 20, retryDelaysMs: [0, 0] });
    const { job } = await run("advisor", { generator: slow, sent: [] });
    expect(job).toMatchObject({ status: "failed", error: timeout });
    expect(calls).toBe(1);
  });

  it("reports a timeout that happens while the answer is being read", async () => {
    const body = new ReadableStream({ start: (c) => c.error(new DOMException("aborted", "TimeoutError")) });
    const stalled = geminiProvider({ apiKey: "k", model: "m", effort: "low", fetch: async () => new Response(body) });
    const { job } = await run("advisor", { generator: stalled, sent: [] });
    expect(job.error).toBe(timeout);
  });

  it("keeps the key and the vendor's response out of the logs", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await run("advisor", fakeGemini(() => "", { statuses: [503, 503, 503] }));
    const offline = geminiProvider({ apiKey: "test-key", model: "m", effort: "low", fetch: () => Promise.reject(new Error("test-key")) });
    await run("advisor", { generator: offline, sent: [] });
    const logged = inspect(log.mock.calls, { depth: 10 });
    log.mockRestore();
    expect(logged).toContain("temporarily unavailable");
    expect(logged).not.toContain("test-key");
    expect(logged).not.toContain("secret detail");
  });

  it("stops before calling once the monthly request limit is reached", async () => {
    config.AI_MONTHLY_REQUEST_LIMIT = 0;
    const fake = fakeGemini(advice("x"));
    const { job } = await run("advisor", fake);
    expect(job.error).toBe("This month's AI request limit has been reached");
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
    const { client, job } = await run("personas", fakeGemini((data) => ({ personas: [persona(data)], dataGaps: [] })));
    expect(job.result).toMatchObject({ created: 1, generatedBy: "ai" });
    const personas = (await owner.get(`${client}/personas`)).body;
    expect(personas).toHaveLength(1);
    const [first] = personas;
    expect(first.characteristics[0].basis).toBe("sourced");
    // A citation that doesn't exist, or points at campaign figures, is not a source about people.
    expect(first.painPoints).toEqual([{ text: "Fears a growing bill.", basis: "hypothesis", sources: [] }]);
    expect(first.motivations[0].basis).toBe("hypothesis");
    expect(first.channels[0].measured).toMatch(/of spend/);
  });

  it("keeps the existing personas when nothing passes the checks", async () => {
    const fake = fakeGemini((data) => ({ personas: [persona(data, "The 30-year-old")], dataGaps: [] }));
    const { client, job } = await run("personas", fake);
    expect(job.status).toBe("failed");
    expect(fake.sent).toHaveLength(2);
    expect((await owner.get(`${client}/personas`)).body[0].generatedBy).toBe("sample");
  });
});

describe("report", () => {
  const block = (title: string, text: string, evidenceRefs: string[]) => ({ title, text, evidenceRefs, hypotheses: [] });

  it("saves only commentary that cites real evidence and states no figures", async () => {
    const fake = fakeGemini((data) => ({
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

  it("creates no report when the provider fails", async () => {
    const { client, job } = await run("reports", fakeGemini(() => "", { statuses: [500, 500, 500] }));
    expect(job.status).toBe("failed");
    // Only the rule-based sample report is there.
    expect((await owner.get(`${client}/reports`)).body).toHaveLength(1);
  });
});
