/** Renders a stored report snapshot to PDF on the server, so it looks the same on every device. */
import { createRequire } from "node:module";
import PDFDocument from "pdfkit";
import {
  CHANNEL_LABELS,
  formatDate,
  formatMetric,
  METRICS,
  type Evidence,
  type MetricKey,
  type Report,
  type ReportBlock,
} from "@ami/shared";

const require = createRequire(import.meta.url);
/** Inter is embedded because the built-in PDF fonts have no rupee sign. */
const font = (weight: string) => require.resolve(`@expo-google-fonts/inter/${weight}/Inter_${weight}.ttf`);

const MARGIN = 48;
const INK = "#16181d";
const MUTED = "#5f6673";
const LINE = "#e3e5e9";
const BLUE = "#257de0";
const ORANGE = "#f47230";
const TAGS: Record<Evidence["type"], { label: string; colour: string }> = {
  measured: { label: "MEASURED", colour: "#1b6ec2" },
  sourced: { label: "SOURCED", colour: "#6d4fc4" },
  hypothesis: { label: "HYPOTHESIS", colour: "#9a5b00" },
};
const VERDICTS = { met: "Met", partly_met: "Partly met", not_met: "Not met", inconclusive: "Inconclusive" };

/** The next round number above a value, so axis labels read cleanly. */
function niceMax(value: number): number {
  const unit = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 4, 5, 8, 10].find((step) => step * unit >= value) ?? 10) * unit;
}

