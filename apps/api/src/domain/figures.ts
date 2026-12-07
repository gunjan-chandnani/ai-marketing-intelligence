/**
 * AI text may not state quantities: every figure a user sees is calculated by the backend.
 * This rejects digits in any script, money and percent signs, and quantities written in words.
 */

/** Terms that contain digits but describe a product or tool, not a measurement. */
const ALLOWED_PATTERNS = [
  /\b(GA4|B2B|B2C|D2C|4G|5G|24\/7|24x7|K-12)\b/gi,
  /\b\d(\s?(and|or|&|\/|to|-)\s?\d)?\s?BHK\b/gi,
];

const SYMBOLS = /[\p{Nd}%₹$€£]/u;

const WORDS =
  /\b(percent(age points?)?|per cent|rupees?|lakhs?|crores?|INR|millions?|(two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|hundred)[- ]?(fold|times)|twice as|thrice|doubl(e|es|ed|ing)(?![- ]check)|tripl(e|es|ed|ing)|halv(e|es|ed|ing))\b|\bRs\.?(?=\s)/i;

export function containsFigure(text: string, allowedNames: string[] = []): boolean {
  let rest = text;
  for (const name of [...allowedNames].sort((a, b) => b.length - a.length)) {
    if (name) rest = rest.split(name).join(" ");
  }
  for (const pattern of ALLOWED_PATTERNS) rest = rest.replace(pattern, " ");
  return SYMBOLS.test(rest) || WORDS.test(rest);
}
