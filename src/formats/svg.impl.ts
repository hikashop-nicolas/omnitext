import { xml } from "@codemirror/lang-xml";
import { textImpl } from "./_util";

// SVG is XML text: identity parse/serialize, with XML highlighting for the source view.
export const svgImpl = textImpl(() => xml());
