import mongoose from "mongoose";
import { claudeGenerator } from "./ai/claude.ts";
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { allModels } from "./db/models.ts";
import { startWorker } from "./worker.ts";

const generator = config.ANTHROPIC_API_KEY ? claudeGenerator() : null;

await mongoose.connect(config.MONGODB_URI);
await Promise.all(allModels.map((m) => m.init()));
createApp({ aiEnabled: generator !== null }).listen(config.PORT, () => {
  console.log(
    `API on http://localhost:${config.PORT} (AI: ${generator ? config.CLAUDE_MODEL : "off, no API key: rule-based text"})`,
  );
});
startWorker(generator);
