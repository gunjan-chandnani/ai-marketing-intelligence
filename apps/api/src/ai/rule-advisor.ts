import type { Finding } from "@ami/shared";
import type { Advisor } from "./advisor.ts";

type Template = {
  title: (name: string) => string;
  action: string;
  reasoning: string;
  effort: "low" | "medium" | "high";
  hypotheses: string[];
};

const TEMPLATES: Record<Finding["rule"], Template> = {
  no_result: {
    title: (name) => `Pause or fix ${name}`,
    action:
      "Check that conversion tracking fires. If it does, pause the campaign and move its budget to the strongest campaign.",
    reasoning: "The campaign is spending without producing the result this client is measured on.",
    effort: "low",
    hypotheses: ["Tracking may be broken, or the audience may have no intent to buy."],
  },
  high_cost: {
    title: (name) => `Tighten targeting and budget on ${name}`,
    action:
      "Review audiences, search terms and placements, remove the weakest, and lower the budget until the cost improves.",
    reasoning: "This campaign is doing clearly worse than the rest of the account.",
    effort: "medium",
    hypotheses: ["The targeting may be broader than the offer needs."],
  },
  worsening: {
    title: (name) => `Investigate the decline in ${name}`,
    action: "Compare creatives, bids and audiences with the earlier period and refresh the ads that have run longest.",
    reasoning: "The campaign performed better in the previous period.",
    effort: "medium",
    hypotheses: ["The audience may be tiring of the same creative, or competition may have risen."],
  },
  low_conversion: {
    title: (name) => `Improve what happens after the click for ${name}`,
    action: "Check the landing page matches the ad's promise, loads quickly on phones and asks for less in its form.",
    reasoning: "People click but rarely go further, which points past the ad itself.",
    effort: "high",
    hypotheses: ["The landing page may not match what the ad promised."],
  },
  low_ctr: {
    title: (name) => `Test new creative for ${name}`,
    action: "Run a fresh headline and visual against the current ad, changing one thing at a time.",
    reasoning: "Similar campaigns on this channel get noticeably more clicks.",
    effort: "low",
    hypotheses: ["The message may not speak to this audience's main concern."],
  },
  opportunity: {
    title: (name) => `Give ${name} more budget, gradually`,
    action: "Raise the budget in small steps and stop if the cost starts to climb.",
    reasoning: "This campaign is clearly more efficient than the rest of the account.",
    effort: "low",
    hypotheses: ["There may be more demand to reach at a similar cost, though returns usually diminish."],
  },
};

/** Fixed advice per rule, used when no Claude API key is configured. Always labelled as rule-based. */
export const ruleAdvisor: Advisor = {
  kind: "rules",
  async run({ findings }) {
    return {
      output: {
        recommendations: findings.map((finding) => {
          const template = TEMPLATES[finding.rule];
          return {
            findingRef: finding.ref,
            kind: "optimisation" as const,
            title: template.title(finding.scope.campaignName ?? "this campaign"),
            action: template.action,
            reasoning: template.reasoning,
            effort: template.effort,
            metricKey: finding.metricKey,
            evidenceRefs: finding.evidence.map((e) => e.ref),
            hypotheses: template.hypotheses,
          };
        }),
        dataGaps: [],
      },
    };
  },
};
