// The encoding pill: shows the decode in use, and a click re-decodes the original bytes.
import { ENCODINGS, type LineEnding } from "../core/encoding";
import type { TextEncoding } from "../core/types";
import { t } from "../i18n";

/** Short status-bar label for a line ending; "none" (no line breaks) shows nothing. */
export function lineEndingLabel(eol: LineEnding | undefined): string {
  switch (eol) {
    case "lf": return "LF";
    case "crlf": return "CRLF";
    case "cr": return "CR";
    case "mixed": return t("app.lineEndingMixed");
    default: return "";
  }
}

/** The pill's text: the decode, then the file's BOM and line ending when it has them. */
export function encodingPillLabel(encoding: TextEncoding, eol: LineEnding | undefined): string {
  const parts = [encoding.label];
  if (encoding.bom) parts.push("BOM");
  const e = lineEndingLabel(eol);
  if (e) parts.push(e);
  return parts.join(" · ");
}

/** A click lists the encodings, the current one marked; picking one calls reopen with it. */
export function initEncodingPill(btn: HTMLElement, current: () => string | null, reopen: (enc: string) => void): void {
  let pop: HTMLElement | null = null;
  const close = () => {
    pop?.remove();
    pop = null;
  };
  btn.addEventListener("click", () => {
    if (pop) {
      close();
      return;
    }
    const label = current();
    if (label === null) return;
    const el = document.createElement("div");
    el.className = "view-pop";
    for (const enc of ENCODINGS) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = enc;
      if (enc === label) b.setAttribute("aria-current", "true");
      b.addEventListener("click", () => {
        close();
        reopen(enc);
      });
      el.appendChild(b);
    }
    const r = btn.getBoundingClientRect();
    el.style.position = "fixed";
    el.style.left = `${r.left}px`;
    el.style.bottom = `${window.innerHeight - r.top + 4}px`;
    document.body.appendChild(el);
    pop = el;
    setTimeout(() => document.addEventListener("click", function once(e) {
      if (!el.contains(e.target as Node)) close();
      document.removeEventListener("click", once);
    }), 0);
  });
}
