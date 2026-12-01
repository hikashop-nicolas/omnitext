import { json } from "@codemirror/lang-json";
import { textImpl } from "./_util";

// An .ipynb is JSON text: the model is the text itself, so the raw text editor round-
// trips it byte-for-byte with JSON highlighting, while the notebook viewer renders it.
export const ipynbImpl = textImpl(() => json());
