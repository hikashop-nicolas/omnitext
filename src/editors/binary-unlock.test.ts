// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorMountContext, HostAPI } from "../core/types";
import { buildCrypt15, randomHexKey, tinySqlite, zlib } from "../formats/whatsapp-crypt15.fixture";
import { binaryEditor } from "./binary.impl";
import { sqliteViewer } from "./sqliteviewer";

const opened: { name: string; bytes: Uint8Array; mime?: string }[] = [];
const host = {
  workspace: {
    getActiveDocument: () => null,
    exportFile: () => undefined,
    openDerived: (name: string, bytes: Uint8Array, mime?: string) => opened.push({ name, bytes, mime }),
  },
} as unknown as HostAPI;

function mount(filename: string, bytes: Uint8Array): HTMLElement {
  const box = document.createElement("div");
  document.body.append(box);
  const ctx = { text: "", bytes, binary: true, filename, model: null, format: null, view: "binary", onChange: () => undefined };
  binaryEditor.create(host).mount(box, ctx as unknown as EditorMountContext);
  return box;
}

async function unlock(box: HTMLElement, key: string): Promise<string> {
  const input = box.querySelector<HTMLInputElement>(".ot-bin-unlock input")!;
  input.value = key;
  box.querySelector<HTMLFormElement>(".ot-bin-unlock")!.requestSubmit();
  const status = box.querySelector(".ot-bin-unlock-status")!;
  await vi.waitFor(() => expect(box.querySelector(".ot-bin-unlock")!.hasAttribute("aria-busy")).toBe(false), { timeout: 4000 });
  return status.textContent ?? "";
}

const db = await tinySqlite();
const zdb = await zlib(db);
const hex = randomHexKey();
const grouped = hex.match(/.{4}/g)!.join(" ").toUpperCase().replace(/ /, "-");

beforeEach(() => {
  opened.length = 0;
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("unlocking a .crypt15 backup from its card", () => {
  it("has a labelled key field that is never autocompleted, and a hint", async () => {
    const box = mount("msgstore.db.crypt15", await buildCrypt15(hex, zdb));
    const input = box.querySelector<HTMLInputElement>(".ot-bin-unlock input")!;
    const label = box.querySelector<HTMLLabelElement>(".ot-bin-unlock label")!;
    expect(label.htmlFor).toBe(input.id);
    expect(input.getAttribute("autocomplete")).toBe("off");
    expect(input.type).toBe("text");
    expect(box.querySelector(".ot-bin-unlock-hint")!.textContent).toContain("the 64-digit key you saved when you turned on end-to-end encrypted backup in WhatsApp".replace(/^t/, "T"));
    expect(box.querySelector(".ot-bin-unlock-status")!.getAttribute("aria-live")).toBe("polite");
  });

  it("opens the database read-only as a derived document with the right key, typed with spaces and dashes", async () => {
    const box = mount("msgstore.db.crypt15", await buildCrypt15(hex, zdb));
    expect(await unlock(box, grouped)).toBe("");
    expect(opened).toHaveLength(1);
    expect(opened[0]!.name).toBe("msgstore.db (decrypted)");
    expect(opened[0]!.mime).toBe("application/vnd.sqlite3");
    expect(opened[0]!.bytes).toEqual(db);
    expect(box.querySelector<HTMLInputElement>(".ot-bin-unlock input")!.value).toBe("");
  });

  it("opens a raw SQLite payload without an MD5 trailer", async () => {
    const box = mount("msgstore.db.crypt15", await buildCrypt15(hex, db, { trailer: false }));
    await unlock(box, hex);
    expect(opened[0]!.bytes).toEqual(db);
  });

  it("says so, through the live region, when the key is wrong or malformed", async () => {
    const box = mount("msgstore.db.crypt15", await buildCrypt15(hex, zdb));
    expect(await unlock(box, randomHexKey())).toBe("Wrong key, or this backup's format isn't supported.");
    expect(box.querySelector(".ot-bin-unlock input")!.getAttribute("aria-invalid")).toBe("true");
    expect(box.querySelector<HTMLInputElement>(".ot-bin-unlock input")!.value).toBe("");
    expect(await unlock(box, "1234")).toContain("That is not a 64-digit key");
    expect(opened).toHaveLength(0);
  });

  it("explains a malformed header", async () => {
    const box = mount("msgstore.db.crypt15", new Uint8Array(256).fill(0xff));
    expect(await unlock(box, hex)).toContain("does not start like a .crypt15 backup");
  });

  it("explains password and passkey backups instead of asking for a key", async () => {
    for (const keyType of [2, 4]) {
      const box = mount("msgstore.db.crypt15", await buildCrypt15(hex, zdb, { keyType }));
      expect(box.querySelector(".ot-bin-unlock")).toBeNull();
      expect(box.querySelector(".ot-bin-card")!.textContent).toContain("Only backups protected with a 64-digit key can be opened offline.");
    }
  });

  it("keeps the old card for .crypt14", () => {
    const box = mount("msgstore.db.crypt14", new Uint8Array(256));
    expect(box.querySelector(".ot-bin-unlock")).toBeNull();
    expect(box.querySelector(".ot-bin-card")!.textContent).toContain("which WhatsApp keeps");
  });

  it("stores neither the key nor the decrypted database anywhere", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const idb = globalThis.indexedDB ? vi.spyOn(globalThis.indexedDB, "open") : null;
    const box = mount("msgstore.db.crypt15", await buildCrypt15(hex, zdb));
    await unlock(box, randomHexKey());
    await unlock(box, grouped);
    expect(opened).toHaveLength(1);
    expect(setItem).not.toHaveBeenCalled();
    if (idb) expect(idb).not.toHaveBeenCalled();
    const all = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie + location.href;
    expect(all.toLowerCase()).not.toContain(hex.slice(0, 16).toLowerCase());
    expect(box.innerHTML.toLowerCase()).not.toContain(hex.slice(0, 16).toLowerCase());
  });

  it("opens in the SQLite viewer, which is read-only: the app never autosaves a read-only document", () => {
    // main.ts scheduleAutosave returns early for state.session.readOnly, set from this manifest.
    expect(sqliteViewer.manifest.readOnly).toBe(true);
  });
});
