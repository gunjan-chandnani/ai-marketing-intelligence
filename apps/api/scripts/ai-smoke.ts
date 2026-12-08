/**
 * A live check of all three AI features against the configured provider: `npm run ai:smoke`.
 * It sends only the synthetic sample client, in a temporary database that is dropped afterwards.
 * It makes real requests (normally three). On Gemini they are free only if the key's project
 * has no billing account.
 */
import { randomUUID } from "node:crypto";
import mongoose, { Types } from "mongoose";
import { createProvider } from "../src/ai/index.ts";
import { config } from "../src/config.ts";
import { AiRun, allModels, Persona, Recommendation, Report } from "../src/db/models.ts";
import { runAdvisor } from "../src/modules/advisor-run.ts";
import { createSampleClient } from "../src/modules/demo.ts";
import { runPersonas } from "../src/modules/personas.ts";
import { runReport } from "../src/modules/reports.ts";

const ai = createProvider();
if (!ai) {
  console.log("No AI provider is configured. Add GEMINI_API_KEY to the .env file in the project root, then run this again.");
  process.exit(1);
}

await mongoose.connect(config.MONGODB_URI, { dbName: `ami_test_smoke_${randomUUID().slice(0, 8)}` });
let failed = false;
try {
  await Promise.all(allModels.map((m) => m.init()));
  const client = await createSampleClient(new Types.ObjectId().toString());
  const job = { orgId: client.orgId, clientId: client._id, _id: new Types.ObjectId() };
  console.log(`${ai.name}: ${ai.model}, effort: ${config.AI_EFFORT}\n`);

  const step = async (name: string, run: () => Promise<{ created: number; rejected: number }>, show: () => Promise<void>) => {
    process.stdout.write(`${name}… `);
    try {
      const result = await run();
      console.log(`${result.created} created, ${result.rejected} rejected`);
      await show();
    } catch (error) {
      failed = true;
      console.log(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
    }
    console.log();
  };

  await step(
    "Growth advisor",
    () => runAdvisor(ai, job, {}),
    async () => {
      for (const r of await Recommendation.find({ runId: job._id }).sort({ rank: 1 }).lean()) {
        console.log(`  • ${r.title}\n    ${r.action}`);
      }
    },
  );
  await step(
    "Customer personas",
    () => runPersonas(ai, job),
    async () => {
      for (const p of await Persona.find({ clientId: client._id }).lean()) {
        const content = p.content as { name: string; summary: string };
        console.log(`  • ${content.name}: ${content.summary}`);
      }
    },
  );
  await step(
    "Intelligence report",
    () => runReport(ai, job, {}),
    async () => {
      const report = await Report.findOne({ clientId: client._id, generatedBy: "ai" }).lean();
      const data = report!.data as { commentary: { summary: { title: string; text: string }[] } };
      for (const block of data.commentary.summary) console.log(`  • ${block.title}: ${block.text}`);
    },
  );

  const runs = await AiRun.find().lean();
  for (const r of runs.filter((r) => r.detail)) console.log(`Note (${r.task}): ${r.detail}`);
  const tokens = runs.reduce((sum, r) => sum + (r.inputTokens ?? 0) + (r.outputTokens ?? 0), 0);
  console.log(`${runs.length} request(s), ${tokens} tokens`);
} finally {
  await mongoose.connection.db!.dropDatabase();
  await mongoose.disconnect();
}
process.exit(failed ? 1 : 0);
