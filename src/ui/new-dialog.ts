// The New dialog: the format is chosen up front, with page options for formats that have pages.
import type { FormatDescriptor } from "../core/types";
import { BLANK_BINARY_FORMATS, IMAGE_SIZES, PAPER_FORMATS, type ImageSize, type Paper } from "../formats/blank-templates";
import { TEXT_FORMAT_TABLE } from "../formats/codemirror-formats";
import { t } from "../i18n";
import { getSettings } from "../settings";
import { formatWords } from "./format-words";
import { trapModalTab } from "./modal";

export interface NewFormatOption {
  id: string | null;
  label: string;
  ext: string;
  search: string;
}

/** Plain text first, then every format that can start blank, by label. Binary formats need a
 *  blank template, so only those listed in BLANK_BINARY_FORMATS are offered. */
export function buildNewFormatOptions(formats: readonly FormatDescriptor[]): NewFormatOption[] {
  const opts: NewFormatOption[] = [{ id: null, label: t("app.plainTextOption"), ext: ".txt", search: "plain text txt" }];
  const seen = new Set<string>();
  const add = (id: string, exts: readonly string[]): void => {
    if (seen.has(id)) return;
    seen.add(id);
    opts.push({ id, label: id, ext: exts.join(" "), search: `${id} ${exts.join(" ")} ${formatWords(id, "")}`.toLowerCase() });
  };
  const creatableBinary = BLANK_BINARY_FORMATS as readonly string[];
  for (const f of formats) {
    if (f.manifest.binary && !creatableBinary.includes(f.manifest.id)) continue;
    add(f.manifest.id, f.manifest.extensions ?? []);
  }
  for (const f of TEXT_FORMAT_TABLE) add(f.id, f.exts);
  const [plain, ...rest] = opts;
  rest.sort((a, b) => a.label.localeCompare(b.label));
  return [plain!, ...rest];
}

/** The options where every word of the query starts a word of the id, extensions or name ("image" finds png). */
export function matchNewFormats(opts: readonly NewFormatOption[], query: string): readonly NewFormatOption[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return opts;
  return opts.filter((o) => {
    const tokens = o.search.split(/[\s/.]+/).filter(Boolean);
    return words.every((w) => tokens.some((t) => t.startsWith(w.replace(/^\./, ""))));
  });
}

/** What the user asked for. A MuseScore score is made from its own form, in score. */
export interface NewChoice {
  formatId: string | null;
  paper: Paper;
  orient: "portrait" | "landscape";
  paginated: boolean;
  direction: "ltr" | "rtl" | "vertical";
  score: Uint8Array | null;
  /** A new picture's size and background. */
  image: ImageSize;
}

export interface NewDialog {
  open(): void;
  close(): void;
}

