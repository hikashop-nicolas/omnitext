import { createDocEditorAsync } from "richdoc";
import { richdocEditorModule } from "./richdoc-adapter";

// richdoc's legacy Word 97-2003 (.doc) editor. It reads the binary to HTML and, on save,
// regenerates a .doc from the edited HTML; saveWarnings names what that rebuild leaves out.
export const docEditor = richdocEditorModule({ create: createDocEditorAsync, what: "doc", pictures: ["png", "jpeg"] });
