// The rich Markdown editor's own menus and toolbar, in the app's language and usable by keyboard
// and screen reader.
import { Crepe } from "@milkdown/crepe";
import { t } from "../i18n";
import { svgIcon } from "./text-zoom";
import { hideToFit, type BarItem } from "./ui/overflow";
import { popupMenu, type MenuHandle } from "./ui/menu";

const k = (key: string, vars?: Record<string, string | number>): string => t(`viewers.richMarkdown.${key}`, vars);

const headings = (): { label: string; level: number | null }[] => [
  { label: k("paragraph"), level: null },
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ label: k("heading", { n }), level: n })),
];

/** The texts of the editor's menus, picture block, link box and code blocks. */
export function crepeTexts() {
  const item = (key: string) => ({ label: k(key) });
  const [, h1, h2, h3, h4, h5, h6] = headings().map((h) => ({ label: h.label }));
  return {
    [Crepe.Feature.BlockEdit]: {
      textGroup: { label: k("groupText"), text: item("text"), h1, h2, h3, h4, h5, h6, quote: item("quote"), divider: item("divider") },
      listGroup: { label: k("groupList"), bulletList: item("bulletList"), orderedList: item("orderedList"), taskList: item("taskList") },
      advancedGroup: { label: k("groupAdvanced"), image: item("image"), codeBlock: item("codeBlock"), table: item("table"), math: item("math") },
    },
    [Crepe.Feature.Toolbar]: {
      boldLabel: k("bold"),
      italicLabel: k("italic"),
      strikethroughLabel: k("strikethrough"),
      codeLabel: k("inlineCode"),
      latexLabel: k("inlineMath"),
      linkLabel: k("link"),
    },
    [Crepe.Feature.LinkTooltip]: { inputPlaceholder: k("pasteLink") },
    [Crepe.Feature.TopBar]: { headingOptions: headings() },
    [Crepe.Feature.ImageBlock]: {
      inlineUploadButton: k("upload"),
      inlineUploadPlaceholderText: k("orPasteLink"),
      inlineConfirmButton: k("confirm"),
      blockUploadButton: k("uploadFile"),
      blockUploadPlaceholderText: k("orPasteLink"),
      blockConfirmButton: k("confirm"),
      blockCaptionPlaceholderText: k("caption"),
    },
    [Crepe.Feature.CodeMirror]: { searchPlaceholder: k("searchLanguage"), copyText: k("copy"), noResultText: k("noResult") },
  };
}

// The top bar's buttons, in the order the editor draws them; it gives them no names of its own.
const TOP_BAR_KEYS = [
  "bold", "italic", "strikethrough", "inlineCode", "bulletList", "orderedList", "taskList",
  "link", "image", "table", "codeBlock", "math", "quote", "divider",
];
const MORE_ICON = '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>';

function labelTopBar(inner: Element): void {
  const heading = inner.querySelector<HTMLElement>(".top-bar-heading-button");
  if (heading) {
    heading.setAttribute("aria-haspopup", "listbox");
    heading.setAttribute("aria-expanded", String(!!inner.querySelector(".top-bar-heading-dropdown")));
    const name = `${k("textStyle")}: ${heading.textContent?.trim() ?? ""}`;
    if (heading.getAttribute("aria-label") !== name) heading.setAttribute("aria-label", name);
  }
  inner.querySelectorAll<HTMLElement>(".top-bar-item").forEach((b, i) => {
    const key = TOP_BAR_KEYS[i];
    if (!key) return;
    const name = k(key);
    if (b.title !== name) {
      b.title = name;
      b.setAttribute("aria-label", name);
    }
    const pressed = String(b.classList.contains("active"));
    if (b.getAttribute("aria-pressed") !== pressed) b.setAttribute("aria-pressed", pressed);
  });
}

/** The editor only listens for a pointer press on its top bar buttons. */
const press = (b: Element): boolean => b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));

/**
 * Keeps the top bar to one row, as the other editors do: the buttons that do not fit are hidden
 * from the end and listed in a "more" menu. Also names the buttons and keeps their pressed state,
 * lets Enter and Space work them, and places the heading list under its button.
 */
