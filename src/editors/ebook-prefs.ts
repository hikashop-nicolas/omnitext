// Per-device reader memory: where each book was left, and the chosen text size. A book is
// known by its identifier when it has one, else by file name and size.

const POS_KEY = "omnitext:ebook-positions";
const SIZE_KEY = "omnitext:ebook-text-size";
const MAX_BOOKS = 100;
export const TEXT_SIZES = [80, 90, 100, 110, 125, 150, 175, 200];

export function bookKey(identifier: unknown, filename: string, size: number): string {
  return typeof identifier === "string" && identifier.trim() ? `id:${identifier.trim()}` : `file:${filename}:${size}`;
}

function readPositions(): [string, string][] {
  try {
    const v = JSON.parse(localStorage.getItem(POS_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((e) => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "string") : [];
  } catch {
    return [];
  }
}

export function loadPosition(key: string): string | undefined {
  return readPositions().find(([k]) => k === key)?.[1];
}

/** Most recent first; the oldest books drop off past MAX_BOOKS. */
export function savePosition(key: string, cfi: string): void {
  const list = readPositions().filter(([k]) => k !== key);
  list.unshift([key, cfi]);
  try {
    localStorage.setItem(POS_KEY, JSON.stringify(list.slice(0, MAX_BOOKS)));
  } catch {
    /* storage full or blocked: the position is simply not kept */
  }
}

export function loadTextSize(): number {
  try {
    const n = Number(localStorage.getItem(SIZE_KEY));
    return TEXT_SIZES.includes(n) ? n : 100;
  } catch {
    return 100;
  }
}

export function saveTextSize(pct: number): void {
  try {
    localStorage.setItem(SIZE_KEY, String(pct));
  } catch {
    /* not kept */
  }
}

/** The next size up (step 1) or down (step -1), clamped to the list. */
export function stepTextSize(pct: number, step: 1 | -1): number {
  const i = TEXT_SIZES.indexOf(pct);
  const at = i < 0 ? TEXT_SIZES.indexOf(100) : i;
  return TEXT_SIZES[Math.max(0, Math.min(TEXT_SIZES.length - 1, at + step))];
}
