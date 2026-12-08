/**
 * Fixed text used when AI is off or may not see the client's data, so the product still works.
 * Output goes through the same checks as AI output and is always labelled "Rule-based".
 */
import { CHANNEL_LABELS, METRICS, type Channel, type ChannelPerformance, type Evidence, type Finding, type PrimaryMetric } from "@ami/shared";
import type { AdvisorOutput } from "../domain/evidence.ts";
import type { PersonaOutput } from "../domain/personas.ts";
import type { ReportOutput } from "../domain/report.ts";

type Template = {
  title: (name: string) => string;
  action: string;
  steps: string[];
  reasoning: string;
  effort: "low" | "medium" | "high";
  hypotheses: string[];
};

const TEMPLATES: Record<Finding["rule"], Template> = {
  no_result: {
    title: (name) => `Pause or fix ${name}`,
    action: "Check that conversion tracking fires. If it does, pause the campaign and move its budget to the strongest campaign.",
    steps: ["Submit a test enquiry and confirm it is recorded.", "If tracking works, pause the campaign.", "Move the budget to the best performer and watch its cost."],
    reasoning: "The campaign is spending without producing the result this client is measured on.",
    effort: "low",
    hypotheses: ["Tracking may be broken, or the audience may have no intent to buy."],
  },
  high_cost: {
    title: (name) => `Tighten targeting and budget on ${name}`,
    action: "Review audiences, search terms and placements, remove the weakest, and lower the budget until the cost improves.",
    steps: ["List audiences, terms and placements by cost.", "Exclude the weakest.", "Lower the budget and check the cost at review."],
    reasoning: "This campaign is doing clearly worse than the rest of the account.",
    effort: "medium",
    hypotheses: ["The targeting may be broader than the offer needs."],
  },
  worsening: {
    title: (name) => `Investigate the decline in ${name}`,
    action: "Compare creatives, bids and audiences with the earlier period and refresh the ads that have run longest.",
    steps: ["Note what changed since the earlier period.", "Replace the longest-running ads.", "Check the cost at review."],
    reasoning: "The campaign performed better in the previous period.",
    effort: "medium",
    hypotheses: ["The audience may be tiring of the same creative, or competition may have risen."],
  },
  low_conversion: {
    title: (name) => `Improve what happens after the click for ${name}`,
    action: "Check the landing page matches the ad's promise, loads quickly on phones and asks for less in its form.",
    steps: ["Open the page on a phone.", "Match its headline to the ad.", "Remove form fields you do not need."],
    reasoning: "People click but rarely go further, which points past the ad itself.",
    effort: "high",
    hypotheses: ["The landing page may not match what the ad promised."],
  },
  low_ctr: {
    title: (name) => `Test new creative for ${name}`,
    action: "Run a fresh headline and visual against the current ad, changing one thing at a time.",
    steps: ["Write a new headline.", "Run it beside the current ad.", "Keep the one that earns more clicks."],
    reasoning: "Similar campaigns on this channel get noticeably more clicks.",
    effort: "low",
    hypotheses: ["The message may not speak to this audience's main concern."],
  },
  opportunity: {
    title: (name) => `Give ${name} more budget, gradually`,
    action: "Raise the budget in small steps and stop if the cost starts to climb.",
    steps: ["Raise the budget a little.", "Wait for enough results to judge.", "Repeat while the cost holds."],
    reasoning: "This campaign is clearly more efficient than the rest of the account.",
    effort: "low",
    hypotheses: ["There may be more demand to reach at a similar cost, though returns usually diminish."],
  },
};

export function ruleAdvice(findings: Finding[]): AdvisorOutput {
  return {
    recommendations: findings.map((finding) => {
      const template = TEMPLATES[finding.rule];
      return {
        findingRef: finding.ref,
        kind: "optimisation",
        title: template.title(finding.scope.campaignName ?? "this campaign"),
        action: template.action,
        steps: template.steps,
        reasoning: template.reasoning,
        effort: template.effort,
        metricKey: finding.metricKey,
        evidenceRefs: finding.evidence.map((e) => e.ref),
        hypotheses: template.hypotheses,
      };
    }),
    dataGaps: [],
  };
}

