/**
 * A live check of all three AI features against the real Claude API: `npm run ai:smoke`.
 * It uses the sample client in a temporary database, prints what passed the evidence checks,
 * what was rejected and what it cost, then drops the database. This call is billed.
 */
import { randomUUID } from "node:crypto";
import mongoose, { Types } from "mongoose";
import { claudeGenerator } from "../src/ai/claude.ts";
import { config } from "../src/config.ts";
import { AiRun, allModels, Persona, Recommendation, Report } from "../src/db/models.ts";
import { runAdvisor } from "../src/modules/advisor-run.ts";
import { createSampleClient } from "../src/modules/demo.ts";
import { runPersonas } from "../src/modules/personas.ts";
import { runReport } from "../src/modules/reports.ts";

if (!config.ANTHROPIC_API_KEY) {
  console.log("No ANTHROPIC_API_KEY found. Add it to the .env file in the project root, then run this again.");
  process.exit(1);
}

await mongoose.connect(config.MONGODB_URI, { dbName: `ami_test_smoke_${randomUUID().slice(0, 8)}` });
let failed = false;
try {
  await Promise.all(allModels.map((m) => m.init()));
  const orgId = new Types.ObjectId().toString();
  const client = await createSampleClient(orgId);
  const job = { orgId: client.orgId, clientId: client._id, _id: new Types.ObjectId() };
  const generator = claudeGenerator();
  console.log(`Model: ${config.CLAUDE_MODEL}, effort: ${config.CLAUDE_EFFORT}\n`);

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
    () => runAdvisor(generator, job, {}),
    async () => {
      for (const r of await Recommendation.find({ runId: job._id }).sort({ rank: 1 }).lean()) {
        console.log(`  • ${r.title}\n    ${r.action}`);
      }
    },
  );
  await step(
    "Customer personas",
    () => runPersonas(generator, job),
    async () => {
      for (const p of await Persona.find({ clientId: client._id }).lean()) {
        const content = p.content as { name: string; summary: string };
        console.log(`  • ${content.name}: ${content.summary}`);
      }
    },
  );
  await step(
    "Intelligence report",
    () => runReport(generator, job, {}),
    async () => {
      const report = await Report.findOne({ clientId: client._id, generatedBy: "ai" }).lean();
      const data = report!.data as { commentary: { summary: { title: string; text: string }[] } };
      for (const block of data.commentary.summary) console.log(`  • ${block.title}: ${block.text}`);
    },
  );

  const runs = await AiRun.find().lean();
  for (const r of runs.filter((r) => r.detail)) console.log(`Note (${r.task}): ${r.detail}`);
  const cost = runs.reduce((sum, r) => sum + (r.costUsd ?? 0), 0);
  console.log(`${runs.length} API call(s), estimated cost $${cost.toFixed(3)}`);
} finally {
  await mongoose.connection.db!.dropDatabase();
  await mongoose.disconnect();
}
process.exit(failed ? 1 : 0);
