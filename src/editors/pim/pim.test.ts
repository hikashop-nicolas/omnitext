import { describe, expect, it } from "vitest";
import * as H from "./handoff";
import * as I from "./ical";
import { comps, first, lines, parseDoc, serializeDoc, type Comp } from "./lines";
import * as V from "./vcard";

const crlf = (s: string): string => s.trim().split("\n").join("\r\n") + "\r\n";
const E = "\r\n";

const CARD = crlf(`
BEGIN:VCARD
VERSION:3.0
N:Doe;Jane;;;
FN:Jane Doe
item1.EMAIL;type=INTERNET;type=pref:jane@example.com
item1.X-ABLabel:_$!<School>!$_
TEL;TYPE=CELL,VOICE:+1 555 0100
NOTE:A long note\\, folded over several lines so that its folding has to be ke
 pt exactly as it was
X-CUSTOM;X-A="b:c;d":kept
END:VCARD
`);

const CARD21 = crlf(`
BEGIN:VCARD
VERSION:2.1
N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Dup=C3=A9;Zo=C3=A9;;;
FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Zo=C3=A9 =
Dup=C3=A9
TEL;HOME;PREF:0102030405
PHOTO;ENCODING=BASE64;JPEG:/9j/4AAQ
 SkZJRg==

NOTE:end
END:VCARD
`);

const CAL = crlf(`
BEGIN:VCALENDAR
VERSION:2.0
X-WR-CALNAME:Test
BEGIN:VEVENT
UID:a@example.com
DTSTAMP:20260101T000000Z
DTSTART;TZID=Europe/Paris:20261005T090000
DTEND;TZID=Europe/Paris:20261005T100000
RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261130T080000Z
EXDATE;TZID=Europe/Paris:20261012T090000,20261019T090000
SUMMARY:Class\\, weekly
X-THING:keep
BEGIN:VALARM
ACTION:DISPLAY
DESCRIPTION:x
TRIGGER:-PT15M
END:VALARM
END:VEVENT
BEGIN:VEVENT
UID:a@example.com
RECURRENCE-ID;TZID=Europe/Paris:20261026T090000
DTSTART;TZID=Europe/Paris:20261026T140000
DTEND;TZID=Europe/Paris:20261026T150000
SUMMARY:Class\\, moved
END:VEVENT
END:VCALENDAR
`);

const card = (t: string): { doc: ReturnType<typeof parseDoc>; c: Comp } => {
  const doc = parseDoc(t);
  return { doc, c: comps(doc, "VCARD")[0]! };
};
const cal = (t = CAL): { doc: ReturnType<typeof parseDoc>; c: Comp } => {
  const doc = parseDoc(t);
  return { doc, c: I.allOf(doc, "VEVENT")[0]! };
};
/** The lines that differ between two texts. */
const diff = (a: string, b: string): { gone: string[]; added: string[] } => {
  const x = a.split(/\r?\n/), y = b.split(/\r?\n/);
  return { gone: x.filter((l) => !y.includes(l)), added: y.filter((l) => !x.includes(l)) };
};

describe("text model", () => {
  it("writes untouched files back exactly, broken ones included", () => {
    const odd = ["", "\n", "hello", "BEGIN:VCARD\nFN:x", CARD.replace(/\r\n/g, "\n"), CARD.slice(0, -2), "END:VCARD\r\n" + CARD, CARD + "\r\n\r\n" + CARD21, " lead\r\nBEGIN:VEVENT\r\nEND:VCARD\r\n"];
    for (const t of [CARD, CARD21, CAL, ...odd]) expect(serializeDoc(parseDoc(t))).toBe(t);
  });
  it("folds at 75 bytes without cutting a character", () => {
    const { doc, c } = card(CARD);
    V.setText(c, "NOTE", "é漢😀".repeat(40), E);
    const out = serializeDoc(doc);
    for (const l of out.split(E)) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(V.text(card(out).c, "NOTE")).toBe("é漢😀".repeat(40));
  });
});

