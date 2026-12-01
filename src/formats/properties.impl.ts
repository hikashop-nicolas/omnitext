import { StreamLanguage } from "@codemirror/language";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { textImpl } from "./_util";

// Shared behavior for key=value config files (.properties and .env). Text-model,
// byte-exact, with the .properties legacy-modes highlighting.
export const propertiesImpl = textImpl(() => StreamLanguage.define(properties));
