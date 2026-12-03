import type { FormatDescriptor } from "../core/types";

// iCalendar (.ics): calendar events, edited by the contacts and calendar editor; the raw text stays
// available in the text editor.
export const icsFormat: FormatDescriptor = {
  manifest: {
    kind: "format",
    id: "ics",
    extensions: [".ics", ".ical", ".ifb"],
    mimeTypes: ["text/calendar"],
    nativeEditor: "pimviewer",
    defaultEditor: "pimviewer",
    blankInDefaultEditor: true,
  },
  detect: ({ sample }) => (/BEGIN:VCALENDAR/i.test(sample) ? 0.9 : 0),
  load: () => import("./pim.impl").then((m) => m.icsImpl),
};
