import { StreamLanguage } from "@codemirror/language";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { textImpl } from "./_util";

export const shellImpl = textImpl(() => StreamLanguage.define(shell));
