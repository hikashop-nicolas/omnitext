import type { RecentEntry } from "../core/recent-files";
import type { RecentView } from "../core/welcome";

/** Only what this platform can reopen: Android documents in the app, file handles in the browser. */
export const usableHere = (entries: RecentEntry[], native: boolean): RecentEntry[] => entries.filter((e) => (native ? e.kind === "android" : e.kind === "handle"));

const TINT: Record<string, string> = { DOCX: "#2b579a", DOC: "#2b579a", ODT: "#2b579a", XLSX: "#217346", XLS: "#217346", ODS: "#217346", CSV: "#217346", PDF: "#d93025", MD: "#7c3aed" };

/** How a recent file shows on the start screen: its type badge and how long ago it was opened. */
export function recentView(e: RecentEntry, locale: string, now = Date.now()): RecentView {
  const ext = (e.name.includes(".") ? e.name.split(".").pop()! : "").toUpperCase().slice(0, 4) || "FILE";
  return { id: e.id, name: e.name, ext, tint: TINT[ext] ?? "#64748b", when: relativeTime(e.openedAt, locale, now) };
}

/** "now", "5 minutes ago", "yesterday"; a date past a month. */
export function relativeTime(at: number, locale: string, now = Date.now()): string {
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const mins = Math.round((at - now) / 60000);
  if (mins === 0) return rtf.format(0, "second"); // "now", not "this minute"
  if (Math.abs(mins) < 60) return rtf.format(mins, "minute");
  const hours = Math.round(mins / 60);
  if (Math.abs(hours) < 24) return rtf.format(hours, "hour");
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 30) return rtf.format(days, "day");
  return new Date(at).toLocaleDateString(locale);
}