describe("contacts", () => {
  it("changes only the edited line", () => {
    const { doc, c } = card(CARD);
    V.setLineText(c, first(c, "TEL")!, "+1 555 0199", E);
    expect(diff(CARD, serializeDoc(doc))).toEqual({ gone: ["TEL;TYPE=CELL,VOICE:+1 555 0100"], added: ["TEL;TYPE=CELL,VOICE:+1 555 0199"] });
  });
  it("round-trips punctuation and new lines", () => {
    for (const src of [CARD, CARD21]) {
      const { doc, c } = card(src);
      V.setText(c, "NOTE", "a,b;c\\d\ne: é =41", E);
      expect(V.text(card(serializeDoc(doc)).c, "NOTE")).toBe("a,b;c\\d\ne: é =41");
    }
  });
  it("renames with the display name following, unless it was chosen by hand", () => {
    const { c } = card(CARD);
    V.setName(c, 1, "Janet", E);
    expect(V.text(c, "FN")).toBe("Janet Doe");
    V.setText(c, "FN", "JD", E);
    V.setName(c, 0, "Smith", E);
    expect(V.text(c, "FN")).toBe("JD");
  });
  it("reads and writes vCard 2.1 quoted-printable", () => {
    const { doc, c } = card(CARD21);
    expect(V.text(c, "FN")).toBe("Zoé Dupé");
    V.setName(c, 0, "Durançon", E);
    const again = card(serializeDoc(doc)).c;
    expect(V.parts(first(again, "N"), 5).slice(0, 2)).toEqual(["Durançon", "Zoé"]);
    expect(V.text(again, "FN")).toBe("Zoé Durançon");
    expect(V.photo(again)).toBe("data:image/jpeg;base64,/9j/4AAQSkZJRg==");
    expect(V.text(again, "NOTE")).toBe("end");
  });
  it("keeps other type words when the kind changes", () => {
    const { c } = card(CARD);
    V.setKind(c, first(c, "TEL")!, "WORK", E);
    expect(V.types(first(c, "TEL")!).sort()).toEqual(["VOICE", "WORK"]);
    const old = card(CARD21).c;
    V.setKind(old, first(old, "TEL")!, "CELL", E);
    expect(first(old, "TEL")!.raw).toBe("TEL;CELL;PREF:0102030405\r\n");
  });
  it("removes Apple's label with its line", () => {
    const { doc, c } = card(CARD);
    expect(V.label(c, first(c, "EMAIL")!)).toBe("School");
    V.removeLine(c, first(c, "EMAIL")!);
    expect(serializeDoc(doc)).not.toContain("item1");
  });
  it("sets birthdays and photos in each version", () => {
    for (const v of ["2.1", "3.0", "4.0"]) {
      const { doc, c } = card(CARD.replace("VERSION:3.0", `VERSION:${v}`));
      V.setBirthday(c, "1990-02-03", E);
      V.setPhoto(c, "/9j/" + "A".repeat(300), E);
      V.addContactLine(c, "EMAIL", E);
      const again = card(serializeDoc(doc)).c;
      expect(V.birthday(again)).toBe("1990-02-03");
      expect(V.photo(again)).toContain("A".repeat(300));
      expect(lines(again, "EMAIL")).toHaveLength(2);
    }
    expect(V.birthday(card(CARD.replace("NOTE:", "BDAY:--0203\r\nNOTE:")).c)).toBeNull();
  });
});

