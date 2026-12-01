import { StreamLanguage } from "@codemirror/language";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { textImpl } from "./_util";

export const latexImpl = textImpl(() => StreamLanguage.define(stex));
