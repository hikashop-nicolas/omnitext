// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocList, type ParkedDoc } from "../app/doc-list";
import { initDocSwitcher } from "./doc-switcher";

const doc = (id: string, dirty = false): ParkedDoc => ({
  id,
  filename: `${id}.md`,
  formatId: null,
  editorId: null,
  encoding: { label: "utf-8", bom: false },
  uri: null,
  fileHandle: null,
  mime: null,
  gzipName: null,
  srcBytes: null,
  links: {},
  binary: false,
  text: "",
  dirty,
  nav: [],
  ready: Promise.resolve(),
  parkedAt: 0,
});

describe("Previous documents dropdown", () => {
  let button: HTMLButtonElement;
  let docs: DocList;
  const pick = vi.fn();
  const close = vi.fn();
  beforeEach(() => {
    document.body.innerHTML = '<button id="btn-docs" hidden><span class="doc-count"></span></button>';
    button = document.getElementById("btn-docs") as HTMLButtonElement;
    docs = new DocList();
    pick.mockReset();
    close.mockReset();
    initDocSwitcher({ button, docs, pick, close });
  });

  it("shows the button and its count only when something is kept", () => {
    expect(button.hidden).toBe(true);
    docs.add(doc("a"));
    docs.add(doc("b"));
    expect(button.hidden).toBe(false);
    expect(button.querySelector(".doc-count")?.textContent).toBe("2");
    docs.take("a");
    docs.take("b");
    expect(button.hidden).toBe(true);
  });

  it("lists the documents, marks unsaved ones, and picks or closes them", () => {
    docs.add(doc("a", true));
    docs.add(doc("b"));
    button.click();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const rows = [...document.querySelectorAll(".doc-pop li")];
    expect(rows.map((r) => r.querySelector(".doc-name")?.textContent)).toEqual(["b.md", "a.md"]);
    expect(rows[1]!.querySelector(".doc-dot.is-modified")).not.toBeNull();
    (rows[1]!.querySelector(".doc-close") as HTMLButtonElement).click();
    expect(close).toHaveBeenCalledWith("a");
    (rows[0]!.querySelector(".doc-pick") as HTMLButtonElement).click();
    expect(pick).toHaveBeenCalledWith("b");
    expect(document.querySelector(".doc-pop")).toBeNull();
  });

  it("closes on Escape", () => {
    docs.add(doc("a"));
    button.click();
    document.querySelector(".doc-pop")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector(".doc-pop")).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("names the open document above the kept ones", () => {
    document.body.innerHTML = '<button id="btn-docs2" hidden><span class="doc-count"></span></button>';
    const b = document.getElementById("btn-docs2") as HTMLButtonElement;
    const list = new DocList();
    initDocSwitcher({ button: b, docs: list, pick, close, current: () => ({ name: "now.txt", dirty: true }) });
    list.add(doc("a"));
    b.click();
    const head = document.querySelector(".doc-current");
    expect(head?.querySelector(".doc-name")?.textContent).toBe("now.txt");
    expect(head?.querySelector(".doc-dot.is-modified")).not.toBeNull();
    expect(document.querySelectorAll("button.doc-pick")).toHaveLength(1);
  });
});
