import mongoose from "mongoose";
import { claudeAdvisor } from "./ai/advisor.ts";
import { ruleAdvisor } from "./ai/rule-advisor.ts";
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { allModels } from "./db/models.ts";
import { startWorker } from "./worker.ts";

const advisor = config.ANTHROPIC_API_KEY ? claudeAdvisor() : ruleAdvisor;

await mongoose.connect(config.MONGODB_URI);
await Promise.all(allModels.map((m) => m.init()));
createApp({ aiEnabled: advisor.kind === "ai" }).listen(config.PORT, () => {
  console.log(
    `API on http://localhost:${config.PORT} (advisor: ${advisor.kind === "ai" ? config.CLAUDE_MODEL : "rule-based, no API key"})`,
  );
});
startWorker(advisor);
