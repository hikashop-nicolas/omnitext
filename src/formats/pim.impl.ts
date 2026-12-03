import { textImpl } from "./_util";

// .ics and .vcf are text: the model says which of the two it is, so an empty new file opens right.
const impl = (kind: "ics" | "vcf") => ({ ...textImpl(), parse: (text: string) => ({ ok: true, model: { kind, text }, diagnostics: [] }), serialize: (m: unknown) => (m as { text: string }).text });
export const icsImpl = impl("ics");
export const vcfImpl = impl("vcf");
