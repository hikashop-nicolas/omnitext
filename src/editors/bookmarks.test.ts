// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FormatRegistry } from "../core/registries";
import type { EditorMountContext } from "../core/types";
import { bookmarksFormat } from "../formats/bookmarks";
import { htmlFormat } from "../formats/html";
import { bookmarksEditor } from "./bookmarks.impl";

const TEXT = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<TITLE>Bookmarks</TITLE>
<DL><p>
    <DT><H3>News</H3>
    <DL><p>
        <DT><A HREF="https://a.example/">Alpha</A>
    </DL><p>
    <DT><A HREF="https://b.example/" ICON="https://evil.example/x.png">Beta</A>
    <DT><A HREF="javascript:alert(1)">Script</A>
</DL><p>
`;

const mount = (o: Partial<EditorMountContext> = {}) => {
  const box = document.createElement("div");
  document.body.append(box);
  const onChange = vi.fn();
  const ed = bookmarksEditor.create({} as never);
  ed.mount(box, { text: TEXT, onChange, ...o } as unknown as EditorMountContext);
  const names = () => [...box.querySelectorAll(".ot-bm-row b")].map((b) => b.textContent);
  const row = (name: string) => [...box.querySelectorAll<HTMLElement>(".ot-bm-row")].find((r) => r.querySelector("b")?.textContent === name)!;
  const press = (name: string, init: KeyboardEventInit) =>
    row(name).querySelector(".ot-bm-main")!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  const button = (label: string) => [...box.querySelectorAll<HTMLElement>("button")].find((b) => b.getAttribute("aria-label") === label || b.textContent === label)!;
  return { box, ed, onChange, names, row, press, button };
};

beforeEach(() => vi.stubGlobal("open", vi.fn()));
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("bookmarks", () => {
  it("wins over HTML for a file a browser exported, and only then", () => {
    const r = new FormatRegistry();
    r.register(htmlFormat);
    r.register(bookmarksFormat);
    const id = (sample: string) => r.detect({ filename: "bookmarks.html", sample } as never)?.descriptor.manifest.id;
    expect(id(TEXT)).toBe("bookmarks");
    expect(id("<!DOCTYPE html><html></html>")).toBe("html");
  });

  it("shows a folder at a time, and fetches no icon", () => {
    const m = mount();
    expect(m.names()).toEqual(["News", "Beta", "Script"]);
    expect(m.row("News").querySelector("small")!.textContent).toBe("1 item");
    expect(m.box.querySelector("img")).toBeNull();
    m.row("News").querySelector<HTMLElement>(".ot-bm-main")!.click();
    expect(m.names()).toEqual(["Alpha"]);
    expect(m.ed.back!()).toBe(true);
    expect(m.names()).toEqual(["News", "Beta", "Script"]);
    expect(m.ed.back!()).toBe(false);
    expect(m.ed.getText!()).toBe(TEXT);
    expect(m.onChange).not.toHaveBeenCalled();
  });

  it("opens web addresses only", () => {
    const m = mount({ readOnly: true });
    m.row("Beta").querySelector<HTMLElement>(".ot-bm-main")!.click();
    m.row("Script").querySelector<HTMLElement>(".ot-bm-main")!.click();
    expect(window.open).toHaveBeenCalledTimes(1);
    expect(m.box.querySelector(".ot-bm-grip")).toBeNull();
  });

  it("opens the editor of a tapped bookmark, with a button for the link as typed", () => {
    const m = mount();
    m.row("Beta").querySelector<HTMLElement>(".ot-bm-main")!.click();
    expect(window.open).not.toHaveBeenCalled();
    const href = m.box.querySelectorAll<HTMLInputElement>(".ot-pcd input")[1]!;
    href.value = "https://b2.example/";
    m.button("Open").click();
    expect(vi.mocked(window.open).mock.calls[0]![0]).toBe("https://b2.example/");
    href.value = "javascript:alert(1)";
    m.button("Open").click();
    expect(window.open).toHaveBeenCalledTimes(1);
    m.button("Cancel").click();
    expect(m.onChange).not.toHaveBeenCalled();
    m.row("Script").querySelector<HTMLElement>(".ot-bm-main")!.click();
    expect(m.button("Open")).toBeUndefined();
  });

  it("searches every folder", () => {
    const m = mount();
    const input = m.box.querySelector("input")!;
    input.value = "ALPHA";
    input.dispatchEvent(new Event("input"));
    expect(m.names()).toEqual(["Alpha"]);
    expect(m.box.querySelector(".ot-bm-row small")!.textContent).toBe("a.example · News");
  });

  it("moves and deletes from the keyboard, and undoes it", () => {
    const m = mount();
    m.press("Beta", { key: "ArrowUp", altKey: true });
    expect(m.names()).toEqual(["Beta", "News", "Script"]);
    m.press("News", { key: "Delete" });
    expect(m.names()).toEqual(["Beta", "Script"]);
    expect(m.ed.getText!()).not.toContain("Alpha");
    m.press("Beta", { key: "z", ctrlKey: true });
    m.press("Beta", { key: "z", ctrlKey: true });
    expect(m.ed.getText!()).toBe(TEXT);
    m.press("Beta", { key: "Z", ctrlKey: true, shiftKey: true });
    expect(m.names()).toEqual(["Beta", "News", "Script"]);
    expect(m.onChange).toHaveBeenCalledTimes(5);
  });

  it("edits a bookmark and moves it to another folder", async () => {
    const m = mount();
    m.button("Options for Beta").click();
    m.button("Edit").click();
    const [title, href] = m.box.querySelectorAll<HTMLInputElement>(".ot-pcd input");
    title!.value = "Beta 2";
    href!.value = "https://b2.example/";
    const folder = m.box.querySelector<HTMLSelectElement>(".ot-pcd select")!;
    folder.value = folder.options[1]!.value;
    m.button("OK").click();
    await vi.waitFor(() => expect(m.names()).toEqual(["News", "Script"]));
    expect(m.ed.getText!()).toContain('Alpha</A>\n        <DT><A HREF="https://b2.example/" ICON="https://evil.example/x.png">Beta 2</A>\n    </DL><p>');
  });

  it("adds a bookmark to the open folder, completing a bare address", async () => {
    const m = mount();
    m.row("News").querySelector<HTMLElement>(".ot-bm-main")!.click();
    m.button("New bookmark").click();
    m.box.querySelectorAll<HTMLInputElement>(".ot-pcd input")[1]!.value = "www.new.example/page";
    m.button("OK").click();
    await vi.waitFor(() => expect(m.names()).toEqual(["Alpha", "new.example/page"]));
    expect(m.ed.getText!()).toContain('HREF="https://www.new.example/page"');
  });

  it("comes back to the folder it was left in", () => {
    const a = mount();
    a.row("News").querySelector<HTMLElement>(".ot-bm-main")!.click();
    const b = mount();
    b.ed.setPosition!(a.ed.getPosition!()!);
    expect(b.names()).toEqual(["Alpha"]);
  });
});