export function renderReportPdf(report: Report): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margin: MARGIN,
    bufferPages: true,
    info: { Title: `${report.client.name}: ${report.title}` },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.registerFont("regular", font("400Regular"));
  doc.registerFont("bold", font("600SemiBold"));

  const width = doc.page.width - MARGIN * 2;
  const bottom = () => doc.page.height - MARGIN - 16;
  const ensure = (height: number) => {
    if (doc.y + height > bottom()) doc.addPage();
  };
  const write = (text: string, size = 10, colour = INK, face = "regular", options: PDFKit.Mixins.TextOptions = {}) => {
    doc.font(face).fontSize(size).fillColor(colour).text(text, MARGIN, doc.y, { width, lineGap: 2, ...options });
  };
  const heading = (text: string, keepWithNext = 90) => {
    ensure(keepWithNext);
    doc.moveDown(1);
    write(text, 14, INK, "bold");
    doc.moveTo(MARGIN, doc.y + 2).lineTo(MARGIN + width, doc.y + 2).strokeColor(LINE).lineWidth(1).stroke();
    doc.y += 10;
  };

  const evidence = (items: Evidence[]) => {
    for (const item of items) {
      const tag = TAGS[item.type];
      const text = item.statedBy ? `${item.statement} (${item.statedBy})` : item.statement;
      const height = doc.font("regular").fontSize(8).heightOfString(text, { width: width - 72 });
      ensure(height + 4);
      const y = doc.y;
      doc.font("bold").fontSize(7).fillColor(tag.colour).text(tag.label, MARGIN, y + 1, { width: 68 });
      doc.font("regular").fontSize(8).fillColor(MUTED).text(text, MARGIN + 72, y, { width: width - 72 });
      doc.y = y + height + 3;
    }
  };
  const blocks = (list: ReportBlock[]) => {
    for (const block of list) {
      ensure(70);
      write(block.title, 10.5, INK, "bold");
      write(block.text);
      doc.y += 3;
      evidence(block.evidence);
      doc.y += 8;
    }
  };

  /** A plain table. The first column takes the spare width; the rest are right-aligned. */
  const table = (head: string[], rows: string[][], numberWidth = 74) => {
    const widths = [width - numberWidth * (head.length - 1), ...head.slice(1).map(() => numberWidth)];
    const row = (cells: string[], face: string, colour: string) => {
      doc.font(face).fontSize(8.5);
      const height = Math.max(...cells.map((c, i) => doc.heightOfString(c, { width: widths[i]! - 6 }))) + 8;
      if (doc.y + height > bottom()) {
        doc.addPage();
        if (cells !== head) row(head, "bold", MUTED);
      }
      const y = doc.y;
      let x = MARGIN;
      cells.forEach((cell, i) => {
        doc.font(face).fontSize(8.5).fillColor(colour).text(cell, x, y + 3, { width: widths[i]! - 6, align: i ? "right" : "left" });
        x += widths[i]!;
      });
      doc.moveTo(MARGIN, y + height).lineTo(MARGIN + width, y + height).strokeColor(LINE).lineWidth(0.5).stroke();
      doc.y = y + height;
    };
    row(head, "bold", MUTED);
    for (const cells of rows) row(cells, "regular", INK);
  };

  // Title block
  write(report.client.name, 22, INK, "bold");
  write([report.client.industry, report.client.locations].filter(Boolean).join(" · "), 10, MUTED);
  write(report.title, 12, INK, "bold");
  write(
    `${report.generatedBy === "ai" ? "Commentary written by Claude and checked against the evidence" : "Rule-based commentary (no AI used)"}. ` +
      `Created ${formatDate(report.createdAt.slice(0, 10))}. Every figure is calculated from imported campaign data. ` +
      `Spend ${report.client.spendIncludesTax ? "includes" : "excludes"} tax.`,
    8.5,
    MUTED,
  );
  doc.y += 4;
  write("Measured = calculated from your data. Sourced = stated by a named person or profile. Hypothesis = not yet verified.", 8.5, MUTED);

  heading("Key figures", 130);
  const cell = width / 3;
  let top = doc.y;
  report.kpis.slice(0, 6).forEach((kpi, i) => {
    const x = MARGIN + (i % 3) * cell;
    const y = top + Math.floor(i / 3) * 58;
    doc.roundedRect(x, y, cell - 8, 50, 4).strokeColor(LINE).lineWidth(1).stroke();
    doc.font("regular").fontSize(8).fillColor(MUTED).text(METRICS[kpi.key].label, x + 8, y + 7, { width: cell - 24 });
    doc.font("bold").fontSize(14).fillColor(INK).text(formatMetric(kpi.key, kpi.value), x + 8, y + 18, { width: cell - 24 });
    const change =
      kpi.changePct === null ? "No comparable period" : `${kpi.changePct >= 0 ? "▲" : "▼"} ${Math.abs(kpi.changePct).toFixed(1)}% vs previous`;
    doc.font("regular").fontSize(7.5).fillColor(MUTED).text(change, x + 8, y + 37, { width: cell - 24 });
  });
  top += Math.ceil(Math.min(report.kpis.length, 6) / 3) * 58;
  doc.y = top;

  heading("Summary");
  blocks(report.commentary.summary);

  const values = report.trend.flatMap((p) => (p.value === null ? [] : [p.value]));
  if (values.length > 1) {
    heading(`${METRICS[report.primaryMetric].label} over the period`, 170);
    const height = 90;
    const y = doc.y + 12;
    const left = MARGIN + 54;
    const span = width - 60;
    const max = niceMax(Math.max(...values) || 1);
    for (const part of [0, 0.5, 1]) {
      const line = y + height - part * height;
      doc.moveTo(left, line).lineTo(left + span, line).strokeColor(LINE).lineWidth(0.5).stroke();
      doc.font("regular").fontSize(7).fillColor(MUTED).text(formatMetric(report.primaryMetric, max * part), MARGIN, line - 4, { width: 48, align: "right" });
    }
    const at = (i: number, v: number) => [left + (i / (report.trend.length - 1)) * span, y + height - (v / max) * height] as const;
    let drawing = false;
    report.trend.forEach((point, i) => {
      if (point.value === null) {
        drawing = false;
        return;
      }
      const [px, py] = at(i, point.value);
      if (drawing) doc.lineTo(px, py);
      else doc.moveTo(px, py);
      drawing = true;
    });
    doc.strokeColor(BLUE).lineWidth(1.5).stroke();
    report.trend.forEach((point, i) => {
      if (point.value !== null) doc.circle(...at(i, point.value), 1.8).fill(BLUE);
    });
    const first = report.trend[0]!.date;
    const last = report.trend.at(-1)!.date;
    doc.font("regular").fontSize(7).fillColor(MUTED).text(formatDate(first), left, y + height + 4, { width: 90 });
    doc.text(formatDate(last), left + span - 90, y + height + 4, { width: 90, align: "right" });
    doc.y = y + height + 18;
  }

  const resultKey: MetricKey = { cpl: "leads", cac: "customers", roas: "revenue" }[report.primaryMetric] as MetricKey;
  const resultLabel = METRICS[resultKey].label.toLowerCase();
  heading("Channel performance", 150);
  doc.rect(MARGIN, doc.y + 2, 8, 8).fill(BLUE);
  doc.font("regular").fontSize(8).fillColor(MUTED).text("Share of spend", MARGIN + 12, doc.y, { width: 90 });
  const legendY = doc.y - doc.currentLineHeight();
  doc.rect(MARGIN + 110, legendY + 2, 8, 8).fill(ORANGE);
  doc.fillColor(MUTED).text(`Share of ${resultLabel}`, MARGIN + 122, legendY, { width: 160 });
  doc.y = legendY + 18;
  for (const channel of report.channels) {
    ensure(30);
    const y = doc.y;
    doc.font("regular").fontSize(8.5).fillColor(INK).text(CHANNEL_LABELS[channel.channel], MARGIN, y + 5, { width: 90 });
    [
      [channel.spendShare, BLUE],
      [channel.resultShare, ORANGE],
    ].forEach(([value, colour], i) => {
      const share = (value as number | null) ?? 0;
      const length = share * (width - 150);
      if (length > 0) doc.rect(MARGIN + 96, y + i * 11, length, 9).fill(colour as string);
      const label = value === null ? "n/a" : `${Math.round(share * 100)}%`;
      doc.font("regular").fontSize(7.5).fillColor(MUTED).text(label, MARGIN + 100 + length, y + i * 11, { width: 40 });
    });
    doc.y = y + 28;
  }
  doc.y += 4;
  table(
    ["Channel", "Spend", METRICS[resultKey].label, METRICS[report.primaryMetric].label, "CTR"],
    report.channels.map((c) => [
      CHANNEL_LABELS[c.channel],
      formatMetric("spend", c.spend),
      formatMetric(resultKey, c.results),
      formatMetric(report.primaryMetric, c.primary),
      formatMetric("ctr", c.ctr),
    ]),
    82,
  );
  doc.y += 10;
  blocks(report.commentary.channelAnalysis);

  heading("Campaign analysis", 140);
  const columns: MetricKey[] = [...new Set<MetricKey>(["spend", resultKey, report.primaryMetric, "ctr", "cvr"])];
  table(
    ["Campaign", ...columns.map((k) => METRICS[k].label)],
    report.campaigns.map((c) => [c.name, ...columns.map((k) => formatMetric(k, c.metrics[k].value))]),
    68,
  );
  doc.y += 10;
  blocks(report.commentary.campaignAnalysis);

  if (report.funnel.length) {
    heading("Funnel", 120);
    table(
      ["Stage", "Count", "From previous stage"],
      report.funnel.map((s) => [
        METRICS[s.key].label,
        formatMetric(s.key, s.value),
        s.rateFromPrevious === null ? "–" : `${(s.rateFromPrevious * 100).toFixed(2)}%`,
      ]),
      110,
    );
  }
  if (report.budget) {
    const b = report.budget;
    heading("Budget pacing", 70);
    write(
      `${formatMetric("spend", b.spentMinor)} spent of ${formatMetric("spend", b.budgetMinor)} after ${b.daysElapsed} of ${b.daysInMonth} days in the month: ` +
        `${Math.round(b.pace * 100)}% of planned pace.`,
    );
  }

  if (report.commentary.opportunities.length) {
    heading("Growth opportunities");
    blocks(report.commentary.opportunities);
  }
  if (report.commentary.nextSteps.length) {
    heading("Next steps");
    blocks(report.commentary.nextSteps);
  }
  // Anything already spelled out under next steps is not repeated.
  const covered = new Set(report.commentary.nextSteps.map((b) => b.title));
  const others = report.recommendations.filter((r) => !covered.has(r.title));
  if (others.length) {
    heading("Other open and accepted recommendations");
    for (const item of others) {
      ensure(70);
      write(`${item.title}${item.status === "accepted" ? " (accepted)" : ""}`, 10.5, INK, "bold");
      write(item.action);
      doc.y += 3;
      evidence(item.evidence);
      doc.y += 8;
    }
  }
  if (report.decisions.length) {
    heading("Decision journal", 100);
    table(
      ["Decision", "Review date", "Outcome"],
      report.decisions.map((d) => [d.title, formatDate(d.reviewDate), d.verdict ? VERDICTS[d.verdict] : "In progress"]),
      90,
    );
  }
  heading("Limits of this report", 80);
  for (const note of [
    ...report.dataGaps,
    "Attributed revenue and conversions are as reported by the ad platforms. Changes between periods do not show what caused them.",
  ]) {
    ensure(30);
    write(`• ${note}`, 9, MUTED);
  }

  const pages = doc.bufferedPageRange();
  for (let i = pages.start; i < pages.start + pages.count; i++) {
    doc.switchToPage(i);
    // Writing inside the bottom margin would otherwise start a new page.
    doc.page.margins.bottom = 0;
    doc
      .font("regular")
      .fontSize(8)
      .fillColor(MUTED)
      .text(`${report.client.name} · Page ${i + 1} of ${pages.count}`, MARGIN, doc.page.height - 30, { width, align: "right" });
  }
  doc.end();
  return done;
}
