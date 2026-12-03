import { addLine, append, type Comp, comps, type Doc, escapeText, first, type Line, lines, makeComp, makeLine, param, remove, render, setParam, unescapeText } from "./lines";

// Reading and changing one event or task. Everything the form does not show stays untouched.

/** A wall-clock moment: `zone` is an IANA name or the file's own TZID, "UTC", or "" for none. */
export interface When {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM, or HH:MM:SS when there are seconds; "" for a whole day
  zone: string;
}

export const text = (c: Comp, name: string): string => {
  const l = first(c, name);
  return l ? unescapeText(l.value) : "";
};

export function setValue(c: Comp, name: string, value: string | null, eol: string): void {
  const l = first(c, name);
  if (value === null || value === "") {
    if (l) remove(c, l);
  } else if (l) {
    l.value = value;
    render(l, eol);
  } else addLine(c, makeLine(name, [], value, eol), eol);
}

export function setText(c: Comp, name: string, s: string, eol: string): void {
  // Some apps keep an HTML copy of the description, which would go on showing the old text.
  if (name === "DESCRIPTION") for (const l of lines(c, "X-ALT-DESC")) remove(c, l);
  const l = first(c, name);
  if (l && name === "DESCRIPTION") setParam(l, "ALTREP", null);
  setValue(c, name, name === "URL" ? s.trim() : escapeText(s), eol);
}

export function readWhen(l: Line | undefined): When | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(l?.value.trim() ?? "");
  if (!l || !m) return null;
  const time = m[4] ? `${m[4]}:${m[5]}${m[6] !== "00" ? `:${m[6]}` : ""}` : "";
  return { date: `${m[1]}-${m[2]}-${m[3]}`, time, zone: !time ? "" : m[7] ? "UTC" : (param(l, "TZID") ?? "") };
}

export function writeValue(w: When): string {
  const d = w.date.replace(/-/g, "");
  if (!w.time) return d;
  const [h, m, s] = w.time.split(":");
  return `${d}T${h}${m}${s ?? "00"}${w.zone === "UTC" ? "Z" : ""}`;
}

function setWhen(c: Comp, name: string, w: When, eol: string): void {
  let l = first(c, name);
  if (!l) {
    l = makeLine(name, [], "", eol);
    addLine(c, l, eol);
  }
  setParam(l, "VALUE", w.time ? null : "DATE");
  setParam(l, "TZID", w.time && w.zone && w.zone !== "UTC" ? w.zone : null);
  l.value = writeValue(w);
  render(l, eol);
}

/** Wall-clock milliseconds, for sums that ignore the zone. */
const wall = (w: When): number => Date.parse(`${w.date}T${w.time || "00:00"}Z`);
function shift(w: When, ms: number): When {
  const iso = new Date(wall(w) + ms).toISOString();
  return { date: iso.slice(0, 10), time: w.time ? iso.slice(11, w.time.length > 5 ? 19 : 16) : "", zone: w.zone };
}

const DAY = 86_400_000;

