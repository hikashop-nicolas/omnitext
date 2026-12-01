import type { PptxCraftInstance } from "./pptxcraft.impl";
import { unzipSync } from "fflate";
import type { DeckSession } from "craftbridge/deck";
import { t } from "../i18n";
import { ShowRunner, type ShowHost, type Surface } from "./pptxcraft-show";
import { el, iconButton, popupMenu } from "./pptxcraft-ui";
import type { MediaShape } from "./pptxcraft-shared";

// Presenting: the slideshow host, the presenter view, media in a show, custom shows.
export const presentMethods = {
  /** The slide's audio and video shapes, with where they sit. */
  async mediaShapes(this: PptxCraftInstance, index: number): Promise<MediaShape[]> {
    const session = this.session;
    if (!session) return [];
    const info = await this.enqueue(() => session.execute<{ shapes?: { id: number; box: number[]; media?: { video: boolean; autoplay: boolean; loop: boolean; name?: string; contentType?: string; bytes?: number } }[] }>("slide.inspect", { index }));
    const out: MediaShape[] = [];
    const walk = (list: typeof info extends undefined ? never : NonNullable<typeof info>["shapes"]): void => {
      for (const sh of list ?? []) {
        if (sh.media) out.push({ id: sh.id, box: sh.box, video: !!sh.media.video, autoplay: !!sh.media.autoplay, loop: !!sh.media.loop, file: sh.media });
      }
    };
    walk(info?.shapes);
    return out;
  },

  /** The bytes of a media shape, read from the file as it was opened (media added in this session are not there yet). */
  async mediaBytes(this: PptxCraftInstance, sh: MediaShape): Promise<{ bytes: Uint8Array; mime: string; name: string } | null> {
    const id = sh.id;
    const session = this.session;
    if (!session) return null;
    if (this.mediaCache.has(id)) return this.mediaCache.get(id) ?? null;
    // media.info only finds a shape on the slide the editor is on, and the show may be on another
    const info = sh.file?.name ? sh.file : await this.enqueue(() => session.execute<{ name?: string; contentType?: string; bytes?: number }>("media.info", { id }));
    let found: { bytes: Uint8Array; mime: string; name: string } | null = null;
    const want = (info?.name ?? "").split("/").pop()?.toLowerCase() ?? "";
    const pick = (zip: Record<string, Uint8Array>): void => {
      const key = Object.keys(zip).find((k) => k.split("/").pop()?.toLowerCase() === want) ?? Object.keys(zip).find((k) => zip[k]!.length === info?.bytes);
      if (key) found = { bytes: zip[key]!, mime: info?.contentType ?? "", name: want || key.split("/").pop()!.toLowerCase() };
    };
    try {
      this.mediaZip ??= unzipSync(this.original, { filter: (f) => /^ppt\/media\//i.test(f.name) });
      pick(this.mediaZip);
    } catch {
      /* the file is not a readable archive */
    }
    if (!found && !this.mediaBySize.has(info?.bytes ?? -1)) {
      // a file reopened after an edit has no original to read: the engine's own copy has the media
      try {
        pick(unzipSync((await this.enqueue(() => session.save())) ?? new Uint8Array(), { filter: (f) => /^ppt\/media\//i.test(f.name) }));
      } catch {
        /* nothing to read */
      }
    }
    found ??= this.mediaBySize.get((info as { bytes?: number } | undefined)?.bytes ?? -1) ?? null;
    if (found) this.mediaCache.set(id, found);
    return found;
  },

  /** Keeps the editor's play buttons in step with the slide on screen. */
  syncEditMedia(this: PptxCraftInstance): void {
    const key = `${this.ov.slide}:${this.zoom.toFixed(3)}:${this.ov.revision}`;
    if (key === this.mediaKey || !this.ov.open) return;
    this.mediaKey = key;
    this.editMedia?.();
    this.editMedia = null;
    const z = this.zoom;
    const index = this.ov.slide ?? 0;
    void this.mountMedia(this.slideEl, index, (b) => ({ left: b[0]! * z, top: b[1]! * z, w: b[2]! * z, h: b[3]! * z }), { autoplay: false }).then((undo) => {
      if (this.mediaKey !== key || this.disposed) undo();
      else this.editMedia = undo;
    });
  },

  async showHost(this: PptxCraftInstance, session: DeckSession, surfaces: () => Surface[], hooks: { onSlide(index: number): void; onLeave(): void }): Promise<ShowHost> {
    const info = await this.enqueue(() => session.execute<{ slides?: { hidden?: boolean }[] }>("document.inspect", {}));
    const total = this.ov.slides ?? 1;
    return {
      hidden: (info?.slides ?? []).map((x) => !!x.hidden),
      ...(this.showOrder ? { order: this.showOrder } : {}),
      loop: this.showOpts.loop,
      noAnimation: this.showOpts.noAnimation,
      range: [Math.max(0, this.showOpts.from), this.showOpts.to < 0 ? total - 1 : Math.min(total - 1, this.showOpts.to)],
      session,
      call: (fn) => this.enqueue(fn),
      total: this.ov.slides ?? 1,
      slideW: this.slideW,
      slideH: this.slideH,
      surfaces,
      transition: async (index) => {
        const info = await this.enqueue(() => session.execute<{ transition?: { kind?: string; durationMs?: number | null; advanceAfterMs?: number | null } | null }>("slide.inspect", { index }));
        const tr = info?.transition;
        return tr?.kind && tr.kind !== "none" ? { kind: tr.kind, ms: tr.durationMs ?? 700, afterMs: tr.advanceAfterMs ?? null } : null;
      },
      onSlide: hooks.onSlide,
      onLeave: hooks.onLeave,
    };
  },

  /** What clicking at a slide point does in the show: the action set on the shape there, if any. */
  async clickAction(this: PptxCraftInstance, session: DeckSession, index: number, x: number, y: number): Promise<{ kind: string; url?: string; slide?: number } | null> {
    const hit = await this.enqueue(() => session.hit(x, y, 2));
    const id = (hit as { id?: number } | null)?.id;
    if (typeof id !== "number") return null;
    const info = await this.enqueue(() => session.execute<{ shape?: { click?: { action?: { kind: string; url?: string; slide?: number } } } }>("shape.inspect", { id }));
    const a = info?.shape?.click?.action;
    if (!a || a.kind === "none") return null;
    if (a.kind === "slide" && typeof a.slide === "number") {
      const doc = await this.enqueue(() => session.execute<{ slides?: { id: number }[] }>("document.inspect", {}));
      const at = doc?.slides?.findIndex((s) => s.id === a.slide) ?? -1;
      return at >= 0 ? { kind: "slide", slide: at } : null;
    }
    void index;
    return a;
  },

  presentMenu(this: PptxCraftInstance): void {
    const native = !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
    if (native) return void this.present();
    popupMenu(this.root, this.buttons.present, [
      { label: t("pptxcraft.slideshow"), run: () => void this.present() },
      { label: t("pptxcraft.fromBeginning"), run: () => void this.present(0) },
      { label: t("pptxcraft.presenterView"), run: () => void this.presenterView() },
      { label: t("pptxcraft.setupShow"), run: () => void this.setupShow() },
      { label: t("pptxcraft.customShow"), run: () => void this.customShow() },
    ]);
  },

  async drawTo(this: PptxCraftInstance, canvas: HTMLCanvasElement, index: number, w: number, h: number, dpr: number): Promise<void> {
    const session = this.session;
    if (!session || index < 0 || index >= (this.ov.slides ?? 0)) {
      canvas.width = canvas.height = 0;
      return;
    }
    const scale = Math.max(0.05, Math.min(w / this.slideW, h / this.slideH)) * dpr;
    const r = await this.enqueue(() => session.render(index, scale, false));
    if (!r) return;
    canvas.width = r.width;
    canvas.height = r.height;
    const px = new Uint8ClampedArray(r.rgba.buffer as ArrayBuffer, r.rgba.byteOffset, r.rgba.byteLength);
    canvas.getContext("2d")?.putImageData(new ImageData(px, r.width, r.height), 0, 0);
    canvas.style.width = `${r.width / dpr}px`;
    canvas.style.height = `${r.height / dpr}px`;
  },

  /** The show on a second window (moved to another screen when the browser lets it), with the current slide, the next one, the notes and a clock here. */
  /** Another screen to show the slides on, when the browser lets us see the screens (Window Management). */
  async otherScreen(this: PptxCraftInstance): Promise<{ screen: unknown; w: number; h: number; dpr: number; here: { left: number; top: number; w: number; h: number } } | null> {
    try {
      type Scr = { width: number; height: number; availLeft: number; availTop: number; availWidth: number; availHeight: number; devicePixelRatio?: number };
      const w = window as unknown as { getScreenDetails?: () => Promise<{ currentScreen: Scr; screens: Scr[] }> };
      const d = await w.getScreenDetails?.();
      const o = d?.screens.find((x) => x !== d.currentScreen);
      if (!d || !o) return null;
      const c = d.currentScreen;
      return { screen: o, w: o.width, h: o.height, dpr: o.devicePixelRatio ?? 1, here: { left: c.availLeft, top: c.availTop, w: c.availWidth, h: c.availHeight } };
    } catch {
      return null;
    }
  },

  async presenterView(this: PptxCraftInstance): Promise<void> {
    const session = this.session;
    if (!session) return;
    // on a second screen the slides go full screen there at once; with one screen, a window the person places
    const target = await this.otherScreen();
    let ext: HTMLElement | null = null;
    let win: Window | null = null;
    let showCanvas: HTMLCanvasElement;
    let showDoc: Document = document;
    let showBody: HTMLElement;
    let pvWin: Window | null = null;
    if (target) {
      // this window goes full screen on the other screen, so the presenter view needs a window of its own here
      pvWin = window.open("", "omnitext-presenter", `popup=yes,left=${target.here.left},top=${target.here.top},width=${target.here.w},height=${target.here.h}`);
      if (!pvWin) return void this.host.notifications.error(t("pptxcraft.popupBlocked"));
      const pd = pvWin.document;
      pd.title = t("pptxcraft.presenterView");
      for (const n of document.head.querySelectorAll("style, link[rel=stylesheet]")) pd.head.appendChild(n.cloneNode(true));
      pd.documentElement.className = document.documentElement.className;
      pd.documentElement.setAttribute("style", document.documentElement.getAttribute("style") ?? "");
      for (const a of ["data-theme", "lang"]) if (document.documentElement.hasAttribute(a)) pd.documentElement.setAttribute(a, document.documentElement.getAttribute(a)!);
      pd.body.style.cssText = "margin:0;background:var(--canvas)";
      ext = el("div", "ot-px-show");
      ext.style.cssText = "left:-100000px;right:auto;width:100vw;height:100vh;cursor:none";
      showCanvas = el("canvas");
      ext.appendChild(showCanvas);
      document.body.appendChild(ext);
      try {
        await (ext as unknown as { requestFullscreen(o: unknown): Promise<void> }).requestFullscreen({ screen: target.screen });
      } catch {
        ext.remove();
        ext = null;
        pvWin.close();
        pvWin = null;
      }
    }
    if (!ext) {
      win = window.open("", "omnitext-slideshow", "popup=yes,width=1280,height=720");
      if (!win) return void this.host.notifications.error(t("pptxcraft.popupBlocked"));
      const wd = win.document;
      showDoc = wd;
      wd.title = t("pptxcraft.slideshow");
      wd.body.style.cssText = "margin:0;background:#000;display:flex;align-items:center;justify-content:center;height:100vh;overflow:hidden;font:16px system-ui,sans-serif;color:#aaa";
      showCanvas = wd.createElement("canvas");
      const hint = wd.createElement("div");
      hint.textContent = t("pptxcraft.clickFullscreen");
      hint.style.cssText = "position:fixed;bottom:12px;left:0;right:0;text-align:center;opacity:.7";
      wd.body.append(showCanvas, hint);
      wd.body.addEventListener("click", () => {
        hint.remove();
        void wd.documentElement.requestFullscreen?.().catch(() => undefined);
      });
      showBody = wd.body;
      try {
        const details = await (window as unknown as { getScreenDetails?: () => Promise<{ currentScreen: unknown; screens: { availLeft: number; availTop: number; availWidth: number; availHeight: number }[] }> }).getScreenDetails?.();
        const other = details?.screens.find((x) => x !== details.currentScreen);
        if (other) {
          win.moveTo(other.availLeft, other.availTop);
          win.resizeTo(other.availWidth, other.availHeight);
        }
      } catch {
        /* no permission or no such API: the person moves the window */
      }
    } else showBody = ext;
    const secondSize = (): { w: number; h: number } => (ext ? { w: ext.clientWidth || target!.w, h: ext.clientHeight || target!.h } : { w: win!.innerWidth || 1280, h: win!.innerHeight || 720 });
    const secondDpr = ext ? target!.dpr : this.dpr;
    const secondClosed = (): boolean => (win ? win.closed : false);

    const pv = el("div", "ot-pv");
    const main = el("div", "ot-pv-main");
    const mainCanvas = el("canvas");
    main.appendChild(mainCanvas);
    const side = el("div", "ot-pv-side");
    const nextWrap = el("div", "ot-pv-next");
    const nextCanvas = el("canvas");
    nextWrap.appendChild(nextCanvas);
    const notes = el("div", "ot-pv-notes");
    side.append(nextWrap, notes);
    const bar = el("div", "ot-pv-bar");
    const clock = el("span", "ot-pv-clock", "0:00");
    const counter = el("span");
    const prev = iconButton("up", t("pptxcraft.previous"), () => go(-1));
    const next = iconButton("down", t("pptxcraft.next"), () => go(1));
    const end = el("button", "btn", t("pptxcraft.endShow"));
    end.type = "button";
    bar.append(prev, next, counter, el("span", "grow"), clock, end);
    pv.append(main, side, bar);
    (pvWin?.document.body ?? document.body).appendChild(pv);
    pvWin?.focus();

    const total = this.ov.slides ?? 1;
    const started = Date.now();
    const tick = window.setInterval(() => {
      const sec = Math.floor((Date.now() - started) / 1000);
      clock.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
      if (secondClosed() || pvWin?.closed) finish();
    }, 500);
    let unmount: (() => void) | null = null;
    let seq = 0;
    const runner: ShowRunner = new ShowRunner(
      await this.showHost(
        session,
        () => [
          { canvas: mainCanvas, size: () => ({ w: main.clientWidth, h: main.clientHeight }), dpr: this.dpr },
          { canvas: showCanvas, size: secondSize, dpr: secondDpr },
        ],
        {
          onLeave: () => {
            unmount?.();
            unmount = null;
          },
          onSlide: (shown) => {
            const mine = ++seq;
            counter.textContent = t("pptxcraft.slideOf", { n: shown + 1, total });
            prev.disabled = shown <= 0;
            next.disabled = shown >= total - 1;
            void this.drawTo(nextCanvas, shown + 1, nextWrap.clientWidth, nextWrap.clientHeight, this.dpr);
            const sb = showCanvas.getBoundingClientRect();
            const k = sb.width / this.slideW;
            void this.mountMedia(showBody, shown, (b) => ({ left: sb.left + b[0]! * k, top: sb.top + b[1]! * k, w: b[2]! * k, h: b[3]! * k }), { autoplay: true, doc: showDoc }).then((undo) => {
              if (mine !== seq) undo();
              else unmount = undo;
            });
            void this.enqueue(() => session.execute<{ notes?: string }>("slide.inspect", { index: shown })).then((info) => {
              if (mine !== seq) return;
              const text = typeof info?.notes === "string" ? info.notes.trim() : "";
              notes.textContent = text || t("pptxcraft.noNotes");
              notes.classList.toggle("none", !text);
            });
          },
        },
      ),
    );
    const go = (by: number): void => void (by > 0 ? runner.next() : runner.prev());
    const finish = (): void => {
      this.endShow = null;
      window.clearInterval(tick);
      runner.stop();
      unmount?.();
      document.removeEventListener("keydown", keys, true);
      win?.removeEventListener("resize", onResize);
      document.removeEventListener("fullscreenchange", onResize);
      window.removeEventListener("resize", onResize);
      pv.remove();
      if (win && !win.closed) win.close();
      if (pvWin && !pvWin.closed) pvWin.close();
      if (ext) {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        ext.remove();
      }
      if (!this.disposed) void this.cmd("slide.go", { index: runner.index });
    };
    const keys = (e: KeyboardEvent): void => {
      if (e.key === "Escape") finish();
      else if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) go(1);
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) go(-1);
      else if (e.key === "Home") void runner.goto(0);
      else if (e.key === "End") void runner.goto(total - 1, { built: true });
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    // leaving full screen on the show's screen (Esc there) ends the show
    const onResize = (): void => (ext && !document.fullscreenElement ? finish() : void runner.redraw());
    document.addEventListener("keydown", keys, true);
    win?.document.addEventListener("keydown", keys, true);
    pvWin?.document.addEventListener("keydown", keys, true);
    pvWin?.addEventListener("beforeunload", () => window.setTimeout(() => pvWin!.closed && finish(), 0));
    win?.addEventListener("resize", onResize);
    win?.addEventListener("beforeunload", () => window.setTimeout(() => win!.closed && finish(), 0));
    if (ext) document.addEventListener("fullscreenchange", onResize);
    end.addEventListener("click", finish);
    window.addEventListener("resize", onResize);
    this.endShow = finish;
    if (this.disposed) return finish(); // disposed while the show was being set up
    await runner.goto(this.ov.slide ?? 0);
  },

  async customShow(this: PptxCraftInstance): Promise<void> {
    const names = [...this.customShows.keys()];
    const v = await this.dialog(t("pptxcraft.customShow"), [
      { key: "play", label: t("pptxcraft.playExisting"), kind: "select", value: "", options: [["", t("pptxcraft.newShow")], ...names.map((n) => [n, n] as [string, string])] },
      { key: "name", label: t("pptxcraft.name"), kind: "text", value: "" },
      { key: "slides", label: t("pptxcraft.whichSlides"), kind: "text", value: "", placeholder: "1,3,5-7" },
    ]);
    if (!v) return;
    let order: number[] | undefined = this.customShows.get(String(v.play));
    if (!order) {
      order = [];
      for (const part of String(v.slides).split(",")) {
        const m = part.trim().match(/^(\d+)(?:-(\d+))?$/);
        if (!m) continue;
        for (let i = Number(m[1]); i <= Number(m[2] ?? m[1]); i++) order.push(i - 1);
      }
      const name = String(v.name).trim() || t("pptxcraft.customShow");
      if (!order.length) return;
      this.customShows.set(name, order);
      await this.cmd("show.customShow", { name, slides: order });
    }
    this.showOrder = order;
    try {
      await this.present(order[0]);
    } finally {
      this.showOrder = null;
    }
  },

  async setupShow(this: PptxCraftInstance): Promise<void> {
    const total = this.ov.slides ?? 1;
    const v = await this.dialog(t("pptxcraft.setupShow"), [
      { key: "loop", label: t("pptxcraft.loopShow"), kind: "check", value: this.showOpts.loop },
      { key: "noAnim", label: t("pptxcraft.noAnimation"), kind: "check", value: this.showOpts.noAnimation },
      { key: "from", label: t("pptxcraft.fromSlide"), kind: "number", value: this.showOpts.from + 1, min: 1, max: total },
      { key: "to", label: t("pptxcraft.toSlide"), kind: "number", value: (this.showOpts.to < 0 ? total : this.showOpts.to + 1), min: 1, max: total },
    ]);
    if (!v) return;
    this.showOpts = { loop: !!v.loop, noAnimation: !!v.noAnim, from: Math.max(0, Number(v.from) - 1), to: Number(v.to) >= total ? -1 : Number(v.to) - 1 };
    await this.cmd("show.setup", { loop: this.showOpts.loop, noAnimation: this.showOpts.noAnimation, from: this.showOpts.from, to: this.showOpts.to < 0 ? total - 1 : this.showOpts.to });
  },

  async present(this: PptxCraftInstance, from?: number): Promise<void> {
    const session = this.session;
    if (!session) return;
    const show = el("div", "ot-px-show");
    show.tabIndex = 0;
    const canvas = el("canvas");
    show.appendChild(canvas);
    const closeBtn = el("button", "ot-px-close", "\u2715");
    closeBtn.type = "button";
    closeBtn.title = t("pptxcraft.endShow");
    closeBtn.setAttribute("aria-label", t("pptxcraft.endShow"));
    show.appendChild(closeBtn);
    document.body.appendChild(show);
    const total = this.ov.slides ?? 1;
    let unmount: (() => void) | null = null;
    const runner: ShowRunner = new ShowRunner(
      await this.showHost(session, () => [{ canvas, size: () => ({ w: window.innerWidth, h: window.innerHeight }), dpr: this.dpr }], {
        onLeave: () => {
          unmount?.();
          unmount = null;
        },
        onSlide: (shown) => mountHere(shown, true),
      }),
    );
    // the buttons over audio and video sit where the slide is drawn now, so they follow the window when it changes size
    const mountHere = (shown: number, autoplay: boolean): void => {
      const box = canvas.getBoundingClientRect();
      const k = box.width / this.slideW;
      void this.mountMedia(show, shown, (b) => ({ left: box.left + b[0]! * k, top: box.top + b[1]! * k, w: b[2]! * k, h: b[3]! * k }), { autoplay }).then((undo) => {
        if (runner.index !== shown || !show.isConnected) undo();
        else {
          unmount?.();
          unmount = undo;
        }
      });
    };
    const go = (by: number): void => void (by > 0 ? runner.next() : runner.prev());
    const end = (): void => {
      this.endShow = null;
      runner.stop();
      unmount?.();
      show.remove();
      document.removeEventListener("keydown", keys, true);
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("fullscreenchange", onResize);
      window.removeEventListener("resize", onResize);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      if (!this.disposed) void this.cmd("slide.go", { index: runner.index });
    };
    const onResize = (): void => {
      void runner.redraw().then(() => {
        unmount?.();
        unmount = null;
        mountHere(runner.index, false);
      });
    };
    // the system's back gesture leaves full screen, and with it the show
    let wasFull = false;
    const onFs = (): void => {
      if (document.fullscreenElement === show) wasFull = true;
      else if (wasFull && show.isConnected) end();
    };
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      end();
    });
    closeBtn.addEventListener("pointerup", (e) => e.stopPropagation());
    closeBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("fullscreenchange", onResize);
    const keys = (e: KeyboardEvent): void => {
      e.stopPropagation();
      if (e.key === "Escape") end();
      else if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) go(1);
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) go(-1);
      else if (e.key === "Home") void runner.goto(0);
      else if (e.key === "End") void runner.goto(total - 1, { built: true });
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", keys, true);
    window.addEventListener("resize", onResize);
    this.endShow = end;
    if (this.disposed) return end(); // disposed while the show was being set up
    let downX = 0;
    show.addEventListener("pointerdown", (e) => {
      downX = e.clientX;
    });
    show.addEventListener("pointerup", (e) => {
      if ((e.target as HTMLElement).closest("[data-px-media]")) return;
      if (Math.abs(e.clientX - downX) > 60) return go(e.clientX < downX ? 1 : -1);
      const box = canvas.getBoundingClientRect();
      const k = this.slideW / box.width;
      const inside = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
      void (async () => {
        const pt = inside ? { x: (e.clientX - box.left) * k, y: (e.clientY - box.top) * k } : null;
        const hitId = pt ? ((await this.enqueue(() => session.hit(pt.x, pt.y, 2))) as { id?: number } | null)?.id : undefined;
        if (typeof hitId === "number" && runner.isTrigger(hitId)) return void runner.triggerClick(hitId);
        const act = pt ? await this.clickAction(session, runner.index, pt.x, pt.y) : null;
        if (act?.kind === "url" && act.url && /^(https?:|mailto:)/i.test(act.url)) window.open(act.url, "_blank", "noopener");
        else if (act?.kind === "slide" && act.slide !== undefined) void runner.goto(act.slide, { forward: true });
        else if (act?.kind === "next") go(1);
        else if (act?.kind === "previous") go(-1);
        else if (act?.kind === "first") void runner.goto(runner.first(), { forward: true });
        else if (act?.kind === "last") void runner.goto(total - 1, { forward: true });
        else if (act?.kind === "endShow") end();
        else {
          const r = show.getBoundingClientRect();
          go(e.clientX < r.left + r.width / 4 ? -1 : 1);
        }
      })();
    });
    show.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      end();
    });
    // Some browsers and webviews never settle this promise: start the show anyway after a second.
    const full = show.requestFullscreen?.().catch(() => undefined);
    await Promise.race([full, new Promise((r) => setTimeout(r, 1000))]);
    await new Promise((r) => setTimeout(r, 350));
    if (this.disposed) return;
    await runner.goto(from === 0 ? runner.first() : (from ?? this.ov.slide ?? 0));
    show.focus();
  },
};

type PresentMethods = typeof presentMethods;
declare module "./pptxcraft.impl" {
  interface PptxCraftInstance extends PresentMethods {}
}
