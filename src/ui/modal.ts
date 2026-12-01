/** Keep Tab inside a modal card: from the last control back to the first, and the reverse. */
export function trapModalTab(card: HTMLElement, e: KeyboardEvent): void {
  if (e.key !== "Tab") return;
  const f = [...card.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null);
  if (!f.length) return;
  const first = f[0]!;
  const last = f[f.length - 1]!;
  const a = document.activeElement;
  if (e.shiftKey && (a === first || !card.contains(a))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
}