export function durationMs(s: string): number | null {
  const m = /^([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(s.trim());
  if (!m) return null;
  const n = (i: number): number => Number(m[i] ?? 0);
  return (m[1] === "-" ? -1 : 1) * (n(2) * 7 * DAY + n(3) * DAY + n(4) * 3_600_000 + n(5) * 60_000 + n(6) * 1000);
}

export const start = (c: Comp): When | null => readWhen(first(c, "DTSTART"));

/** The end as people say it: the last day of a whole-day event, not the day after. */
export function end(c: Comp): When | null {
  const s = start(c);
  if (!s) return null;
  const l = first(c, "DTEND");
  const e = l ? readWhen(l) : null;
  if (l && !e) return null;
  if (e) return e.time ? e : lastDay(s, shift(e, -DAY));
  const d = durationMs(first(c, "DURATION")?.value ?? "");
  if (d !== null) return s.time ? shift(s, d) : lastDay(s, shift(s, d - DAY));
  return s;
}
const lastDay = (s: When, e: When): When => (wall(e) < wall(s) ? s : e);

function writeEnd(c: Comp, e: When, eol: string): void {
  for (const l of lines(c, "DURATION")) remove(c, l);
  setWhen(c, "DTEND", e.time ? e : shift(e, DAY), eol);
}

export function setEnd(c: Comp, e: When, eol: string): void {
  writeEnd(c, e, eol);
}

/** Dates tied to the start of a series: skipped, added and individually changed ones. */
function seriesLines(doc: Doc, c: Comp): Line[] {
  const own = [...lines(c, "EXDATE"), ...lines(c, "RDATE")];
  if (first(c, "RECURRENCE-ID")) return own;
  return [...own, ...overrides(doc, c).flatMap((o) => lines(o, "RECURRENCE-ID"))];
}

const parents = (doc: Doc): { items: Comp["items"] }[] => [doc, ...comps(doc, "VCALENDAR")];

export function allOf(doc: Doc, name: string): Comp[] {
  return parents(doc).flatMap((p) => comps(p, name));
}

/** The calendar a component sits in. */
export function calendarOf(doc: Doc, c: Comp): { items: Comp["items"] } {
  return parents(doc).find((p) => p.items.includes(c)) ?? doc;
}

export function overrides(doc: Doc, c: Comp): Comp[] {
  const uid = first(c, "UID")?.value;
  if (!uid || first(c, "RECURRENCE-ID")) return [];
  return comps(calendarOf(doc, c), c.name).filter((o) => o !== c && first(o, "UID")?.value === uid && first(o, "RECURRENCE-ID"));
}

/** Whether the start may only move as a whole: changing its zone or kind would lose the skipped dates. */
export function zoneLocked(doc: Doc, c: Comp): boolean {
  return !!first(c, "RECURRENCE-ID") || seriesLines(doc, c).length > 0;
}

/** Whether the start cannot be changed at all without breaking those dates. */
export function startLocked(doc: Doc, c: Comp): boolean {
  if (first(c, "RECURRENCE-ID")) return false;
  const s = start(c);
  return seriesLines(doc, c).some((l) => l.value.split(",").some((v) => {
    const w = readWhen({ ...l, value: v });
    return !w || !s || w.zone !== s.zone || !!w.time !== !!s.time;
  }));
}

const CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
export const dayCode = (date: string): string => CODES[new Date(`${date}T00:00Z`).getUTCDay()]!;

/** Moves the start; the end, the skipped dates and a single-day rule follow. */
export function setStart(doc: Doc, c: Comp, w: When, eol: string): void {
  const old = start(c);
  const oldEnd = end(c);
  const hadEnd = !!first(c, "DTEND") || !!first(c, "DURATION");
  const moved = old ? wall({ ...w, time: w.time || "00:00" }) - wall({ ...old, time: old.time || "00:00" }) : 0;
  if (old && !first(c, "RECURRENCE-ID") && old.zone === w.zone && !!old.time === !!w.time && moved) {
    for (const l of seriesLines(doc, c)) {
      l.value = l.value.split(",").map((v) => {
        const x = readWhen({ ...l, value: v });
        return x ? writeValue(shift(x, moved)) : v;
      }).join(",");
      render(l, eol);
    }
  }
  setWhen(c, "DTSTART", w, eol);
  if (old && oldEnd && hadEnd) {
    const keepsDuration = !!old.time === !!w.time && !first(c, "DTEND");
    if (!keepsDuration) {
      const length = wall(oldEnd) - wall(old);
      let e: When;
      if (!w.time) e = { ...shift({ ...w, time: "" }, Math.floor(length / DAY) * DAY), zone: "" };
      else if (!old.time) e = shift(w, length + 3_600_000);
      else e = shift(w, length);
      // An end in a zone of its own keeps that zone.
      if (w.time && old.time && oldEnd.zone !== old.zone) e = { ...shift(oldEnd, moved), zone: oldEnd.zone };
      writeEnd(c, e, eol);
    }
  }
  const r = first(c, "RRULE");
  if (r && old) {
    let v = r.value;
    if (old.date !== w.date) {
      v = v.replace(/(^|;)BYDAY=([A-Z]{2})(?=;|$)/i, (m, p: string, d: string) => (/FREQ=WEEKLY/i.test(v) && d.toUpperCase() === dayCode(old.date) ? `${p}BYDAY=${dayCode(w.date)}` : m));
      v = v.replace(/(^|;)BYMONTHDAY=(\d+)(?=;|$)/i, (m, p: string, d: string) => (Number(d) === Number(old.date.slice(8)) ? `${p}BYMONTHDAY=${Number(w.date.slice(8))}` : m));
      v = v.replace(/(^|;)BYMONTH=(\d+)(?=;|$)/i, (m, p: string, d: string) => (Number(d) === Number(old.date.slice(5, 7)) ? `${p}BYMONTH=${Number(w.date.slice(5, 7))}` : m));
    }
    const u = /(^|;)UNTIL=([^;]+)/i.exec(v);
    if (u && (!!old.time !== !!w.time || old.zone !== w.zone || old.time !== w.time)) {
      const day = untilDate(u[2]!, old);
      v = v.replace(u[0], `${u[1]}UNTIL=${untilValue(day, w)}`);
    }
    if (v !== r.value) {
      r.value = v;
      render(r, eol);
    }
  }
}

/** Whether the end comes before the start. */
export function endsTooEarly(c: Comp): boolean {
  const s = start(c);
  const e = end(c);
  if (!s || !e) return false;
  const a = s.zone === e.zone ? wall(s) : (instant(s) ?? wall(s));
  const b = s.zone === e.zone ? wall(e) : (instant(e) ?? wall(e));
  return b < a;
}

/** Turns "all day" on or off. */
export function setAllDay(doc: Doc, c: Comp, on: boolean, zone: string, eol: string): void {
  const s = start(c);
  if (!s || !s.time === on) return;
  const e = end(c) ?? s;
  setStart(doc, c, on ? { date: s.date, time: "", zone: "" } : { date: s.date, time: "09:00", zone }, eol);
  if (on) writeEnd(c, { date: e.date, time: "", zone: "" }, eol);
  else writeEnd(c, { date: e.date, time: "10:00", zone }, eol);
}

// --- time zones ---------------------------------------------------------------------------

export function knownZone(zone: string): boolean {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();
/** Minutes east of UTC at an instant. */
export function offsetAt(zone: string, ms: number): number {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    formatters.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, x.value])) as Record<string, string>;
  const local = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  return Math.round((local - Math.floor(ms / 1000) * 1000) / 60_000);
}