describe("events", () => {
  it("moves a series with its end, skipped dates, changed dates and weekday", () => {
    const { doc, c } = cal();
    I.setStart(doc, c, { date: "2026-10-06", time: "10:30", zone: "Europe/Paris" }, E);
    const out = serializeDoc(doc);
    expect(out).toContain("DTEND;TZID=Europe/Paris:20261006T113000");
    expect(out).toContain("EXDATE;TZID=Europe/Paris:20261013T103000,20261020T103000");
    expect(out).toContain("RECURRENCE-ID;TZID=Europe/Paris:20261027T103000");
    expect(out).toContain("DTSTART;TZID=Europe/Paris:20261026T140000");
    expect(out).toContain("BYDAY=TU");
    expect(out).toContain("X-THING:keep");
  });
  it("reads the rule, and writes it back with UNTIL in UTC", () => {
    const { doc, c } = cal();
    const r = I.repeat(c) as I.Repeat;
    expect(r).toEqual({ freq: "WEEKLY", interval: 1, days: ["MO"], count: null, until: "2026-11-30" });
    I.setRepeat(doc, c, { ...r, interval: 2, until: "2026-07-06" }, E);
    expect(first(c, "RRULE")!.value).toBe("FREQ=WEEKLY;INTERVAL=2;UNTIL=20260706T070000Z;BYDAY=MO");
    const odd = cal(CAL.replace("BYDAY=MO", "BYDAY=MO;BYSETPOS=1")).c;
    expect(I.repeat(odd)).toBe("custom");
  });
  it("shows the last day of a whole-day event and stores the day after", () => {
    const { doc, c } = cal(CAL.replace("DTSTART;TZID=Europe/Paris:20261005T090000", "DTSTART;VALUE=DATE:20261005").replace("DTEND;TZID=Europe/Paris:20261005T100000", "DTEND;VALUE=DATE:20261008").replace(/EXDATE.*\r\n/, ""));
    expect(I.end(c)!.date).toBe("2026-10-07");
    I.setStart(doc, c, { date: "2026-10-10", time: "", zone: "" }, E);
    expect(first(c, "DTEND")!.value).toBe("20261013");
    I.setEnd(c, { date: "2026-10-10", time: "", zone: "" }, E);
    expect(first(c, "DTEND")!.value).toBe("20261011");
  });
  it("turns all day on and off", () => {
    const { doc, c } = cal(CAL.replace(/EXDATE.*\r\n/, "").replace(/RRULE.*\r\n/, ""));
    I.setAllDay(doc, c, true, "Europe/Paris", E);
    expect([first(c, "DTSTART")!.raw, first(c, "DTEND")!.raw]).toEqual(["DTSTART;VALUE=DATE:20261005\r\n", "DTEND;VALUE=DATE:20261006\r\n"]);
    I.setAllDay(doc, c, false, "Asia/Tokyo", E);
    expect([first(c, "DTSTART")!.raw, first(c, "DTEND")!.raw]).toEqual(["DTSTART;TZID=Asia/Tokyo:20261005T090000\r\n", "DTEND;TZID=Asia/Tokyo:20261005T100000\r\n"]);
  });
  it("locks what would orphan skipped dates", () => {
    const { doc, c } = cal();
    expect([I.zoneLocked(doc, c), I.startLocked(doc, c)]).toEqual([true, false]);
    const mixed = cal(CAL.replace("EXDATE;TZID=Europe/Paris:20261012T090000,20261019T090000", "EXDATE:20261012T070000Z"));
    expect(I.startLocked(mixed.doc, mixed.c)).toBe(true);
  });
  it("keeps a DURATION when the start moves and drops it when the end is set", () => {
    const { doc, c } = cal(CAL.replace("DTEND;TZID=Europe/Paris:20261005T100000", "DURATION:PT90M"));
    I.setStart(doc, c, { date: "2026-10-05", time: "11:00", zone: "Europe/Paris" }, E);
    expect(I.end(c)!.time).toBe("12:30");
    expect(first(c, "DURATION")!.value).toBe("PT90M");
    I.setEnd(c, { date: "2026-10-05", time: "12:00", zone: "Europe/Paris" }, E);
    expect(first(c, "DURATION")).toBeUndefined();
    expect(I.endsTooEarly(c)).toBe(false);
  });
  it("defines time zones that agree with the browser's own", () => {
    const paris = serializeDoc({ items: [I.makeZone("Europe/Paris", 2026, E)], eol: E });
    expect(paris).toContain("RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU");
    expect(paris).toContain("RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU");
    expect(paris).toContain("DTSTART:20250330T020000\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0200");
    expect(serializeDoc({ items: [I.makeZone("America/New_York", 2026, E)], eol: E })).toContain("BYMONTH=3;BYDAY=2SU");
    const tokyo = serializeDoc({ items: [I.makeZone("Asia/Tokyo", 2026, E)], eol: E });
    expect(tokyo).toContain("TZOFFSETTO:+0900");
    expect(tokyo).not.toContain("RRULE");
    // Morocco's changes follow Ramadan: no yearly rule holds.
    expect(serializeDoc({ items: [I.makeZone("Africa/Casablanca", 2026, E)], eol: E })).not.toContain("RRULE");
  });
  it("sets reminders", () => {
    const { doc, c } = cal();
    const a = comps(c, "VALARM")[0]!;
    expect(I.reminderMinutes(a)).toBe(15);
    I.setReminder(a, 1440, E);
    I.addReminder(c, 60, E);
    const again = I.allOf(parseDoc(serializeDoc(doc)), "VEVENT")[0]!;
    expect(comps(again, "VALARM").map(I.reminderMinutes)).toEqual([1440, 60]);
  });
  it("deletes a series with its changed dates", () => {
    const { doc, c } = cal();
    I.deleteEvent(doc, c);
    expect(serializeDoc(doc)).toBe(crlf("BEGIN:VCALENDAR\nVERSION:2.0\nX-WR-CALNAME:Test\nEND:VCALENDAR"));
  });
  it("makes a calendar from an empty file", () => {
    const doc = parseDoc("");
    const c = I.newEvent(doc, "2026-12-24");
    I.setText(c, "SUMMARY", "Dinner, late", E);
    const out = serializeDoc(doc);
    expect(out).toMatch(/^BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID/);
    expect(out).toContain("SUMMARY:Dinner\\, late");
    expect(serializeDoc(parseDoc(out))).toBe(out);
  });
});

