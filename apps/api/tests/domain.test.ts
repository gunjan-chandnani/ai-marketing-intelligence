import { describe, expect, it } from "vitest";
import type { Finding } from "@ami/shared";
import { buildRecords, parseDate, parseNumber, readCsv, suggestMapping } from "../src/domain/csv.ts";
import { validateRecommendations } from "../src/domain/evidence.ts";
import { containsFigure } from "../src/domain/figures.ts";
import { budgetPacing, trendPoints } from "../src/domain/performance.ts";
import { computeMetric, percentChange } from "../src/domain/metrics.ts";
import { decisionPeriods, evaluateOutcome } from "../src/domain/outcomes.ts";
import { findProblems, type CampaignData } from "../src/domain/rules.ts";
import { sampleRecords } from "../src/modules/demo.ts";

const range = { from: "2026-11-01", to: "2026-11-30" };
const previous = { from: "2026-10-02", to: "2026-10-31" };

describe("metrics", () => {
  const rows = [
    { spendMinor: 100_000, clicks: 100, impressions: 1000, leads: 10 },
    { spendMinor: 100_000, clicks: 10, impressions: 9000, leads: 0 },
  ];

  it("adds up before dividing instead of averaging ratios", () => {
    expect(computeMetric("ctr", rows).value).toBeCloseTo(110 / 10_000);
    expect(computeMetric("cpl", rows)).toMatchObject({ value: 20_000, sample: 10 });
  });

  it("keeps zero and not-tracked apart", () => {
    expect(computeMetric("cac", rows)).toMatchObject({ value: null, reason: "NOT_TRACKED" });
    expect(computeMetric("cpl", [rows[1]!])).toMatchObject({ value: null, reason: "ZERO_DENOMINATOR" });
    expect(computeMetric("leads", [rows[1]!]).value).toBe(0);
  });

  it("ignores rows where one side of a ratio is missing", () => {
    expect(computeMetric("cpl", [...rows, { spendMinor: 999_999, leads: null }]).value).toBe(20_000);
  });

  it("has no percentage change from zero", () => {
    expect(percentChange(5, 0)).toBeNull();
    expect(percentChange(12, 10)).toBeCloseTo(20);
  });
});

describe("rules", () => {
  const campaign = (id: string, spendMinor: number, leads: number, clicks = 1000): CampaignData => ({
    id,
    name: id,
    channel: "meta",
    current: [{ spendMinor, leads, clicks, impressions: clicks * 50 }],
    previous: [],
  });

  it("flags spend with no result and high cost, ranked by money at stake", () => {
    const findings = findProblems(
      [campaign("good", 1_000_000, 100), campaign("dead", 900_000, 0), campaign("costly", 2_000_000, 40)],
      "cpl",
      range,
      previous,
    );
    expect(findings.map((f) => [f.scope.campaignName, f.rule])).toEqual(
      expect.arrayContaining([["dead", "no_result"], ["costly", "high_cost"]]),
    );
    const stakes = findings.map((f) => f.spendAtStakeMinor);
    expect(stakes).toEqual([...stakes].sort((a, b) => b - a));
    expect(findings.every((f) => f.evidence.every((e) => e.type === "measured"))).toBe(true);
  });

  it("stays quiet when there is too little data", () => {
    expect(findProblems([campaign("a", 10_000, 1, 20), campaign("b", 90_000, 2, 20)], "cpl", range, previous)).toEqual([]);
  });

  it("finds every problem planted in the sample data", () => {
    const records = sampleRecords("2026-11-30");
    const names = [...new Set(records.map((r) => r.name))];
    const campaigns: CampaignData[] = names.map((name) => {
      const own = records.filter((r) => r.name === name);
      const slice = (a: string, b: string) => own.filter((r) => r.date >= a && r.date <= b).map((r) => r.values);
      return {
        id: name,
        name,
        channel: own[0]!.channel,
        current: slice(range.from, range.to),
        previous: slice(previous.from, previous.to),
      };
    });
    const found = Object.fromEntries(
      findProblems(campaigns, "cpl", range, previous).map((f) => [f.scope.campaignName, f.rule]),
    );
    expect(found["YouTube - Brand Film"]).toBe("no_result");
    expect(found["Meta - Broad Interest"]).toBe("high_cost");
    expect(["high_cost", "worsening"]).toContain(found["Meta - Festive Offer Reel"]);
  });
});

