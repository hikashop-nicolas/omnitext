// What tools may add to the app chrome: toolbar buttons (#tools) and the side panel (#panel).
import type { UIContributions } from "../core/types";

export interface ToolUi {
  ui: UIContributions;
  /** Hide the buttons that asked to be hidden on a read-only document, or show them again. */
  setReadOnly(readOnly: boolean): void;
  isPanelOpen(): boolean;
}

export function createToolUi(isReadOnly: () => boolean): ToolUi {
  const $ = (id: string): HTMLElement => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`missing #${id}`);
    return el;
  };
  const readOnlyHidden = new Set<HTMLElement>();
  let panelCleanup: (() => void) | null = null;
  let wired = false;
  const wire = (): void => {
    if (wired) return;
    wired = true;
    $("panel-close").addEventListener("click", () => ui.closePanels());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("panel").hidden) ui.closePanels();
    });
  };
  const ui: UIContributions = {
    addToolbarButton(btn) {
      const b = document.createElement("button");
      b.className = btn.icon ? "btn icon" : "btn";
      b.id = `toolbtn-${btn.id}`;
      if (btn.icon) {
        b.innerHTML = btn.icon;
        b.title = btn.title;
        b.setAttribute("aria-label", btn.title);
      } else {
        b.textContent = btn.title;
      }
      b.addEventListener("click", btn.onClick);
      if (btn.hideWhenReadOnly) {
        readOnlyHidden.add(b);
        b.hidden = isReadOnly(); // a tool can be registered while a document is open
      }
      $("tools").appendChild(b);
      return {
        dispose: () => {
          readOnlyHidden.delete(b);
          b.remove();
        },
      };
    },
    openPanel(panel) {
      wire();
      ui.closePanels();
      $("panel-title").textContent = panel.title;
      const body = $("panel-body");
      body.textContent = "";
      const cleanup = panel.render(body);
      if (typeof cleanup === "function") panelCleanup = cleanup;
      $("panel").hidden = false;
      return { close: () => ui.closePanels() };
    },
    closePanels() {
      if (panelCleanup) {
        try {
          panelCleanup();
        } catch {
          /* ignore */
        }
        panelCleanup = null;
      }
      const body = document.getElementById("panel-body");
      if (body) body.textContent = "";
      const panel = document.getElementById("panel");
      if (panel) panel.hidden = true;
    },
  };
  return {
    ui,
    setReadOnly(readOnly) {
      for (const b of readOnlyHidden) b.hidden = readOnly;
    },
    isPanelOpen: () => !(document.getElementById("panel")?.hidden ?? true),
  };
}
