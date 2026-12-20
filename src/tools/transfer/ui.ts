import { getLocale, t } from "../../i18n";
import { trapModalTab } from "../../ui/modal";
import { chooseBetween } from "../../ui/choice-dialog";
import { encode } from "uqr";
import { newRoomKey } from "../collab/link";
import { transferPipe } from "./net";
import { MAX_BYTES, PAIR_MS, Receiver, Sender, codeFor, parseCode, type Failure, type Offer, type Outgoing, type Pipe } from "./protocol";

// The two dialogs of a phone-to-computer copy. The computer shows a one-use code and takes
// the file only after Accept; the phone scans it in the app and sends after the words match.

export interface TransferDeps {
  turnServers(): RTCIceServer[];
  /** Open the received copy as a new, never-saved document; a draft also opens as unsaved, at its place. */
  openCopy(file: File, offer: Offer): Promise<void>;
}

/** How long the phone waits for the computer to answer a scanned code. */
const CONNECT_MS = 30_000;

/** A byte count in the reader's own units ("3 Mo" in French). */
const size = (n: number): string => {
  const units = ["byte", "kilobyte", "megabyte"] as const;
  let v = n, i = 0;
  while (v >= 1024 && i < units.length - 1) v /= 1024, i++;
  return new Intl.NumberFormat(getLocale(), { style: "unit", unit: units[i], unitDisplay: i ? "short" : "narrow", maximumFractionDigits: v < 10 && i ? 1 : 0 }).format(v);
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function btn(text: string, run: () => void, primary = false): HTMLButtonElement {
  const b = el("button", primary ? "btn btn-primary" : "btn", text);
  b.type = "button";
  b.addEventListener("click", run);
  return b;
}

/** A modal whose body is redrawn per step. veto may keep it open; cleanup always runs once. */
function modal(title: string, cleanup: () => void, veto: () => boolean = () => false) {
  const back = el("div", "modal ot-transfer");
  const card = el("div", "modal-card");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  const h = el("h2", "modal-title", title);
  h.id = "ot-transfer-title";
  card.setAttribute("aria-labelledby", h.id);
  const body = el("div", "ot-transfer-body");
  body.setAttribute("aria-live", "polite");
  card.append(h, body);
  back.appendChild(card);
  const prev = document.activeElement as HTMLElement | null;
  let open = true;
  const close = (force = false): void => {
    if (!open || (!force && veto())) return;
    open = false;
    cleanup();
    back.remove();
    document.removeEventListener("keydown", onKey, true);
    prev?.focus?.();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else trapModalTab(card, e);
  };
  document.addEventListener("keydown", onKey, true);
  document.body.appendChild(back);
  return {
    get open() {
      return open;
    },
    close,
    /** Replace the content; focus the first button unless told otherwise. */
    show(...nodes: Node[]) {
      body.replaceChildren(...nodes);
      (body.querySelector<HTMLElement>(".btn-primary") ?? body.querySelector<HTMLElement>("button"))?.focus();
    },
  };
}

const failText = (why: Failure): string =>
  t(`transfer.fail${why === "too-big" ? "TooBig" : why[0]!.toUpperCase() + why.slice(1)}`);

function wordsBox(words: string[]): HTMLElement {
  const box = el("p", "ot-transfer-words");
  box.setAttribute("dir", "ltr");
  words.forEach((w) => box.appendChild(el("span", undefined, w)));
  return box;
}

function progressBox(): { node: HTMLElement; set(done: number, total: number): void } {
  const node = el("div", "ot-transfer-progress");
  const bar = el("progress");
  bar.max = 1;
  bar.value = 0;
  const label = el("p", "ot-transfer-muted");
  node.append(bar, label);
  return {
    node,
    set(done, total) {
      bar.value = total ? done / total : 1;
      label.textContent = t("transfer.progress", { done: size(done), total: size(total) });
    },
  };
}

function qrSvg(text: string): SVGSVGElement {
  const { data, size: n } = encode(text, { ecc: "M", border: 2 });
  let d = "";
  data.forEach((row, y) => row.forEach((on, x) => (d += on ? `M${x} ${y}h1v1h-1z` : "")));
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${n} ${n}`);
  svg.setAttribute("class", "ot-transfer-qr");
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", t("transfer.qrLabel"));
  svg.innerHTML = `<rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/>`;
  return svg;
}

/** The computer: show a code, wait for one phone, accept its file. */
export function openReceive(deps: TransferDeps): void {
  let pipe: Pipe | null = null;
  let receiver: Receiver | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let kept: { bytes: Uint8Array; offer: Offer } | null = null;
  let used = false;

  const stop = (): void => {
    if (timer) clearInterval(timer);
    timer = null;
    if (receiver && !receiver.done) receiver.cancel();
    else void pipe?.close();
    receiver = null;
    pipe = null;
  };
  const m = modal(t("transfer.receiveTitle"), () => {
    stop();
    kept = null;
  }, () => {
    if (!kept || used) return false;
    // The only copy is in memory: closing loses it, so ask first.
    void chooseBetween(t("transfer.receivedTitle"), t("transfer.discard"), t("transfer.discardYes"), t("transfer.keep"))
      .then((c) => c === "first" && m.close(true));
    return true;
  });

  const failed = (why: Failure): void => {
    stop();
    m.show(el("p", undefined, failText(why)), row(btn(t("transfer.newCode"), start, true), btn(t("app.close"), () => m.close())));
  };
  const row = (...b: HTMLElement[]): HTMLElement => {
    const r = el("div", "ot-transfer-row");
    r.append(...b);
    return r;
  };

  function start(): void {
    stop();
    kept = null;
    used = false;
    const key = newRoomKey();
    pipe = transferPipe(key.roomId, key.secret, deps.turnServers());
    const prog = progressBox();
    let wordsShown: string[] = [];
    receiver = new Receiver(pipe, key.secret, {
      paired(words) {
        if (timer) clearInterval(timer);
        timer = null;
        wordsShown = words;
        m.show(el("p", undefined, t("transfer.checkWords")), wordsBox(words), el("p", "ot-transfer-muted", t("transfer.waitingOffer")),
          row(btn(t("transfer.cancel"), () => m.close())));
      },
      offered(o) {
        const name = el("p", "ot-transfer-file");
        name.append(el("bdi", undefined, o.name), el("span", "ot-transfer-muted", ` · ${size(o.size)}`));
        m.show(el("p", undefined, t("transfer.offer")), name, ...(o.draft ? [el("p", "ot-transfer-note", t("transfer.draftNote"))] : []), wordsBox(wordsShown),
          row(btn(t("transfer.accept"), () => {
            receiver?.accept();
            prog.set(0, o.size);
            m.show(el("p", "ot-transfer-file", o.name), prog.node, row(btn(t("transfer.cancel"), () => m.close())));
          }, true), btn(t("transfer.decline"), () => receiver?.decline())));
      },
      progress: (done, total) => prog.set(done, total),
      received(bytes, o) {
        receiver = null;
        pipe = null;
        kept = { bytes, offer: o };
        const file = (): File => new File([bytes as Uint8Array<ArrayBuffer>], o.name, o.type ? { type: o.type } : {});
        m.show(el("p", undefined, t("transfer.receivedTitle")), el("p", "ot-transfer-file", `${o.name} · ${size(o.size)}`),
          row(
            btn(t("transfer.openIn"), () => {
              used = true;
              const f = file();
              m.close(true);
              void deps.openCopy(f, o);
            }, true),
            btn(t("transfer.download"), () => {
              used = true;
              const a = el("a");
              a.href = URL.createObjectURL(file());
              a.download = o.name;
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
            }),
            btn(t("app.close"), () => m.close()),
          ));
      },
      failed,
    });
    const qr = qrSvg(codeFor(key.roomId, key.secret));
    const count = el("p", "ot-transfer-muted");
    const ends = Date.now() + PAIR_MS;
    const tick = (): void => {
      const left = Math.max(0, Math.ceil((ends - Date.now()) / 1000));
      count.textContent = t("transfer.expiresIn", { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` });
      if (left > 0) return;
      stop();
      m.show(el("p", undefined, t("transfer.expired")), row(btn(t("transfer.newCode"), start, true), btn(t("app.close"), () => m.close())));
    };
    tick();
    timer = setInterval(tick, 1000);
    m.show(el("p", undefined, t("transfer.receiveSteps")), qr, count, el("p", "ot-transfer-note", t("transfer.network")),
      row(btn(t("transfer.cancel"), () => m.close())));
  }
  start();
}

