import type { FormatModule, ParseResult } from "../core/types";
import { readWorkbook, XlsPasswordError } from "sheetedit";
import { passthroughBinary } from "./_util";

// Spreadsheet behavior (binary), shared by .xlsx and .ods. The model holds the original
// bytes; the sheet editor (sheetedit) reads, edits with formula recalculation, and
// re-exports them in place via its getBytes(). serializeBinary is a fallback (returns
// the original) since the editor owns export.
export const sheetBinaryImpl: FormatModule = passthroughBinary("spreadsheet");

// A legacy .xls is read once here, so a file sheetedit cannot read reaches the app's
// read-failure box instead of an empty editor. An encrypted one is unlocked by the editor.
export const xlsSheetImpl: FormatModule = {
  ...sheetBinaryImpl,
  parseBinary(bytes): ParseResult {
    try {
      readWorkbook(bytes, { lazySheets: true });
    } catch (e) {
      if (!(e instanceof XlsPasswordError)) throw e;
    }
    return { ok: true, model: { bytes }, diagnostics: [] };
  },
};
