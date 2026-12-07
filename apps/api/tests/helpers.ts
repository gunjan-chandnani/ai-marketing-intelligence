import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../src/app.ts";
import { allModels } from "../src/db/models.ts";
import { addDays, todayIn } from "../src/domain/dates.ts";

/** A throwaway database for one test file, dropped afterwards. */
export async function startTestApp() {
  const base = process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017";
  await mongoose.connect(`${base}/ami_test_${randomUUID().slice(0, 8)}`);
  await Promise.all(allModels.map((m) => m.init()));
  return createApp({ aiEnabled: false });
}

export async function stopTestApp() {
  await mongoose.connection.db!.dropDatabase();
  await mongoose.disconnect();
}

export async function signUp(app: ReturnType<typeof createApp>, email: string) {
  const agent = request.agent(app);
  await agent
    .post("/api/v1/auth/register")
    .send({ name: "Test User", organizationName: "Test Agency", email, password: "a-long-password" })
    .expect(201);
  return agent;
}

export type Agent = Awaited<ReturnType<typeof signUp>>;

export const yesterday = () => addDays(todayIn(), -1);

/** Two campaigns with fixed daily figures, so every total can be worked out by hand. */
export const csv = (days: number) => {
  const lines = ["Date,Campaign,Spend,Impressions,Clicks,Leads"];
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(yesterday(), -i);
    lines.push(`${date},Good,1000,20000,400,20`, `${date},Waste,900,15000,150,0`);
  }
  return lines.join("\n");
};

export const mapping = {
  mapping: { date: "Date", campaign: "Campaign", spend: "Spend", impressions: "Impressions", clicks: "Clicks", leads: "Leads" },
  dateFormat: "YYYY-MM-DD",
  defaultChannel: "meta",
};

export async function importCsv(agent: Agent, path: string, text: string, options: object = mapping) {
  const upload = await agent.post(`${path}/imports`).send({ filename: "a.csv", csv: text }).expect(201);
  return agent.post(`${path}/imports/${upload.body.id}/commit`).send(options);
}

export async function newClient(agent: Agent, body: object = { name: "Acme", profile: {} }) {
  const created = await agent.post("/api/v1/clients").send(body).expect(201);
  return `/api/v1/clients/${created.body.id}`;
}
