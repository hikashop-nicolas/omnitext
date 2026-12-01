import { createOdtEditorAsync } from "richdoc";
import { OFFICE_PICTURES } from "../formats/picture-convert";
import { richdocEditorModule } from "./richdoc-adapter";

// richdoc's odt editor as an Omnitext editor module.
export const odtEditor = richdocEditorModule({ create: createOdtEditorAsync, what: "odt", pictures: OFFICE_PICTURES });