/** The real moment, or null when the zone is unknown or there is none. */
export function instant(w: When): number | null {
  if (!w.time) return null;
  const t = wall(w);
  if (w.zone === "UTC") return t;
  if (!knownZone(w.zone)) return null;
  let ms = t - offsetAt(w.zone, t) * 60_000;
  ms = t - offsetAt(w.zone, ms) * 60_000;
  return ms;
}

export const localZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

const two = (n: number): string => String(n).padStart(2, "0");
const offsetText = (min: number): string => `${min < 0 ? "-" : "+"}${two(Math.floor(Math.abs(min) / 60))}${two(Math.abs(min) % 60)}`;
const stamp = (ms: number): string => new Date(ms).toISOString().replace(/[-:]|\.\d+Z/g, "");

interface Change { at: number; from: number; to: number }

function changesIn(zone: string, year: number): Change[] {
  const out: Change[] = [];
  let prev = offsetAt(zone, Date.UTC(year, 0, 1));
  for (let d = Date.UTC(year, 0, 1); d < Date.UTC(year + 1, 0, 1); d += DAY) {
    const next = offsetAt(zone, d + DAY);
    if (next === prev) continue;
    let lo = d;
    let hi = d + DAY;
    while (hi - lo > 60_000) {
      const mid = Math.floor((lo + hi) / 120_000) * 60_000;
      if (offsetAt(zone, mid) === prev) lo = mid;
      else hi = mid;
    }
    out.push({ at: hi, from: prev, to: next });
    prev = next;
  }
  return out;
}

/** The time zone definition a file must carry for the times that name it. */
export function makeZone(zone: string, year: number, eol: string): Comp {
  const tz = makeComp("VTIMEZONE", eol, [makeLine("TZID", [], zone, eol)]);
  const part = (kind: string, at: number, from: number, to: number, rule: string | null): void => {
    const c = makeComp(kind, eol, [
      makeLine("DTSTART", [], stamp(at + from * 60_000), eol),
      makeLine("TZOFFSETFROM", [], offsetText(from), eol),
      makeLine("TZOFFSETTO", [], offsetText(to), eol),
    ]);
    if (rule) c.items.push(makeLine("RRULE", [], rule, eol));
    tz.items.push(c);
  };
  const changes = changesIn(zone, year);
  const kind = (c: Change): string => (c.to > c.from ? "DAYLIGHT" : "STANDARD");
  if (changes.length === 2) {
    const rules = changes.map((c) => yearlyRule(c));
    // The rule must hold in later years too, or the changes are listed one by one.
    const holds = rules.findIndex((rs, i) => !rs.some((r) => [1, 2, 3, 4, 5, 6, 7].every((n) => {
      const later = changesIn(zone, year + n)[i];
      return later && yearlyRule(later).includes(r);
    }))) < 0;
    if (holds) {
      changes.forEach((c, i) => {
        const r = rules[i]!.find((x) => [1, 2, 3, 4, 5, 6, 7].every((n) => yearlyRule(changesIn(zone, year + n)[i]!).includes(x)))!;
        const before = changesIn(zone, year - 1)[i];
        const from = before && yearlyRule(before).includes(r) ? before : c;
        part(kind(c), from.at, from.from, from.to, r);
      });
      return tz;
    }
  }
  const opening = Date.UTC(year - 1, 0, 1);
  const base = offsetAt(zone, opening);
  part("STANDARD", opening - base * 60_000, base, base, null);
  for (let y = year - 1; y <= year + 10; y++) for (const c of changesIn(zone, y)) part(kind(c), c.at, c.from, c.to, null);
  return tz;
}

