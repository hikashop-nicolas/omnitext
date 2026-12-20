// Phone-to-computer copy: one file, one peer, nothing kept.
//
// Written against a two-stream Pipe so the tests run it over memory; transfer/net.ts puts it
// on Trystero. Everything the other side sends is untrusted: names, sizes, digests and chunks
// are checked before they are used, and the receiver allocates nothing before it accepts.

/** Provisional cap, enforced by both sides before allocation and while receiving. */
export const MAX_BYTES = 25 * 1024 * 1024;
// Measured phone to computer on one Wi-Fi: 128 KiB x 32 about 4 MiB/s, 64 KiB x 8 about 1.3.
// Data channels drop messages over 256 KiB, so the chunk stays under that.
export const CHUNK = 128 * 1024;
/** Chunks in flight before the sender waits for an acknowledgement. */
export const WINDOW = 32;
/** The sizes in use; tests and measurements change them, the app does not. */
export const tuning = { chunk: CHUNK, window: WINDOW };
/** Pairing code lifetime on the computer; it stops counting once a phone is confirmed. */
export const PAIR_MS = 120_000;
/** No progress for this long ends the transfer. */
export const STALL_MS = 30_000;

export type Stream = "ctl" | "dat";

export interface Pipe {
  send(stream: Stream, payload: Uint8Array, peer: string): void;
  onMessage(fn: (stream: Stream, payload: Uint8Array, peer: string) => void): void;
  onPeerJoin(fn: (peer: string) => void): void;
  onPeerLeave(fn: (peer: string) => void): void;
  readonly selfId: string;
  readonly ready?: Promise<void>;
  close(): Promise<void>;
}

/** Where the sender was in the document, for the same editor on the other side. */
export interface Place {
  editor: string;
  at: Record<string, unknown>;
}

export interface Offer {
  name: string;
  size: number;
  type: string;
  sha256: string;
  /** The bytes include edits the phone has not saved: the copy opens as an unsaved document. */
  draft?: boolean;
  place?: Place;
}

/** What the phone sends. */
export interface Outgoing {
  name: string;
  type: string;
  bytes: Uint8Array;
  draft?: boolean;
  place?: Place;
}

/** A position small and plain enough to pass on; anything else is dropped. */
export function validPlace(p: unknown): Place | undefined {
  const x = p as Partial<Place> | null;
  if (!x || typeof x !== "object" || typeof x.editor !== "string" || !/^[\w-]{1,40}$/.test(x.editor)) return undefined;
  if (!x.at || typeof x.at !== "object" || Array.isArray(x.at)) return undefined;
  const ok = (v: unknown): boolean => v === null || ["number", "string", "boolean"].includes(typeof v) && (typeof v !== "number" || Number.isFinite(v));
  if (!Object.values(x.at).every(ok) || JSON.stringify(x.at).length > 512) return undefined;
  return { editor: x.editor, at: { ...x.at } };
}

type Ctl =
  | { t: "hello"; v: 1 }
  | { t: "offer"; offer: Offer }
  | { t: "accept" }
  | { t: "decline" }
  | { t: "ack"; bytes: number }
  | { t: "received" }
  | { t: "cancel"; why: string };

const enc = new TextEncoder();
const dec = new TextDecoder();
const pack = (m: Ctl): Uint8Array => enc.encode(JSON.stringify(m));

function unpack(b: Uint8Array): Ctl | null {
  if (b.byteLength > 4096) return null;
  try {
    const m = JSON.parse(dec.decode(b)) as Ctl;
    return m && typeof m === "object" && typeof m.t === "string" ? m : null;
  } catch {
    return null;
  }
}

/** A filename safe to show and to save: no path, no controls, bounded length. */
export function cleanName(raw: unknown): string {
  let s = typeof raw === "string" ? raw : "";
  s = s.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, "").split(/[\\/]/).pop()!.trim();
  s = s.replace(/^\.+/, "");
  if (s.length > 120) {
    const dot = s.lastIndexOf(".");
    const ext = dot > 0 && s.length - dot <= 12 ? s.slice(dot) : "";
    s = s.slice(0, 120 - ext.length) + ext;
  }
  return s || "file";
}

export function validOffer(o: unknown): Offer | null {
  const x = o as Partial<Offer> | null;
  if (!x || typeof x !== "object") return null;
  if (typeof x.size !== "number" || !Number.isInteger(x.size) || x.size < 0 || x.size > MAX_BYTES) return null;
  if (typeof x.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(x.sha256)) return null;
  const type = typeof x.type === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(x.type) ? x.type : "";
  const place = validPlace(x.place);
  return { name: cleanName(x.name), size: x.size, type, sha256: x.sha256, ...(x.draft === true ? { draft: true } : {}), ...(place ? { place } : {}) };
}

export async function sha256Hex(b: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>));
  return Array.from(d, (x) => x.toString(16).padStart(2, "0")).join("");
}