/** An outline built only from what the business said, plus clearly marked assumptions to check. */
export function rulePersonas(sourced: Evidence[], channels: Channel[]): PersonaOutput {
  return {
    personas: [
      {
        name: "Primary buyer (draft outline)",
        summary: "A starting outline from the business profile and recorded statements. Replace the assumptions with what real buyers tell you.",
        ageRange: "Unknown",
        characteristics: [{ text: "Fits the offer and locations described in the business profile.", sourceRefs: sourced.slice(0, 2).map((e) => e.ref) }],
        painPoints: [{ text: "Wants to be sure the price and the result will match what was promised.", sourceRefs: [] }],
        interests: [{ text: "Compares examples of previous work before getting in touch.", sourceRefs: [] }],
        motivations: [{ text: "Wants the job done well with little effort on their side.", sourceRefs: [] }],
        channels: channels.slice(0, 3).map((channel) => ({ channel, reason: `Already used in this account through ${CHANNEL_LABELS[channel]}.` })),
        messageAngles: ["Show finished examples close to what they want.", "Explain clearly what is and is not included."],
        validationSteps: ["Ask recent buyers what nearly stopped them.", "Ask where they first heard of the business."],
      },
    ],
    dataGaps: ["No information about individual customers is held. Record what buyers say under Profile & sources."],
  };
}

/** Words for how a channel's share of results compares with its share of spend. */
function channelText({ spendShare, resultShare, results }: ChannelPerformance): string {
  if (!results) return "This channel took part of the budget and recorded no results in the period.";
  if (spendShare === null || resultShare === null) return "Its share of results cannot be calculated from the data.";
  if (resultShare > spendShare * 1.1) return "This channel returned a larger share of results than the share of budget it used.";
  if (resultShare < spendShare * 0.9) return "This channel used a larger share of the budget than the share of results it returned.";
  return "This channel's share of results is in line with its share of budget.";
}

export function ruleReport(input: {
  primary: PrimaryMetric;
  findings: Finding[];
  measured: Evidence[];
  channelRefs: { channel: Channel; ref: string }[];
  channels: ChannelPerformance[];
}): ReportOutput {
  const { primary, findings, measured, channelRefs, channels } = input;
  const metric = METRICS[primary].label.toLowerCase();
  const problems = findings.filter((f) => f.rule !== "opportunity");
  const wins = findings.filter((f) => f.rule === "opportunity");
  const fromFinding = (f: Finding) => ({
    title: TEMPLATES[f.rule].title(f.scope.campaignName ?? "this campaign"),
    text: TEMPLATES[f.rule].reasoning,
    evidenceRefs: f.evidence.map((e) => e.ref),
    hypotheses: TEMPLATES[f.rule].hypotheses,
  });
  const plain = (title: string, text: string, evidenceRefs: string[]) => ({ title, text, evidenceRefs, hypotheses: [] });
  return {
    summary: measured.length
      ? [
          plain(
            "Where the account stands",
            `The figures for this period are shown alongside. This report judges success by ${metric}.`,
            measured.slice(0, 3).map((e) => e.ref),
          ),
          plain(
            problems.length ? "Some campaigns need attention" : "No campaign crossed a warning threshold",
            problems.length
              ? "Backend checks flagged campaigns that are holding the account back. They are listed under next steps."
              : "Nothing was flagged with enough data to judge it.",
            problems[0]?.evidence.map((e) => e.ref) ?? [measured[0]!.ref],
          ),
        ]
      : [],
    channelAnalysis: channelRefs.map(({ channel, ref }) =>
      plain(CHANNEL_LABELS[channel], channelText(channels.find((c) => c.channel === channel)!), [ref]),
    ),
    campaignAnalysis: problems.slice(0, 4).map(fromFinding),
    opportunities: wins.slice(0, 3).map(fromFinding),
    nextSteps: problems.slice(0, 3).map((f) => ({ ...fromFinding(f), text: TEMPLATES[f.rule].action })),
    dataGaps: [],
  };
}