export type { Outgoing };

/** The phone: scan the computer's code in the app, confirm the words, send. */
export function openSend(deps: TransferDeps, file: Outgoing): void {
  let pipe: Pipe | null = null;
  let sender: Sender | null = null;
  let stream: MediaStream | null = null;
  let scanning = false;
  let connectTimer: ReturnType<typeof setTimeout> | null = null;

  const releaseCamera = (): void => {
    scanning = false;
    stream?.getTracks().forEach((tr) => tr.stop());
    stream = null;
  };
  const stop = (): void => {
    releaseCamera();
    if (connectTimer) clearTimeout(connectTimer);
    connectTimer = null;
    if (sender && !sender.done) sender.cancel();
    else void pipe?.close();
    sender = null;
    pipe = null;
  };
  const m = modal(t("transfer.sendTitle"), stop);
  const row = (...b: HTMLElement[]): HTMLElement => {
    const r = el("div", "ot-transfer-row");
    r.append(...b);
    return r;
  };
  const again = (msg: string): void => {
    stop();
    m.show(el("p", undefined, msg), row(btn(t("transfer.tryAgain"), intro, true), btn(t("app.close"), () => m.close())));
  };

  function intro(): void {
    stop();
    const name = el("p", "ot-transfer-file");
    name.append(el("bdi", undefined, file.name), el("span", "ot-transfer-muted", ` · ${size(file.bytes.byteLength)}`));
    m.show(name, el("p", undefined, t("transfer.sendSteps")), el("p", "ot-transfer-note", t("transfer.network")),
      row(btn(t("transfer.scan"), () => void scan(), true), btn(t("transfer.cancel"), () => m.close())));
  }

  async function scan(): Promise<void> {
    const video = el("video", "ot-transfer-video");
    video.muted = true;
    video.playsInline = true;
    video.setAttribute("aria-hidden", "true");
    const status = el("p", "ot-transfer-muted", t("transfer.scanning"));
    m.show(video, status, row(btn(t("transfer.cancel"), () => intro())));
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    } catch {
      return again(t("transfer.noCamera"));
    }
    if (!m.open) return releaseCamera();
    video.srcObject = stream;
    await video.play().catch(() => undefined);
    scanning = true;
    const read = await reader();
    const loop = async (): Promise<void> => {
      if (!scanning || !m.open) return;
      const text = await read(video).catch(() => null);
      if (!scanning) return;
      if (text) {
        const key = parseCode(text);
        if (key) return connect(key.roomId, key.secret);
        status.textContent = t("transfer.badCode");
      }
      setTimeout(() => void loop(), 180);
    };
    void loop();
  }

  function connect(roomId: string, secret: string): void {
    releaseCamera();
    m.show(el("p", undefined, t("transfer.connecting")), row(btn(t("transfer.cancel"), () => intro())));
    pipe = transferPipe(roomId, secret, deps.turnServers());
    connectTimer = setTimeout(() => again(t("transfer.noConnect")), CONNECT_MS);
    const prog = progressBox();
    let allAcked = false;
    sender = new Sender(pipe, secret, file, {
      paired(words) {
        if (connectTimer) clearTimeout(connectTimer);
        connectTimer = null;
        m.show(el("p", undefined, t("transfer.phoneWords")), wordsBox(words),
          row(btn(t("transfer.yesSend"), () => {
            m.show(el("p", undefined, t("transfer.waitAccept")), row(btn(t("transfer.cancel"), () => intro())));
            void sender?.confirm();
          }, true), btn(t("transfer.no"), () => intro())));
      },
      waiting() {},
      progress(done, total) {
        if (!prog.node.isConnected) m.show(el("p", "ot-transfer-file", file.name), prog.node, row(btn(t("transfer.cancel"), () => intro())));
        prog.set(done, total);
        allAcked = done === total;
      },
      delivered() {
        sender = null;
        pipe = null;
        m.show(el("p", undefined, t("transfer.delivered")), row(btn(t("app.close"), () => m.close(), true)));
      },
      failed(why) {
        sender = null;
        pipe = null;
        again((why === "lost" || why === "stalled") && allAcked ? t("transfer.ackLost") : failText(why));
      },
    });
  }

  intro();
}

type Read = (v: HTMLVideoElement) => Promise<string | null>;

/** The platform's QR reader when there is one, else jsQR on a downscaled frame. */
async function reader(): Promise<Read> {
  const BD = (globalThis as { BarcodeDetector?: new (o: { formats: string[] }) => { detect(s: CanvasImageSource): Promise<{ rawValue: string }[]> } }).BarcodeDetector;
  if (BD) {
    try {
      const det = new BD({ formats: ["qr_code"] });
      return async (v) => (v.readyState >= 2 ? (await det.detect(v))[0]?.rawValue ?? null : null);
    } catch {
      /* fall through to jsQR */
    }
  }
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  return async (v) => {
    if (v.readyState < 2 || !v.videoWidth) return null;
    const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
  };
}

export { MAX_BYTES };
