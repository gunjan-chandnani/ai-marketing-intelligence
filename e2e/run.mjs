/**
 * Browser test of the whole product: `npm run e2e`.
 * Starts its own API and web server on spare ports against a temporary database, which it
 * drops afterwards. Needs MongoDB and an installed Chrome (or set E2E_BROWSER=msedge).
 * AI is off here, so no API key is used and nothing is billed.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = fileURLToPath(new URL("./screenshots/", import.meta.url));
mkdirSync(shots, { recursive: true });

const mongo = process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017";
const database = `ami_test_e2e_${randomUUID().slice(0, 8)}`;
const url = "http://localhost:5174";
const env = {
  ...process.env,
  NODE_ENV: "development",
  PORT: "4100",
  MONGODB_URI: `${mongo}/${database}`,
  APP_ORIGIN: url,
  API_PROXY: "http://localhost:4100",
  AI_PROVIDER: "none",
  GEMINI_API_KEY: "",
};
const start = (args, cwd) => spawn(process.execPath, args, { cwd, env, stdio: ["ignore", "ignore", "inherit"] });
const servers = [
  start(["--import", "tsx", "src/server.ts"], `${root}apps/api`),
  start([`${root}node_modules/vite/bin/vite.js`, "--port", "5174", "--bypass-lock"], `${root}apps/web`),
];

const problems = [];
const watch = (page) => {
  page.on("console", (m) => {
    // A signed-out visitor's session check answers 401 by design.
    if (["error", "warning"].includes(m.type()) && !m.text().includes("401")) problems.push(`console ${m.type()}: ${m.text().slice(0, 200)}`);
  });
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("response", (r) => {
    if (r.status() >= 400 && !(r.status() === 401 && r.url().endsWith("/auth/me"))) {
      problems.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()}`);
    }
  });
};
const step = (name) => console.log("ok:", name);
const shot = (page, name, fullPage = true) => page.screenshot({ path: `${shots}${name}.png`, fullPage });
const nav = (page, name) => page.getByRole("navigation").getByRole("link", { name, exact: true }).click();
const settle = (page) => page.waitForTimeout(900);

async function download(page, locator) {
  const [file] = await Promise.all([page.waitForEvent("download"), locator.click()]);
  const bytes = readFileSync(await file.path());
  if (bytes.subarray(0, 5).toString() !== "%PDF-") problems.push("download is not a PDF");
  return file.suggestedFilename();
}

let browser;
try {
  let ready = false;
  for (let i = 0; i < 90 && !ready; i++) {
    // The API is checked directly first, so the proxy does not log errors while it starts.
    ready = await fetch(`${env.API_PROXY}/api/v1/health`).then((r) => r.ok, () => false);
    ready &&= await fetch(`${url}/api/v1/health`).then((r) => r.ok, () => false);
    if (!ready) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!ready) throw new Error("The servers did not start. Is MongoDB running and are ports 4100 and 5174 free?");

  browser = await chromium.launch({ channel: process.env.E2E_BROWSER ?? "chrome" });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  page.setDefaultTimeout(30_000);
  watch(page);
  await page.goto(url);
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await shot(page, "01-signin");

  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Your name").fill("Test Owner");
  await page.getByLabel("Agency name").fill("Test Agency");
  await page.getByLabel("Email").fill("e2e@example.com");
  await page.getByLabel("Password").fill("a-long-password");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await page.getByText("No clients yet").waitFor();
  step("register");

  await page.getByRole("button", { name: "Load sample client" }).first().click();
  await page.getByText("Next best action").waitFor();
  await page.locator(".recharts-area-curve").first().waitFor({ state: "attached" });
  await settle(page);
  await shot(page, "02-overview");
  const clientUrl = page.url().split("?")[0];
  step("sample client and overview");

  await nav(page, "Analytics");
  await page.locator(".recharts-bar-rectangle").first().waitFor();
  await settle(page);
  await shot(page, "03-analytics");
  await page.getByLabel("Date range").selectOption("fy");
  await page.getByLabel("Metric").selectOption("leads");
  await settle(page);
  step("analytics filters");

  await nav(page, "Growth advisor");
  await page.getByRole("button", { name: "Analyse latest data" }).click();
  await page.getByText(/recommendations? created/).waitFor();
  await settle(page);
  await shot(page, "04-advisor");
  step("advisor run");

  await page.getByRole("button", { name: "Accept and set target" }).first().click();
  await page.getByRole("button", { name: /10% lower/ }).click();
  await page.getByRole("button", { name: "Add to decision journal" }).click();
  await page.getByRole("heading", { name: "Decision journal" }).waitFor();
  await page.getByText("In progress").first().waitFor();
  await page.getByRole("button", { name: "Review outcome" }).and(page.locator(":enabled")).first().click();
  await page.getByLabel("Festive season or sale").check();
  await page.getByLabel("Notes").fill("Checked in the browser test.");
  await page.getByRole("button", { name: "Calculate outcome" }).click();
  await page.getByText("Checked in the browser test.").waitFor();
  await shot(page, "05-journal");
  step("accept a recommendation and review an outcome");

  await nav(page, "Growth advisor");
  await page.getByRole("button", { name: "Dismiss" }).first().click();
  await page.getByLabel("Why?").fill("Client wants to keep it running.");
  await page.getByRole("button", { name: "Dismiss" }).last().click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  step("dismiss");

  await nav(page, "Customer personas");
  await page.getByRole("heading", { name: "Priya, first-time flat owner" }).waitFor();
  await shot(page, "06-personas");
  await page.getByRole("button", { name: "Regenerate" }).click();
  await page.getByRole("button", { name: "Replace" }).click();
  await page.getByText("1 persona created.").waitFor();
  await page.getByRole("heading", { name: "Primary buyer (draft outline)" }).waitFor();
  step("personas");

  await nav(page, "Reports");
  await page.getByRole("button", { name: "Generate report" }).click();
  await page.getByRole("link", { name: "Open it" }).click();
  await page.getByRole("heading", { name: "Next steps" }).waitFor();
  await page.locator(".recharts-bar-rectangle").first().waitFor();
  await settle(page);
  await shot(page, "07-report");
  const filename = await download(page, page.getByRole("link", { name: "Download PDF" }));
  const reportUrl = page.url();
  step(`report and PDF export (${filename})`);

  await page.getByRole("link", { name: "All clients" }).click();
  await page.getByRole("heading", { name: "Agency portfolio" }).waitFor();
  await page.getByRole("button", { name: "Add client" }).first().click();
  await page.getByLabel("Client name").fill("Import Test");
  await page.getByRole("button", { name: "Create client" }).click();
  await page.getByRole("heading", { name: "Data import" }).waitFor();
  const lines = ["Day,Campaign,Amount spent (INR),Impressions,Link clicks,Leads"];
  for (let d = 1; d <= 28; d++) {
    const day = `${String(d).padStart(2, "0")}/11/2026`;
    lines.push(`${day},Winner,"1,000",20000,400,20`, `${day},Waste,900,15000,150,0`);
  }
  const csv = `${shots}meta.csv`;
  writeFileSync(csv, lines.join("\n"));
  await page.locator('input[type="file"]').setInputFiles(csv);
  await page.getByRole("button", { name: "Check the data" }).click();
  await page.getByText("Compare these totals").waitFor();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByText(/Imported 56 campaign-days/).waitFor();
  rmSync(csv);
  step("new client and CSV import");

  await nav(page, "Profile & sources");
  await page.getByLabel("Short title").fill("Buyer type");
  await page.getByLabel("What was said").fill("Mostly repeat buyers.");
  await page.getByRole("button", { name: "Add source" }).click();
  await page.getByText("“Mostly repeat buyers.”").waitFor();
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.getByText("Saved.").waitFor();
  step("source and profile");

  await page.getByRole("link", { name: "All clients" }).click();
  await page.getByRole("link", { name: /Import Test/ }).waitFor();
  await settle(page);
  await shot(page, "08-portfolio");

  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await page.goto(clientUrl);
  await page.getByText("Main success metric").waitFor();
  await page.locator(".recharts-bar-rectangle").first().waitFor();
  await settle(page);
  await shot(page, "09-overview-dark");

  for (const width of [360, 768]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [name, path] of [
      ["portfolio", url],
      ["overview", clientUrl],
      ["analytics", `${clientUrl}/analytics`],
      ["advisor", `${clientUrl}/advisor`],
      ["personas", `${clientUrl}/personas`],
      ["reports", `${clientUrl}/reports`],
      ["report", reportUrl],
      ["decisions", `${clientUrl}/decisions`],
      ["data", `${clientUrl}/data`],
      ["settings", `${clientUrl}/settings`],
    ]) {
      await page.goto(path);
      await page.getByRole("heading", { level: 1 }).waitFor();
      await settle(page);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 0) problems.push(`${name} scrolls sideways by ${overflow}px at ${width}px`);
      if (width === 360) await shot(page, `10-mobile-${name}`);
    }
  }
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.waitForTimeout(300);
  await shot(page, "11-menu", false);
  step("layout at phone and tablet widths");

  const demo = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  demo.setDefaultTimeout(30_000);
  watch(demo);
  await demo.goto(url);
  await demo.getByRole("button", { name: "Explore the demo" }).click();
  await demo.getByRole("link", { name: /Aangan/ }).click();
  await nav(demo, "Reports");
  await download(demo, demo.getByRole("link", { name: /Download PDF/ }).first());
  await nav(demo, "Decision journal");
  await demo.getByText("Review due").waitFor();
  step("read-only demo");
} catch (error) {
  problems.push(error.message);
} finally {
  await browser?.close();
  for (const server of servers) server.kill();
  const client = new MongoClient(mongo);
  await client.connect();
  await client.db(database).dropDatabase();
  await client.close();
}

console.log(`\nProblems: ${problems.length ? `\n- ${problems.join("\n- ")}` : "none"}`);
process.exit(problems.length ? 1 : 0);
