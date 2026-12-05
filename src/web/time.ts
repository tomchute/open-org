/** A time in the configured zone, for example `2026-12-05 14:30 (Europe/London)`. Falls back to UTC on a bad zone. */
export function formatTime(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const render = (tz: string): string => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(d);
    const p = (t: string): string => parts.find((x) => x.type === t)?.value ?? "";
    return `${p("year")}-${p("month")}-${p("day")} ${p("hour")}:${p("minute")} (${tz})`;
  };
  try {
    return render(timeZone);
  } catch {
    return render("UTC");
  }
}