/** The yearly rules a change fits: "the second Sunday of March", "the last Sunday of October". */
function yearlyRule(c: Change): string[] {
  const d = new Date(c.at + c.from * 60_000);
  const n = Math.ceil(d.getUTCDate() / 7);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const by = (k: number): string => `FREQ=YEARLY;BYMONTH=${d.getUTCMonth() + 1};BYDAY=${k}${CODES[d.getUTCDay()]}`;
  return [...(d.getUTCDate() + 7 > last ? [by(-1)] : []), ...(n <= 4 ? [by(n)] : [])];
}

/** Adds the definition of a zone the calendar does not have yet. */
export function ensureZone(doc: Doc, c: Comp, zone: string): void {
  if (!zone || zone === "UTC" || !knownZone(zone)) return;
  const cal = calendarOf(doc, c);
  if (comps(cal, "VTIMEZONE").some((z) => first(z, "TZID")?.value === zone)) return;
  const year = Number((start(c)?.date ?? new Date().toISOString()).slice(0, 4));
  const at = cal.items.findIndex((i) => i.kind === "comp");
  const tz = makeZone(zone, year, doc.eol);
  if (at < 0) append(cal, tz, doc.eol);
  else cal.items.splice(at, 0, tz);
}

// --- repeats -------------------------------------------------------------------------------

export interface Repeat {
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  /** Weekly only. */
  days: string[];
  count: number | null;
  until: string | null; // YYYY-MM-DD, as the event's zone has it
}

function untilDate(v: string, s: When): string {
  const w = readWhen({ kind: "line", raw: "", group: "", name: "", params: [], value: v });
  if (!w) return "";
  if (w.zone !== "UTC" || s.zone === "UTC" || !knownZone(s.zone)) return w.date;
  const ms = instant(w)!;
  return new Date(ms + offsetAt(s.zone, ms) * 60_000).toISOString().slice(0, 10);
}

function untilValue(day: string, s: When): string {
  if (!s.time) return day.replace(/-/g, "");
  const at: When = { date: day, time: s.time, zone: s.zone };
  const ms = instant(at);
  return ms === null ? writeValue({ ...at, zone: "" }) : `${stamp(ms)}Z`;
}

/** The rule as the form shows it; null for none, "custom" when the form cannot hold it. */
export function repeat(c: Comp): Repeat | null | "custom" {
  const rules = lines(c, "RRULE");
  if (!rules.length) return null;
  const s = start(c);
  if (rules.length > 1 || !s) return "custom";
  const r: Repeat = { freq: "DAILY", interval: 1, days: [], count: null, until: null };
  let freq = "";
  for (const part of rules[0]!.value.split(";")) {
    if (!part) continue;
    const [k, v = ""] = part.split("=");
    switch (k!.toUpperCase()) {
      case "FREQ": freq = v.toUpperCase(); break;
      case "INTERVAL": r.interval = Number(v) || 1; break;
      case "COUNT": r.count = Number(v) || null; break;
      case "UNTIL": r.until = untilDate(v, s) || null; break;
      case "WKST": break;
      case "BYDAY": r.days = v.toUpperCase().split(","); break;
      case "BYMONTHDAY": if (Number(v) !== Number(s.date.slice(8))) return "custom"; break;
      case "BYMONTH": if (Number(v) !== Number(s.date.slice(5, 7))) return "custom"; break;
      default: return "custom";
    }
  }
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq)) return "custom";
  r.freq = freq as Repeat["freq"];
  if (r.days.length && (r.freq !== "WEEKLY" || r.days.some((d) => !CODES.includes(d)))) return "custom";
  if (/BYMONTH=/i.test(rules[0]!.value) && r.freq !== "YEARLY") return "custom";
  if (/BYMONTHDAY=/i.test(rules[0]!.value) && r.freq !== "MONTHLY" && r.freq !== "YEARLY") return "custom";
  return r;
}

