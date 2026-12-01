import { createDocxEditorAsync } from "richdoc";
import { OFFICE_PICTURES } from "../formats/picture-convert";
import { richdocEditorModule } from "./richdoc-adapter";

// richdoc's docx editor as an Omnitext editor module.
export const docxEditor = richdocEditorModule({ create: createDocxEditorAsync, what: "docx", pictures: OFFICE_PICTURES });