describe("evidence validator", () => {
  const finding: Finding = {
    ref: "F1",
    rule: "high_cost",
    title: "t",
    explanation: "e",
    scope: { level: "campaign", campaignId: "c", campaignName: "Diwali 2026" },
    metricKey: "cpl",
    direction: "decrease",
    spendAtStakeMinor: 5000,
    strength: "strong",
    evidence: [{ ref: "E1", type: "measured", statement: "s" }],
  };
  const sources = [{ ref: "S1", type: "sourced" as const, statement: "q" }];
  const base = {
    findingRef: "F1" as string | null,
    kind: "optimisation" as const,
    title: "Fix Diwali 2026",
    action: "Narrow the audience.",
    steps: ["Check the audience."],
    reasoning: "It costs more than others.",
    effort: "low" as const,
    metricKey: "ctr" as const,
    evidenceRefs: ["E1"],
    hypotheses: ["The audience may be too broad."],
  };
  const check = (item: Partial<typeof base> | { kind: "experiment" }) =>
    validateRecommendations(
      { recommendations: [{ ...base, ...item }], dataGaps: [] },
      { findings: [finding], evidence: sources, campaignNames: ["Diwali 2026"] },
    );

  it("accepts supported advice and takes metric, strength and money from the backend", () => {
    const [rec] = check({}).accepted;
    expect(rec).toMatchObject({ metricKey: "cpl", strength: "strong", spendAtStakeMinor: 5000 });
    expect(rec!.evidence.map((e) => e.type)).toEqual(["measured", "hypothesis"]);
  });

  it.each([
    ["invented evidence", { evidenceRefs: ["E9"] }],
    ["invented finding", { findingRef: "F9" }],
    ["no support at all", { evidenceRefs: [] }],
    ["optimisation on a source only", { findingRef: null, evidenceRefs: ["S1"] }],
    ["a figure in a step", { steps: ["Cut the bid by 15."] }],
    ["a typed percentage", { reasoning: "This will lift leads by 20%." }],
    ["a typed figure in a hypothesis", { hypotheses: ["Cost is ₹400."] }],
  ])("rejects %s", (_label, change) => {
    const result = check(change);
    expect(result.accepted).toEqual([]);
    expect(result.rejected).toHaveLength(1);
  });

  it("allows an experiment that rests on a source", () => {
    expect(check({ kind: "experiment", findingRef: null, evidenceRefs: ["S1"] } as never).accepted).toHaveLength(1);
  });

  it.each([
    "Leads rose 20%",
    "Spend ₹ more",
    "Costs two lakh",
    "This could double enquiries",
    "Cost is Rs. high",
    "It is five times costlier",
    "Costs २०० a day",
    "Save thirty percent",
  ])("sees a figure in %j", (text) => {
    expect(containsFigure(text)).toBe(true);
  });

  it.each([
    "Check GA4 for B2B visitors",
    "Show 2 and 3 BHK layouts",
    "Double-check the tracking",
    "Offer one clear next step",
    "Call back around the clock",
  ])("accepts %j", (text) => {
    expect(containsFigure(text)).toBe(false);
  });
});

describe("outcomes", () => {
  const baseline = { value: 40_000, sample: 50, from: "2026-10-01", to: "2026-10-14" };
  const run = (value: number | null, extra: Partial<Parameters<typeof evaluateOutcome>[0]> = {}) =>
    evaluateOutcome({
      metricKey: "cpl",
      direction: "decrease",
      targetValue: 35_000,
      baseline,
      review: { value, sample: 50, from: "2026-10-15", to: "2026-10-28" },
      latestDataDate: "2026-11-30",
      ...extra,
    }).verdict;

  it("judges against target and baseline", () => {
    expect(run(34_000)).toBe("met");
    expect(run(38_000)).toBe("partly_met");
    expect(run(41_000)).toBe("not_met");
  });

  it("is inconclusive without enough data", () => {
    expect(run(null)).toBe("inconclusive");
    expect(run(30_000, { latestDataDate: "2026-10-20" })).toBe("inconclusive");
    expect(run(30_000, { baseline: { ...baseline, sample: 3 } })).toBe("inconclusive");
  });

  it("uses equal periods, ending the baseline at the newest data", () => {
    expect(decisionPeriods("2026-12-10", "2026-12-24", "2026-12-06")).toEqual({
      days: 14,
      baseline: { from: "2026-11-23", to: "2026-12-06" },
      review: { from: "2026-12-10", to: "2026-12-23" },
    });
  });
});

describe("csv", () => {
  it("reads an export with a title line and adds up ad-level rows", () => {
    const csv = [
      "Campaign performance report",
      "Day,Campaign,Cost,Clicks,Leads",
      '01/11/2026,Brand,"1,000.50",10,',
      "01/11/2026,Brand,500,5,2",
      "31/02/2026,Brand,1,1,1",
    ].join("\n");
    const mapping = suggestMapping(readCsv(csv).headers);
    expect(mapping).toMatchObject({ date: "Day", campaign: "Campaign", spend: "Cost" });
    const result = buildRecords(csv, { mapping, dateFormat: "DD/MM/YYYY", defaultChannel: "meta" });
    expect(result.errorCount).toBe(1);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({ date: "2026-11-01", values: { spendMinor: 150_050, clicks: 15, leads: 2 } });
  });

  it("parses dates by the chosen format and rejects bad numbers", () => {
    expect(parseDate("03/04/2026", "DD/MM/YYYY")).toBe("2026-04-03");
    expect(parseDate("03/04/2026", "MM/DD/YYYY")).toBe("2026-03-04");
    expect(parseNumber("₹1,00,000")).toBe(100_000);
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("-5")).toBeUndefined();
  });
});

describe("performance", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, "0")}`,
    spendMinor: 100,
    leads: 1,
  }));

  it("paces spend only when the month so far is covered", () => {
    expect(budgetPacing(rows, 6000, "2026-11-10")).toMatchObject({ spentMinor: 1000, daysInMonth: 30, pace: 0.5 });
    expect(budgetPacing(rows.slice(5), 6000, "2026-11-10")).toBeNull();
    expect(budgetPacing(rows, null, "2026-11-10")).toBeNull();
  });

  it("drops leftover days so every weekly point is a whole week", () => {
    expect(trendPoints("leads", { from: "2026-11-01", to: "2026-11-10" }, rows, 7)).toEqual([{ date: "2026-11-04", value: 7 }]);
  });
});
