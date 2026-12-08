import mongoose from "mongoose";
import { createProvider } from "./ai/index.ts";
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { allModels } from "./db/models.ts";
import { startWorker } from "./worker.ts";

const ai = createProvider();

await mongoose.connect(config.MONGODB_URI);
await Promise.all(allModels.map((m) => m.init()));
createApp({ aiName: ai?.name ?? null }).listen(config.PORT, () => {
  const scope = config.AI_CLIENT_DATA === "all" ? "all clients" : "sample clients only";
  console.log(
    `API on http://localhost:${config.PORT} (AI: ${ai ? `${ai.name} ${ai.model}, ${scope}` : "off, rule-based text"})`,
  );
});
startWorker(ai);
