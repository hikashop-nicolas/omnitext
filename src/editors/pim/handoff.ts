import { type Comp, comps, type Doc, first, lines, makeComp, makeLine, serializeItems } from "./lines";
import * as I from "./ical";
import * as V from "./vcard";

// Handing one event or contact to another app: a filled-in form on a website or in an Android app,
// or a file of its own. The person still confirms there.

export interface EventParts {
  title: string;
  place: string;
  notes: string;
  allDay: boolean;
  start: I.When;
  /** For a whole-day event, the last day. */
  end: I.When;
  startMs: number;
  /** For a whole-day event, the midnight after the last day. */
  endMs: number;
  zone: string;
  rule: string;
  /** Some dates of the series are skipped or changed: a filled-in form cannot say so. */
  skips: boolean;
}

const DAY = 86_400_000;

/** A time without a zone is read as local, as calendars do. */
const moment = (w: I.When): number | null => I.instant(w.zone ? w : { ...w, zone: I.localZone() });

/** Null when the times are in a zone this device does not know: guessing would give a wrong hour. */
export function eventParts(doc: Doc, c: Comp): EventParts | null {
  const start = I.start(c);
  const end = I.end(c);
  if (!start || !end) return null;
  const allDay = !start.time;
  const startMs = allDay ? Date.parse(`${start.date}T00:00Z`) : moment(start);
  const endMs = allDay ? Date.parse(`${end.date}T00:00Z`) + DAY : moment(end);
  if (startMs === null || endMs === null) return null;
  return {
    title: I.text(c, "SUMMARY"), place: I.text(c, "LOCATION"), notes: I.text(c, "DESCRIPTION"),
    allDay, start, end, startMs, endMs, zone: allDay ? "UTC" : start.zone || I.localZone(),
    rule: first(c, "RECURRENCE-ID") ? "" : (first(c, "RRULE")?.value ?? ""),
    skips: I.overrides(doc, c).length + lines(c, "EXDATE").length + lines(c, "RDATE").length > 0,
  };
}

const compact = (ms: number): string => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, "");
/** A link has a limited length. */
const short = (s: string): string => (s.length > 1200 ? `${[...s].slice(0, 1200).join("")}…` : s);

export function googleUrl(e: EventParts): string {
  const day = (ms: number): string => compact(ms).slice(0, 8);
  const q = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: e.allDay ? `${day(e.startMs)}/${day(e.endMs)}` : `${compact(e.startMs)}/${compact(e.endMs)}` });
  if (e.place) q.set("location", e.place);
  if (e.notes) q.set("details", short(e.notes));
  if (!e.allDay) q.set("ctz", e.zone === "UTC" ? "Etc/UTC" : e.zone);
  if (e.rule) q.set("recur", `RRULE:${e.rule}`);
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** Outlook's link cannot carry a repeat. */
export function outlookUrl(e: EventParts): string {
  const at = (ms: number): string => new Date(ms).toISOString().replace(/\.\d+/, "");
  const q = new URLSearchParams({ path: "/calendar/action/compose", rru: "addevent", subject: e.title, startdt: e.allDay ? e.start.date : at(e.startMs), enddt: e.allDay ? new Date(e.endMs).toISOString().slice(0, 10) : at(e.endMs) });
  if (e.allDay) q.set("allday", "true");
  if (e.place) q.set("location", e.place);
  if (e.notes) q.set("body", short(e.notes));
  // Outlook shows a "+" for a space written that way.
  return `https://outlook.live.com/calendar/0/deeplink/compose?${q.toString().replace(/\+/g, "%20")}`;
}

/** A calendar file holding one event (with the dates changed one by one) and the zones it uses. */
export function eventFile(doc: Doc, c: Comp): string {
  const eol = doc.eol;
  const cal = I.calendarOf(doc, c);
  const own = "kind" in cal ? (cal as Comp).items.filter((i) => i.kind === "line" && (i.name === "VERSION" || i.name === "PRODID" || i.name === "CALSCALE")) : [];
  const events = [c, ...I.overrides(doc, c)];
  const used = serializeItems(events);
  const zones = comps(cal, "VTIMEZONE").filter((z) => used.includes(first(z, "TZID")?.value ?? "\0"));
  const head = own.length ? own : [makeLine("VERSION", [], "2.0", eol), makeLine("PRODID", [], "-//Omnitext//EN", eol)];
  return serializeItems([makeComp("VCALENDAR", eol, [...head, ...zones, ...events])]);
}

export const contactFile = (c: Comp, eol: string): string => serializeItems([c]).replace(/\s*$/, eol);

export interface ContactParts {
  name: string;
  company: string;
  job: string;
  phones: string[];
  emails: string[];
  address: string;
  notes: string;
}

export function contactParts(c: Comp): ContactParts {
  const all = (n: string): string[] => lines(c, n).map((l) => V.lineText(l).replace(/^(tel|mailto):/i, "")).filter(Boolean);
  const p = V.parts(first(c, "ADR"), 7);
  return {
    name: V.text(c, "FN") || V.composeName(V.parts(first(c, "N"), 5)), company: V.parts(first(c, "ORG"), 1)[0]!, job: V.text(c, "TITLE"),
    phones: all("TEL"), emails: all("EMAIL"), address: [p[2], p[3], p[4], p[5], p[6]].filter(Boolean).join(", "), notes: V.text(c, "NOTE"),
  };
}

/** Whether Android's form leaves part of this contact out (it takes three phones and emails, one address). */
export const contactIsPartial = (c: Comp): boolean =>
  lines(c, "TEL").length > 3 || lines(c, "EMAIL").length > 3 || lines(c, "ADR").length > 1 || ["PHOTO", "BDAY", "URL"].some((n) => !!first(c, n));

/** A safe file name from a title. */
export const fileName = (title: string, ext: string): string => `${title.replace(/[\\/:*?"<>|\p{Cc}]/gu, " ").trim().slice(0, 60) || "omnitext"}${ext}`;
