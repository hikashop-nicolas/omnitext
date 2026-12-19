// Large text files in views that need many times their size in memory: when to ask before
// opening, and what to remember so a crash during such an open can be offered a way out.

/** Memory a view needs per byte of file, measured on desktop Chrome (60 MiB CSV: about 530 MB in Sheet). */
const MEMORY_PER_BYTE: Record<string, number> = { sheet: 9 };

/** The memory an open may take before it is worth a question, from the device's memory. */
export function memoryBudget(deviceMemoryGb: number | undefined, native: boolean): number {
  const gb = deviceMemoryGb && deviceMemoryGb > 0 ? deviceMemoryGb : 4;
  const budget = (gb * 1024 ** 3) / 8;
  // An Android web view gets a smaller share of the phone than a desktop tab of the computer.
  return Math.min(budget, (native ? 512 : 1024) * 1024 ** 2);
}

/** Estimated memory for this view of a text file of `bytes`, or null when the view is light. */
export function viewCost(editorId: string, bytes: number): number | null {
  const factor = MEMORY_PER_BYTE[editorId];
  return factor ? factor * bytes : null;
}

/** Above the budget: ask before opening. Above half of it: remember the open in case it crashes. */
export function openRisk(editorId: string, bytes: number, budget: number): "ask" | "watch" | null {
  const cost = viewCost(editorId, bytes);
  if (cost === null) return null;
  return cost > budget ? "ask" : cost > budget / 2 ? "watch" : null;
}

export interface OpeningMarker {
  name: string;
  size: number;
  editorId: string;
}

const MARKER = "omnitext:heavyOpen";
const OVERRIDE = "omnitext:heavyOverride";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function read<T>(store: Store, key: string): T | null {
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** Written before a risky open and cleared once it settled: still there at start, the app died during it. */
export const marker = {
  set: (store: Store, m: OpeningMarker): void => store.setItem(MARKER, JSON.stringify(m)),
  clear: (store: Store): void => store.removeItem(MARKER),
  /** Clears it only if it is still this open's: a later risky open keeps its own. */
  release(store: Store, m: OpeningMarker): void {
    if (store.getItem(MARKER) === JSON.stringify(m)) store.removeItem(MARKER);
  },
  /** The open that did not finish, removed as it is read so a second crash is not blamed on it. */
  take(store: Store): OpeningMarker | null {
    const m = read<OpeningMarker>(store, MARKER);
    store.removeItem(MARKER);
    return m && typeof m.name === "string" && typeof m.editorId === "string" ? m : null;
  },
};

/** The view chosen after a crash, used once by the next open of that file. */
export const override = {
  set: (store: Store, name: string, editorId: string): void => store.setItem(OVERRIDE, JSON.stringify({ name, editorId })),
  take(store: Store, name: string): string | null {
    const o = read<{ name: string; editorId: string }>(store, OVERRIDE);
    if (!o || o.name !== name) return null;
    store.removeItem(OVERRIDE);
    return o.editorId;
  },
};