const escapeText = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Wires the dialog in the page (#newdlg). */
export function initNewDialog(deps: {
  formats: readonly FormatDescriptor[];
  confirmDiscard(): boolean;
  create(choice: NewChoice): void | Promise<void>;
}): NewDialog {
  const $ = <T extends HTMLElement>(id: string): T => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`missing #${id}`);
    return el as T;
  };
  const dlg = $("newdlg");
  const input = $<HTMLInputElement>("new-format-input");
  const list = $<HTMLUListElement>("new-format-list");
  const optsEl = $("new-format-opts");
  // A new MuseScore score: scoredit's own form (title, instruments, key, time...), made on demand.
  const scoreOptsEl = $("new-score-opts");
  // A new picture: its size and whether it starts white or transparent.
  const imageOptsEl = $("new-image-opts");
  const imageSizeSel = $<HTMLSelectElement>("new-image-size");
  const imageBgSel = $<HTMLSelectElement>("new-image-bg");
  const px = (n: number): string => new Intl.NumberFormat(document.documentElement.lang || undefined).format(n);
  imageSizeSel.replaceChildren(...IMAGE_SIZES.map(([w, h]) => {
    const o = document.createElement("option");
    o.value = `${w}x${h}`;
    o.textContent = `${px(w)} × ${px(h)}`;
    return o;
  }));
  const paperSel = $<HTMLSelectElement>("new-paper");
  const orientSel = $<HTMLSelectElement>("new-orientation");
  const paginatedChk = $<HTMLInputElement>("new-paginated");
  const directionSel = $<HTMLSelectElement>("new-direction");
  let scoreForm: import("scoredit").NewScoreForm | null = null;
  let options: NewFormatOption[] = [];
  let selectedId: string | null = null;
  let active = -1; // highlighted index in the rendered list
  let returnFocus: HTMLElement | null = null;

  function render(query: string): void {
    const matches = matchNewFormats(options, query);
    list.innerHTML = "";
    if (!matches.length) {
      const li = document.createElement("li");
      li.className = "combobox-empty";
      li.textContent = t("app.noMatches");
      list.appendChild(li);
    } else {
      matches.forEach((o, i) => {
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        li.dataset.id = o.id ?? "";
        li.dataset.idx = String(i);
        li.innerHTML = `${escapeText(o.label)}${o.ext ? `<span class="opt-ext">${escapeText(o.ext)}</span>` : ""}`;
        li.addEventListener("mousedown", (e) => {
          e.preventDefault(); // keep focus in the input
          pick(o);
        });
        list.appendChild(li);
      });
    }
    active = matches.length ? 0 : -1;
    highlight();
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }
  function highlight(): void {
    Array.from(list.children).forEach((li, i) => li.classList.toggle("active", i === active));
    if (active >= 0) (list.children[active] as HTMLElement | undefined)?.scrollIntoView?.({ block: "nearest" });
  }
  const activeOption = (): NewFormatOption | null => (active >= 0 ? matchNewFormats(options, input.value)[active] ?? null : null);
  function pick(o: NewFormatOption): void {
    selectedId = o.id;
    input.value = o.id ? `${o.label}${o.ext ? " " + o.ext.split(" ")[0] : ""}` : o.label;
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    updateOpts();
  }
  // The page-size / pagination options only for formats that have a page (docx/odt).
  function updateOpts(): void {
    const id = selectedId ?? "";
    optsEl.hidden = !(PAPER_FORMATS as readonly string[]).includes(id);
    scoreOptsEl.hidden = id !== "mscz";
    imageOptsEl.hidden = id !== "png";
    if (id === "mscz" && !scoreForm)
      void import("scoredit").then((m) => {
        if (scoreForm) return;
        scoreForm = m.createNewScoreForm({ inputClass: "new-opt-select", selectClass: "new-opt-select", labelClass: "combobox-label" });
        scoreOptsEl.append(scoreForm.el);
      });
  }

  function open(): void {
    returnFocus = document.activeElement as HTMLElement | null;
    options = buildNewFormatOptions(deps.formats);
    selectedId = null;
    input.value = "";
    input.placeholder = t("app.formatSearch");
    list.hidden = true;
    // seed the per-document options from the global defaults
    const s = getSettings();
    paperSel.value = s.pageSize;
    orientSel.value = "portrait";
    paginatedChk.checked = s.paginated;
    directionSel.value = "ltr";
    optsEl.hidden = true;
    scoreForm?.el.remove();
    scoreForm = null;
    scoreOptsEl.hidden = true;
    imageOptsEl.hidden = true;
    imageSizeSel.selectedIndex = 0;
    imageBgSel.value = "white";
    dlg.hidden = false;
    input.focus();
    render("");
  }

  function close(): void {
    // A field of the dialog keeps the phone's keyboard up unless it lets go of the focus.
    if (dlg.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    dlg.hidden = true;
    list.hidden = true;
    returnFocus?.focus();
    returnFocus = null;
  }

  async function create(): Promise<void> {
    if (!deps.confirmDiscard()) return;
    // If the user typed but did not click an option, take the highlighted match.
    const formatId = selectedId ?? activeOption()?.id ?? null;
    const paper = (paperSel.value || "a4") as Paper;
    const orient = orientSel.value === "landscape" ? "landscape" : "portrait";
    const paginated = paginatedChk.checked;
    const direction = (directionSel.value || "ltr") as NewChoice["direction"];
    // A score: made from the form's title, instruments, key, time, tempo and bars.
    const score = formatId === "mscz" ? await import("scoredit").then((m) => m.newMuseScore((scoreForm ?? m.createNewScoreForm()).value())) : null;
    const [w, h] = imageSizeSel.value.split("x").map(Number);
    const image = { w: w || IMAGE_SIZES[0]![0], h: h || IMAGE_SIZES[0]![1], transparent: imageBgSel.value === "transparent" };
    close();
    await deps.create({ formatId, paper, orient, paginated, direction, score, image });
  }

  $("new-cancel").addEventListener("click", close);
  $("new-create").addEventListener("click", () => void create());
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) close(); // click the backdrop to dismiss
  });
  dlg.addEventListener("keydown", (e) => trapModalTab(dlg.querySelector(".modal-card") as HTMLElement, e));
  input.addEventListener("input", () => {
    selectedId = null; // typing invalidates a prior pick
    updateOpts();
    render(input.value);
  });
  input.addEventListener("focus", () => render(input.value));
  input.addEventListener("keydown", (e) => {
    const count = list.children.length;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (list.hidden) render(input.value);
      else if (count) { active = (active + 1) % count; highlight(); }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (count) { active = (active - 1 + count) % count; highlight(); }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const opt = activeOption();
      if (opt && !list.hidden) pick(opt);
      void create();
    } else if (e.key === "Escape") {
      if (!list.hidden) { list.hidden = true; e.stopPropagation(); }
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !dlg.hidden) close();
  });
  return { open, close };
}