// Short, distinct, easy to say aloud. 64 words, three of them: 262,144 combinations.
const WORDS = [
  "apple", "anchor", "arrow", "badge", "basket", "bell", "bridge", "brush", "cactus", "camera", "candle", "castle",
  "cherry", "cloud", "comet", "coral", "desert", "dolphin", "dragon", "drum", "eagle", "falcon", "feather", "forest",
  "garden", "giraffe", "glacier", "guitar", "hammer", "harbor", "island", "jacket", "kettle", "ladder", "lemon", "lion",
  "magnet", "maple", "meadow", "mirror", "monkey", "moon", "orange", "otter", "panda", "parrot", "pepper", "piano",
  "planet", "pocket", "rabbit", "river", "rocket", "saddle", "salmon", "shell", "spoon", "tiger", "tomato", "tulip",
  "violin", "walnut", "window", "zebra",
];

/** Three words both ends derive from the secret and the two peer ids, so they match only for this pair. */
export async function confirmWords(secret: string, a: string, b: string): Promise<string[]> {
  const ids = [a, b].sort().join("|");
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`omnitext-transfer|${secret}|${ids}`)));
  return [d[0]! & 63, d[1]! & 63, d[2]! & 63].map((i) => WORDS[i]!);
}

/** What the scanned code carries. Not a URL, so a scan can never navigate anywhere. */
const CODE = /^OMNITEXT-TRANSFER:1:([A-Za-z0-9_-]{6,32})\.([A-Za-z0-9_-]{16,64})$/;
export const codeFor = (roomId: string, secret: string): string => `OMNITEXT-TRANSFER:1:${roomId}.${secret}`;
export function parseCode(text: string): { roomId: string; secret: string } | null {
  const m = CODE.exec(text.trim());
  return m ? { roomId: m[1]!, secret: m[2]! } : null;
}

export type Failure = "declined" | "cancelled" | "lost" | "stalled" | "corrupt" | "too-big" | "peer";

/** Shared plumbing: the one peer this transfer talks to, and its control messages. */
abstract class Side {
  peer: string | null = null;
  done = false;
  protected timer: ReturnType<typeof setTimeout> | null = null;
  protected constructor(protected pipe: Pipe, protected secret: string) {
    pipe.onPeerLeave((p) => {
      if (p === this.peer && !this.done) this.fail("lost");
    });
    pipe.onMessage((s, b, p) => {
      if (this.done) return;
      if (this.peer && p !== this.peer) return; // a second device is ignored, never answered
      if (s === "dat") return this.onData(b, p);
      const m = unpack(b);
      if (!m) return this.fail("peer");
      if (m.t === "cancel") return this.fail("cancelled", false);
      this.onCtl(m, p);
    });
  }
  protected abstract onCtl(m: Ctl, peer: string): void;
  protected onData(_b: Uint8Array, _peer: string): void {
    this.fail("peer");
  }
  protected abstract failed(why: Failure): void;
  protected ctl(m: Ctl): void {
    if (this.peer) this.pipe.send("ctl", pack(m), this.peer);
  }
  protected stall(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fail("stalled"), STALL_MS);
  }
  protected async words(peer: string): Promise<string[]> {
    await this.pipe.ready;
    return confirmWords(this.secret, this.pipe.selfId, peer);
  }
  /** Stop for good: tell the peer when we are the one stopping, drop buffers, leave the room. */
  fail(why: Failure, tell = true): void {
    if (this.done) return;
    if (tell) this.ctl({ t: "cancel", why });
    this.finish();
    this.failed(why);
  }
  protected finish(): void {
    this.done = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    // Let the last control message leave before the room closes.
    setTimeout(() => void this.pipe.close(), 300);
  }
}

export interface ReceiverEvents {
  /** A phone joined: show these words. Later joiners are ignored. */
  paired(words: string[]): void;
  offered(offer: Offer): void;
  progress(bytes: number, total: number): void;
  /** Length and digest checked; the bytes are the caller's now. */
  received(bytes: Uint8Array, offer: Offer): void;
  failed(why: Failure): void;
}