export function setRepeat(doc: Doc, c: Comp, r: Repeat | null, eol: string): void {
  if (!r) {
    for (const n of ["RRULE", "EXDATE", "RDATE"]) for (const l of lines(c, n)) remove(c, l);
    const cal = calendarOf(doc, c);
    for (const o of overrides(doc, c)) remove(cal, o);
    return;
  }
  const old = first(c, "RRULE")?.value ?? "";
  const wkst = /(?:^|;)(WKST=[A-Z]{2})/i.exec(old)?.[1];
  const s = start(c);
  const p = [`FREQ=${r.freq}`];
  if (r.interval > 1) p.push(`INTERVAL=${r.interval}`);
  if (r.until && s) p.push(`UNTIL=${untilValue(r.until, s)}`);
  else if (r.count) p.push(`COUNT=${r.count}`);
  if (r.freq === "WEEKLY" && r.days.length) p.push(`BYDAY=${r.days.join(",")}`);
  if (wkst) p.push(wkst);
  setValue(c, "RRULE", p.join(";"), eol);
}

// --- reminders -----------------------------------------------------------------------------

/** Minutes before the start, or null for a reminder the form cannot hold. */
export function reminderMinutes(a: Comp): number | null {
  const l = first(a, "TRIGGER");
  if (!l || /^END$/i.test(param(l, "RELATED") ?? "")) return null;
  const d = durationMs(l.value);
  return d === null || d > 0 || d % 60_000 ? null : -d / 60_000;
}

const trigger = (min: number): string => (min === 0 ? "PT0S" : min % 10_080 === 0 ? `-P${min / 10_080}W` : min % 1440 === 0 ? `-P${min / 1440}D` : min % 60 === 0 ? `-PT${min / 60}H` : `-PT${min}M`);

export function setReminder(a: Comp, min: number, eol: string): void {
  const l = first(a, "TRIGGER")!;
  l.value = trigger(min);
  setParam(l, "VALUE", null);
  render(l, eol);
  // A reminder already dismissed at its old time must ring at the new one.
  for (const n of ["ACKNOWLEDGED", "X-WR-ALARMUID"]) for (const x of lines(a, n)) remove(a, x);
}

export function addReminder(c: Comp, min: number, eol: string): void {
  append(c, makeComp("VALARM", eol, [
    makeLine("ACTION", [], "DISPLAY", eol),
    makeLine("DESCRIPTION", [], escapeText(text(c, "SUMMARY")) || "Reminder", eol),
    makeLine("TRIGGER", [], trigger(min), eol),
  ]), eol);
}

// --- whole components ----------------------------------------------------------------------

const utcNow = (now: Date): string => now.toISOString().replace(/[-:]|\.\d+/g, "");

/** Says the event changed, so a calendar that has it already takes the new version. */
export function touch(c: Comp, eol: string, now = new Date()): void {
  for (const n of ["DTSTAMP", "LAST-MODIFIED"]) if (first(c, n)) setValue(c, n, utcNow(now), eol);
  setValue(c, "SEQUENCE", String((Number(first(c, "SEQUENCE")?.value) || 0) + 1), eol);
}

export function newEvent(doc: Doc, date: string): Comp {
  const eol = doc.eol;
  let cal = comps(doc, "VCALENDAR")[0];
  if (!cal) {
    cal = makeComp("VCALENDAR", eol, [makeLine("VERSION", [], "2.0", eol), makeLine("PRODID", [], "-//Omnitext//EN", eol)]);
    append(doc, cal, eol);
  }
  const zone = localZone();
  const c = makeComp("VEVENT", eol, [
    makeLine("UID", [], crypto.randomUUID(), eol),
    makeLine("DTSTAMP", [], utcNow(new Date()), eol),
  ]);
  append(cal, c, eol);
  setWhen(c, "DTSTART", { date, time: "09:00", zone }, eol);
  setWhen(c, "DTEND", { date, time: "10:00", zone }, eol);
  ensureZone(doc, c, zone);
  return c;
}

/** Deletes an event; a series goes with the dates changed one by one. */
export function deleteEvent(doc: Doc, c: Comp): void {
  const cal = calendarOf(doc, c);
  for (const o of overrides(doc, c)) remove(cal, o);
  remove(cal, c);
}

export function setDone(c: Comp, done: boolean, eol: string, now = new Date()): void {
  setValue(c, "STATUS", done ? "COMPLETED" : "NEEDS-ACTION", eol);
  setValue(c, "COMPLETED", done ? utcNow(now) : null, eol);
  setValue(c, "PERCENT-COMPLETE", done ? "100" : null, eol);
}

export const due = (c: Comp): When | null => readWhen(first(c, "DUE"));
export const setDue = (c: Comp, w: When | null, eol: string): void => {
  if (w) setWhen(c, "DUE", w, eol);
  else setValue(c, "DUE", null, eol);
};
