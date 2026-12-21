import type { StoredPosition } from "./recent-files";

// Reading positions by file fingerprint, for files the recent list does not hold: one opened
// from another app without lasting access (Gmail, Downloads), or pushed out of the list.
// Only the fingerprint and the position are kept, on this device.

const KEY = "omnitext-positions";
export const LOOSE_CAP = 200;

type Store = Pick<Storage, "getItem" | "setItem">;
const local = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

function read(store: Store): StoredPosition[] {
  try {
    const list: unknown = JSON.parse(store.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((p): p is StoredPosition => !!p && typeof p === "object" && typeof p.fp === "string" && typeof p.editor === "string") : [];
  } catch {
    return [];
  }
}

/** The last position saved for this content, whatever path it was opened from. */
export function loosePosition(fp: string, store = local()): StoredPosition | undefined {
  return store ? read(store).find((p) => p.fp === fp) : undefined;
}

/** Keep `pos` for its content, newest first, at most `cap` files. */
export function saveLoosePosition(pos: StoredPosition, store = local(), cap = LOOSE_CAP): void {
  if (!store) return;
  const list = [pos, ...read(store).filter((p) => p.fp !== pos.fp)].slice(0, cap);
  try {
    store.setItem(KEY, JSON.stringify(list));
  } catch {
    // storage full or refused: the recent list still has its own copy
  }
}

/** Of two stored positions for the same content, the one saved last. */
export function newerPosition(a: StoredPosition | undefined, b: StoredPosition | undefined): StoredPosition | undefined {
  if (!a) return b;
  if (!b) return a;
  return b.savedAt > a.savedAt ? b : a;
}
