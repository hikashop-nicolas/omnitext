import { sql } from "@codemirror/lang-sql";
import { textImpl } from "./_util";

export const sqlImpl = textImpl(() => sql());