export function enhanceTopBar(root: HTMLElement, menuHost: HTMLElement): () => void {
  const more = document.createElement("button");
  more.type = "button";
  more.className = "top-bar-item ot-md-more";
  more.title = k("more");
  more.setAttribute("aria-label", k("more"));
  more.setAttribute("aria-haspopup", "menu");
  more.innerHTML = svgIcon(MORE_ICON);
  let menu: MenuHandle | null = null;
  const inner = (): HTMLElement | null => root.querySelector(".milkdown-top-bar .top-bar-inner");
  more.addEventListener("pointerdown", (e) => e.preventDefault()); // keeps the text selection
  more.addEventListener("click", () => {
    if (menu) return menu.close();
    const row = inner();
    if (!row) return;
    const hidden = [...row.querySelectorAll<HTMLElement>(".top-bar-item")].filter((b) => b.style.display === "none");
    menu = popupMenu(
      menuHost,
      more,
      hidden.map((b) => ({ label: b.getAttribute("aria-label") ?? "", on: b.classList.contains("active"), run: () => void press(b) })),
      { className: "ot-md-menu", escape: true, onClose: () => {
        menu = null;
        more.setAttribute("aria-expanded", "false");
      } },
    );
    more.setAttribute("aria-expanded", "true");
  });

  const layout = (): void => {
    const row = inner();
    if (!row) {
      more.remove();
      return;
    }
    if (more.parentElement !== row.parentElement) row.after(more);
    const items: BarItem[] = [...row.children]
      .filter((c): c is HTMLElement => c instanceof HTMLElement && !c.classList.contains("top-bar-heading-selector"))
      .map((c) => ({ el: c, sep: c.classList.contains("top-bar-divider") }));
    hideToFit(row, items, more);
    labelTopBar(row);
  };
  const observer = new MutationObserver(layout);
  observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  const resize = new ResizeObserver(layout);
  resize.observe(root);
  const onClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest?.(".milkdown-top-bar .top-bar-inner button");
    // a keyboard press arrives as a click with no pointer behind it
    if (b && e.detail === 0) press(b);
  };
  const onPointer = (e: PointerEvent): void => {
    const b = (e.target as Element).closest?.(".top-bar-heading-button");
    if (!b) return;
    const r = b.getBoundingClientRect();
    root.style.setProperty("--ot-heading-menu-top", `${r.bottom}px`);
    root.style.setProperty("--ot-heading-menu-left", `${r.left}px`);
  };
  root.addEventListener("click", onClick);
  root.addEventListener("pointerdown", onPointer, true);
  return () => {
    observer.disconnect();
    resize.disconnect();
    menu?.close();
    more.remove();
    root.removeEventListener("click", onClick);
    root.removeEventListener("pointerdown", onPointer, true);
  };
}

export const TOP_BAR_CSS = `
  /* one row: what does not fit goes into the "more" menu */
  .ot-milkdown .milkdown .milkdown-top-bar { flex-wrap: nowrap; }
  .ot-milkdown .milkdown .milkdown-top-bar .top-bar-inner { flex-wrap: nowrap; overflow: hidden; flex: 1 1 auto; min-width: 0; width: auto; }
  .ot-milkdown .milkdown .milkdown-top-bar .ot-md-more { flex: none; border: 0; background: none; color: inherit; }
  .ot-milkdown .milkdown .milkdown-top-bar .ot-md-more svg { fill: none; stroke: var(--crepe-color-outline); }
  /* the row clips what overflows it, so the heading list is placed on the screen instead */
  .ot-milkdown .milkdown .milkdown-top-bar .top-bar-heading-dropdown {
    position: fixed; top: var(--ot-heading-menu-top, auto); left: var(--ot-heading-menu-left, auto);
  }
  @media (max-width: 600px) {
    .ot-milkdown .milkdown .milkdown-top-bar { padding: 0 4px; }
    .ot-milkdown .milkdown .milkdown-top-bar .top-bar-item { margin: 4px 2px; width: 40px; height: 40px; padding: 8px; }
    .ot-milkdown .milkdown .milkdown-top-bar .top-bar-divider { margin: 10px 4px; }
  }
  .ot-milkdown .milkdown .milkdown-top-bar button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .ot-md-menu { position: absolute; z-index: 30; display: flex; flex-direction: column; min-width: 200px; padding: 4px; border-radius: 10px;
    background: var(--surface); color: var(--text); border: 1px solid var(--border); box-shadow: 0 6px 20px rgba(0,0,0,.4); }
  .ot-md-menu button { display: flex; align-items: center; text-align: start; padding: 10px 12px; border: 0; border-radius: 7px;
    background: none; color: inherit; font: 14px system-ui, sans-serif; cursor: pointer; }
  .ot-md-menu button:hover, .ot-md-menu button:focus-visible { background: var(--canvas); }
  .ot-md-menu button.on { color: var(--accent); font-weight: 600; }
`;
