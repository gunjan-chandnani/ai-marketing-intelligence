/** Synthetic sample data with deliberately planted problems. Not real company data. */
import argon2 from "argon2";
import { randomBytes, randomUUID } from "node:crypto";
import { Types } from "mongoose";
import type { Channel, Scope } from "@ami/shared";
import type { Id } from "../db/models.ts";
import { ruleAdvisor } from "../ai/rule-advisor.ts";
import { allModels, Campaign, Client, Decision, Membership, MetricDaily, Organization, Source, User } from "../db/models.ts";
import { addDays, todayIn } from "../domain/dates.ts";
import type { ImportRecord } from "../domain/csv.ts";
import { computeMetric } from "../domain/metrics.ts";
import { evaluateOutcome } from "../domain/outcomes.ts";
import { runAdvisor } from "./advisor-run.ts";
import { loadRows } from "./data.ts";
import { saveRecords } from "./imports.ts";

interface Profile {
  name: string;
  channel: Channel;
  spend: number; // rupees per day
  cpm: number; // rupees per thousand impressions
  ctr: number;
  leadRate: number; // per click
  closeRate: number; // customers per lead
  /** Multipliers applied to the last `days` days. */
  recent?: { days: number; ctr?: number; leadRate?: number };
}

const CAMPAIGNS: Profile[] = [
  { name: "Search - Home Interiors Pune", channel: "google_search", spend: 3200, cpm: 420, ctr: 0.052, leadRate: 0.085, closeRate: 0.009 },
  { name: "Search - Modular Kitchen", channel: "google_search", spend: 2100, cpm: 380, ctr: 0.046, leadRate: 0.075, closeRate: 0.008, recent: { days: 76, leadRate: 1.22 } },
  { name: "Meta - Lead Form Retargeting", channel: "meta", spend: 900, cpm: 190, ctr: 0.021, leadRate: 0.16, closeRate: 0.0075 },
  { name: "Meta - Broad Interest", channel: "meta", spend: 2400, cpm: 150, ctr: 0.011, leadRate: 0.022, closeRate: 0.004 },
  { name: "Meta - Festive Offer Reel", channel: "meta", spend: 1300, cpm: 170, ctr: 0.019, leadRate: 0.07, closeRate: 0.0065, recent: { days: 35, leadRate: 0.45 } },
  { name: "YouTube - Brand Film", channel: "youtube", spend: 700, cpm: 120, ctr: 0.006, leadRate: 0, closeRate: 0 },
];

const HISTORY_DAYS = 180;

/** Small repeatable pseudo-random generator, so every demo looks the same. */
function random(seed: number) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

export function sampleRecords(endDate: string): ImportRecord[] {
  const next = random(20261207);
  const noisy = (value: number) => value * (0.8 + next() * 0.4);
  return CAMPAIGNS.flatMap((c) => {
    // Fractions carry over between days so small daily rates still add up correctly.
    const carry = { leads: 0, qualified: 0, customers: 0 };
    const whole = (bucket: keyof typeof carry, amount: number) => {
      carry[bucket] += amount;
      const result = Math.floor(carry[bucket]);
      carry[bucket] -= result;
      return result;
    };
    return Array.from({ length: HISTORY_DAYS }, (_, i): ImportRecord => {
      const daysAgo = HISTORY_DAYS - 1 - i;
      const recent = c.recent && daysAgo < c.recent.days ? c.recent : undefined;
      const spend = noisy(c.spend);
      const impressions = Math.round((spend / c.cpm) * 1000);
      const clicks = Math.round(impressions * noisy(c.ctr * (recent?.ctr ?? 1)));
      const leads = whole("leads", clicks * noisy(c.leadRate * (recent?.leadRate ?? 1)));
      const customers = whole("customers", leads * c.closeRate);
      return {
        channel: c.channel,
        key: c.name.toLowerCase(),
        name: c.name,
        date: addDays(endDate, -daysAgo),
        values: {
          spendMinor: Math.round(spend * 100),
          impressions,
          clicks,
          conversions: leads,
          leads,
          qualifiedLeads: whole("qualified", leads * 0.4),
          customers,
          revenueMinor: customers * 8_500_000,
        },
      };
    });
  });
}

