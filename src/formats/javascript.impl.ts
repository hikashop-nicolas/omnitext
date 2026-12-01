import { javascript } from "@codemirror/lang-javascript";
import { textImpl } from "./_util";

export const jsImpl = textImpl(() => javascript({ jsx: true }));
export const tsImpl = textImpl(() => javascript({ typescript: true, jsx: true }));
