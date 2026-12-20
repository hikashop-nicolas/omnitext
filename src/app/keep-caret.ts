// When the on-screen keyboard opens, the window shrinks but the editors scroll inside their own
// panes, so the browser leaves the caret where it was: under the keyboard. Scroll the pane back.

export interface Span {
  top: number;
  bottom: number;
}

/** How far to scroll so the caret sits inside the box, with a margin; 0 when it already does. */
export function scrollToShow(caret: Span, box: Span, margin = 12): number {
  if (caret.bottom > box.bottom - margin) return Math.min(caret.bottom - box.bottom + margin, caret.top - box.top - margin);
  if (caret.top < box.top + margin) return caret.top - box.top - margin;
  return 0;
}

/** The caret's box: CodeMirror's drawn cursor, a field, or the selection in rich text. */
export function caretRect(doc: Document): DOMRect | null {
  const a = doc.activeElement as HTMLElement | null;
  if (!a || a === doc.body) return null;
  const cm = a.closest(".cm-editor")?.querySelector(".cm-cursor");
  if (cm) return cm.getBoundingClientRect();
  if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return a.getBoundingClientRect();
  if (!a.isContentEditable) return null;
  const sel = doc.getSelection();
  if (!sel?.rangeCount || !sel.focusNode || !a.contains(sel.focusNode)) return null;
  const rects = sel.getRangeAt(0).getClientRects();
  const r = rects.length ? rects[rects.length - 1]! : null;
  if (r && r.height) return r;
  const el = sel.focusNode.nodeType === 1 ? (sel.focusNode as Element) : sel.focusNode.parentElement;
  return el?.getBoundingClientRect() ?? null;
}

/** The pane that scrolls the caret: the focused element itself (Quill) or an ancestor. */
function scroller(from: Element | null): HTMLElement | null {
  for (let e = from instanceof HTMLElement ? from : null; e; e = e.parentElement) {
    const o = getComputedStyle(e).overflowY;
    if ((o === "auto" || o === "scroll") && e.scrollHeight > e.clientHeight) return e;
  }
  return null;
}

/** Watch the window: when it gets shorter with an editor focused, bring the caret back into view. */
export function keepCaretOnKeyboard(win: Window = window): () => void {
  let last = win.innerHeight;
  let frame = 0;
  const onResize = (): void => {
    const h = win.innerHeight;
    const shrank = h < last;
    last = h;
    if (!shrank) return;
    cancelAnimationFrame(frame);
    // A frame later, so an editor that measures on resize (CodeMirror) has redrawn its cursor.
    frame = requestAnimationFrame(() => {
      const doc = win.document;
      const caret = caretRect(doc);
      if (!caret) return;
      const pane = scroller(doc.activeElement);
      const vv = win.visualViewport;
      const viewBottom = vv ? vv.offsetTop + vv.height : win.innerHeight;
      const box = pane ? pane.getBoundingClientRect() : { top: 0, bottom: viewBottom };
      const dy = scrollToShow(caret, { top: Math.max(0, box.top), bottom: Math.min(box.bottom, viewBottom) });
      if (!dy) return;
      if (pane) pane.scrollTop += dy;
      else (doc.activeElement as HTMLElement).scrollIntoView({ block: "nearest" });
    });
  };
  win.addEventListener("resize", onResize);
  return () => win.removeEventListener("resize", onResize);
}
