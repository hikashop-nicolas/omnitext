import { markdown } from "@codemirror/lang-markdown";
import { textImpl } from "./_util";

// A .pmd is text: the model is the text itself, so the text editor round-trips it byte for byte.
export const pmdImpl = textImpl(() => markdown());