/** The computer: waits for one phone, shows its offer, and takes the file only after Accept. */
export class Receiver extends Side {
  private offer: Offer | null = null;
  private buf: Uint8Array | null = null;
  private got = 0;
  private seq = 0;
  constructor(pipe: Pipe, secret: string, private ev: ReceiverEvents) {
    super(pipe, secret);
    pipe.onPeerJoin((p) => {
      if (this.peer || this.done) return;
      this.peer = p;
      this.ctl({ t: "hello", v: 1 });
      void this.words(p).then((w) => !this.done && this.ev.paired(w));
    });
  }
  protected onCtl(m: Ctl): void {
    if (m.t === "offer" && !this.offer) {
      const o = validOffer(m.offer);
      if (!o) return this.fail(m.offer && (m.offer as Offer).size > MAX_BYTES ? "too-big" : "peer");
      this.offer = o;
      this.ev.offered(o);
    } else if (m.t !== "hello") this.fail("peer");
  }
  accept(): void {
    if (!this.offer || this.buf || this.done) return;
    this.buf = new Uint8Array(this.offer.size);
    this.ctl({ t: "accept" });
    this.stall();
    if (this.offer.size === 0) void this.complete();
  }
  decline(): void {
    if (this.done) return;
    this.ctl({ t: "decline" });
    this.finish();
    this.ev.failed("declined");
  }
  cancel(): void {
    this.fail("cancelled");
  }
  protected override onData(b: Uint8Array): void {
    const o = this.offer;
    if (!o || !this.buf || b.byteLength < 4) return this.fail("peer");
    const seq = new DataView(b.buffer, b.byteOffset, 4).getUint32(0);
    const n = b.byteLength - 4;
    if (seq !== this.seq || n === 0 || n > tuning.chunk || this.got + n > o.size) return this.fail(this.got + n > o.size ? "too-big" : "peer");
    this.buf.set(b.subarray(4), this.got);
    this.got += n;
    this.seq++;
    this.ctl({ t: "ack", bytes: this.got });
    this.ev.progress(this.got, o.size);
    this.stall();
    if (this.got === o.size) void this.complete();
  }
  private async complete(): Promise<void> {
    const o = this.offer!;
    const bytes = this.buf!;
    if ((await sha256Hex(bytes)) !== o.sha256) return this.fail("corrupt");
    if (this.done) return;
    this.ctl({ t: "received" });
    this.buf = null;
    this.finish();
    this.ev.received(bytes, o);
  }
  protected failed(why: Failure): void {
    this.buf = null;
    this.ev.failed(why);
  }
}

export interface SenderEvents {
  /** Connected to a computer: ask the user whether these are the words it shows. */
  paired(words: string[]): void;
  /** The offer went out; waiting for Accept on the computer. */
  waiting(): void;
  progress(bytes: number, total: number): void;
  /** The computer checked the copy. */
  delivered(): void;
  failed(why: Failure): void;
}

/** The phone: talks to the first computer that answers, sends nothing about the file before the user confirms it. */
export class Sender extends Side {
  private offer: Offer | null = null;
  private sent = 0;
  private acked = 0;
  private seq = 0;
  private confirmed = false;
  constructor(pipe: Pipe, secret: string, private file: Outgoing, private ev: SenderEvents) {
    super(pipe, secret);
    pipe.onPeerJoin((p) => {
      if (this.peer || this.done) return;
      this.peer = p;
      void this.words(p).then((w) => !this.done && this.ev.paired(w));
    });
  }
  /** The user saw matching words: describe the file and wait for Accept. */
  async confirm(): Promise<void> {
    if (!this.peer || this.confirmed || this.done) return;
    this.confirmed = true;
    const { bytes } = this.file;
    if (bytes.byteLength > MAX_BYTES) return this.fail("too-big");
    const place = validPlace(this.file.place);
    this.offer = {
      name: cleanName(this.file.name), size: bytes.byteLength, type: this.file.type, sha256: await sha256Hex(bytes),
      ...(this.file.draft ? { draft: true } : {}), ...(place ? { place } : {}),
    };
    if (this.done) return;
    this.ctl({ t: "offer", offer: this.offer });
    this.ev.waiting();
  }
  cancel(): void {
    this.fail("cancelled");
  }
  protected onCtl(m: Ctl): void {
    if (m.t === "hello") return;
    if (!this.offer) return this.fail("peer");
    if (m.t === "decline") {
      this.finish();
      return this.ev.failed("declined");
    }
    if (m.t === "accept") {
      this.stall();
      return this.pump();
    }
    if (m.t === "ack" && typeof m.bytes === "number" && m.bytes > this.acked && m.bytes <= this.sent) {
      this.acked = m.bytes;
      this.ev.progress(this.acked, this.offer.size);
      this.stall();
      return this.pump();
    }
    if (m.t === "received" && this.acked === this.offer.size) {
      this.finish();
      return this.ev.delivered();
    }
    this.fail("peer");
  }
  /** Keep at most WINDOW chunks unacknowledged. */
  private pump(): void {
    const { bytes } = this.file;
    while (!this.done && this.sent < bytes.byteLength && this.sent - this.acked < tuning.window * tuning.chunk) {
      const n = Math.min(tuning.chunk, bytes.byteLength - this.sent);
      const frame = new Uint8Array(4 + n);
      new DataView(frame.buffer).setUint32(0, this.seq++);
      frame.set(bytes.subarray(this.sent, this.sent + n), 4);
      this.pipe.send("dat", frame, this.peer!);
      this.sent += n;
    }
  }
  protected failed(why: Failure): void {
    this.ev.failed(why);
  }
}
