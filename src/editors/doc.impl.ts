import { createDocEditorAsync } from "richdoc";
import { richdocEditorModule } from "./richdoc-adapter";

// richdoc's legacy Word 97-2003 (.doc) editor. It reads the binary to HTML and, on save,
// regenerates a .doc from the edited HTML (text, basic character and paragraph formatting).
export const docEditor = richdocEditorModule({ create: createDocEditorAsync, what: "doc", pictures: ["png", "jpeg"] });
