const DAY = 86_400_000;

const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`);

export const addDays = (date: string, days: number): string =>
  new Date(toMs(date) + days * DAY).toISOString().slice(0, 10);

export const diffDays = (from: string, to: string): number => Math.round((toMs(to) - toMs(from)) / DAY);

/** Calendar date right now in the given timezone. */
export const todayIn = (timeZone = "Asia/Kolkata", now = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export const previousRange = (from: string, to: string) => {
  const length = diffDays(from, to) + 1;
  return { from: addDays(from, -length), to: addDays(from, -1) };
};