export async function createSampleClient(orgId: string) {
  const today = todayIn();
  const client = await Client.create({
    orgId,
    name: "Aangan Interiors (sample data)",
    isDemo: true,
    profile: {
      industry: "Home interiors",
      offer: "Turnkey interior design for 2 and 3 BHK flats",
      locations: "Pune",
      goals: "More qualified site-visit enquiries without raising cost per lead",
      monthlyBudgetMinor: 32_000_000,
      primaryMetric: "cpl",
    },
  });
  const end = addDays(today, -1);
  await saveRecords(client.orgId, client._id, sampleRecords(end));

  await Source.insertMany(
    [
      { title: "Who buys", quote: "Most customers are first-time flat owners near Hinjawadi and Wakad.", statedBy: "Client founder" },
      { title: "Common objection", quote: "People worry that the final bill will be higher than the quote.", statedBy: "Client sales lead" },
    ].map((s) => ({ ...s, kind: "client_statement", statedOn: addDays(today, -20), orgId, clientId: client._id })),
  );

  await seedDecisions(client, end);
  await runAdvisor(ruleAdvisor, { orgId: client.orgId, clientId: client._id, _id: new Types.ObjectId() }, {});
  return client;
}

/** One reviewed decision and one waiting for review, so the journal shows the whole loop. */
async function seedDecisions(client: { _id: Id; orgId: Id }, latest: string) {
  const campaign = await Campaign.findOne({ clientId: client._id, name: "Search - Modular Kitchen" });
  const scope: Scope = { level: "campaign", campaignId: campaign!.id, campaignName: campaign!.name!, channel: "google_search" };
  const period = async (from: string, to: string) => ({
    ...computeMetric("cpl", await loadRows(client._id, { from, to }, campaign!.id)),
    key: undefined,
    from,
    to,
  });

  const add = async (title: string, hypothesis: string, startAgo: number, days: number, review: boolean) => {
    const startDate = addDays(latest, -startAgo);
    const reviewDate = addDays(startDate, days);
    const baseline = await period(addDays(startDate, -days), addDays(startDate, -1));
    const targetValue = Math.round(baseline.value! * 0.9);
    let outcome;
    if (review) {
      const after = await period(startDate, addDays(reviewDate, -1));
      outcome = {
        ...after,
        ...evaluateOutcome({ metricKey: "cpl", direction: "decrease", targetValue, baseline, review: after, latestDataDate: latest }),
        confounders: ["Festive season or sale"],
        notes: "Sample entry: negative keywords added for rental and second-hand searches.",
        reviewedAt: new Date().toISOString(),
      };
    }
    await Decision.create({
      orgId: client.orgId,
      clientId: client._id,
      title,
      hypothesis,
      scope,
      metricKey: "cpl",
      direction: "decrease",
      targetValue,
      baseline,
      startDate,
      reviewDate,
      status: review ? "reviewed" : "active",
      outcome,
    });
  };

  await add("Add negative keywords to Modular Kitchen", "Fewer irrelevant clicks should lower cost per lead.", 75, 21, true);
  await add("Send Modular Kitchen clicks to a dedicated page", "A closer match between ad and page should lower cost per lead.", 28, 21, false);
}

const DEMO_EMAIL = "demo@example.invalid";

async function createDemo() {
  const existing = await User.findOne({ email: DEMO_EMAIL });
  const membership = existing && (await Membership.findOne({ userId: existing._id }));
  if (existing && membership) {
    const client = await Client.findOne({ orgId: membership.orgId, isDemo: true });
    const fresh =
      client && (await MetricDaily.exists({ clientId: client._id, date: { $gte: addDays(todayIn(), -7) } }));
    if (fresh) return { userId: existing.id, orgId: String(membership.orgId) };
    // Rebuild stale demo data. Only documents belonging to the demo organisation are removed.
    for (const m of allModels) {
      if (!["User", "Organization", "Membership"].includes(m.modelName)) {
        await (m as typeof Client).deleteMany({ orgId: membership.orgId });
      }
    }
  }

  const user =
    existing ??
    (await User.create({
      email: DEMO_EMAIL,
      name: "Demo visitor",
      passwordHash: await argon2.hash(randomBytes(32).toString("hex")),
    }));
  let orgId = membership ? String(membership.orgId) : null;
  if (!orgId) {
    const org = await Organization.create({ name: `Demo Agency ${randomUUID().slice(0, 4)}`, isDemo: true });
    await Membership.create({ userId: user._id, orgId: org._id });
    orgId = org.id as string;
  }
  await createSampleClient(orgId);
  return { userId: user.id as string, orgId };
}

let pending: ReturnType<typeof createDemo> | null = null;

/** Concurrent visitors share one build. */
export function ensureDemo() {
  pending ??= createDemo().finally(() => (pending = null));
  return pending;
}