describe("handing over", () => {
  it("fills in Google Calendar and Outlook", () => {
    const { doc, c } = cal();
    const e = H.eventParts(doc, c)!;
    const g = new URL(H.googleUrl(e)).searchParams;
    expect([g.get("text"), g.get("dates"), g.get("ctz"), g.get("recur")]).toEqual(["Class, weekly", "20261005T070000Z/20261005T080000Z", "Europe/Paris", "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261130T080000Z"]);
    expect(e.skips).toBe(true);
    expect(H.outlookUrl(e)).toContain("subject=Class%2C%20weekly&startdt=2026-10-05T07%3A00%3A00Z");
  });
  it("gives a whole-day event the day after as its end", () => {
    const { doc, c } = cal(crlf("BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20261224\nDTEND;VALUE=DATE:20261227\nEND:VEVENT\nEND:VCALENDAR"));
    const e = H.eventParts(doc, c)!;
    expect(new URL(H.googleUrl(e)).searchParams.get("dates")).toBe("20261224/20261227");
    expect(new URL(H.outlookUrl(e)).searchParams.get("enddt")).toBe("2026-12-27");
  });
  it("does not guess an unknown time zone", () => {
    const { doc, c } = cal(CAL.replace(/Europe\/Paris/g, "My Zone"));
    expect(H.eventParts(doc, c)).toBeNull();
  });
  it("saves one event with its changed dates, and one contact", () => {
    const { doc, c } = cal(CAL.replace("END:VCALENDAR", "BEGIN:VEVENT\r\nUID:z\r\nEND:VEVENT\r\nEND:VCALENDAR"));
    const f = H.eventFile(doc, c);
    expect(I.allOf(parseDoc(f), "VEVENT")).toHaveLength(2);
    expect(f.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(H.contactFile(card(CARD).c, E)).toBe(CARD);
    expect(H.contactParts(card(CARD).c)).toMatchObject({ name: "Jane Doe", phones: ["+1 555 0100"], emails: ["jane@example.com"] });
  });
});
