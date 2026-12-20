import { describe, expect, it, vi } from "vitest";
import {
  CHUNK, MAX_BYTES, Receiver, Sender, WINDOW, cleanName, codeFor, confirmWords, parseCode, sha256Hex, validOffer, validPlace,
  type Failure, type Pipe, type Stream,
} from "./protocol";

type Handler = (s: Stream, b: Uint8Array, p: string) => void;

/** A room in memory. Messages are delivered asynchronously and in order, like a data channel. */
function room() {
  const members = new Map<string, { msg: Handler[]; join: ((p: string) => void)[]; leave: ((p: string) => void)[]; closed: boolean }>();
  const log: { from: string; to: string; stream: Stream; size: number }[] = [];
  let hold: ((m: { from: string; stream: Stream; payload: Uint8Array }) => boolean) | null = null;
  const pipe = (id: string): Pipe => {
    const me = { msg: [] as Handler[], join: [] as ((p: string) => void)[], leave: [] as ((p: string) => void)[], closed: false };
    members.set(id, me);
    queueMicrotask(() => {
      for (const [other, m] of members) {
        if (other === id || m.closed) continue;
        m.join.forEach((f) => f(id));
        me.join.forEach((f) => f(other));
      }
    });
    return {
      selfId: id,
      send(stream, payload, peer) {
        const to = members.get(peer);
        log.push({ from: id, to: peer, stream, size: payload.byteLength });
        if (!to || to.closed || me.closed) return;
        if (hold && hold({ from: id, stream, payload })) return;
        const copy = payload.slice();
        setTimeout(() => !to.closed && to.msg.forEach((f) => f(stream, copy, id)), 0);
      },
      onMessage: (f) => void me.msg.push(f),
      onPeerJoin: (f) => void me.join.push(f),
      onPeerLeave: (f) => void me.leave.push(f),
      async close() {
        if (me.closed) return;
        me.closed = true;
        for (const [other, m] of members) if (other !== id && !m.closed) m.leave.forEach((f) => f(id));
      },
    };
  };
  return { pipe, log, intercept: (f: typeof hold) => void (hold = f), raw: (from: string, to: string, s: Stream, b: Uint8Array) => members.get(to)!.msg.forEach((f) => f(s, b, from)) };
}

const until = async (cond: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 2));
  }
};

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + 7) & 255);

function pair(file: Uint8Array, name = "notes.txt", extra: { draft?: boolean; place?: unknown } = {}) {
  const r = room();
  const rx = { words: null as string[] | null, offer: null as unknown, got: null as Uint8Array | null, fail: null as Failure | null, progress: 0 };
  const tx = { words: null as string[] | null, waiting: false, delivered: false, fail: null as Failure | null, progress: 0 };
  const receiver = new Receiver(r.pipe("pc"), "s3cret-s3cret-s3cret", {
    paired: (w) => (rx.words = w), offered: (o) => (rx.offer = o), progress: (b) => (rx.progress = b),
    received: (b) => (rx.got = b), failed: (f) => (rx.fail = f),
  });
  const sender = new Sender(r.pipe("phone"), "s3cret-s3cret-s3cret", { name, type: "text/plain", bytes: file, ...(extra as object) }, {
    paired: (w) => (tx.words = w), waiting: () => (tx.waiting = true), progress: (b) => (tx.progress = b),
    delivered: () => (tx.delivered = true), failed: (f) => (tx.fail = f),
  });
  return { r, rx, tx, receiver, sender };
}

describe("transfer protocol", () => {
  it("copies a file after confirmation and Accept, checking length and digest", async () => {
    const file = bytes(CHUNK * 20 + 123);
    const { r, rx, tx, receiver, sender } = pair(file);
    await until(() => !!rx.words && !!tx.words);
    expect(tx.words).toEqual(rx.words);
    // Nothing about the file has left the phone before the user confirms.
    expect(r.log.filter((m) => m.from === "phone")).toHaveLength(0);
    await sender.confirm();
    await until(() => !!rx.offer);
    expect(rx.offer).toMatchObject({ name: "notes.txt", size: file.length, sha256: await sha256Hex(file) });
    expect(r.log.some((m) => m.stream === "dat")).toBe(false);
    receiver.accept();
    await until(() => tx.delivered);
    expect(rx.got).toEqual(file);
    expect(tx.progress).toBe(file.length);
  });

  it("never has more than the window in flight", async () => {
    const file = bytes(CHUNK * 40);
    const { r, rx, tx, receiver, sender } = pair(file);
    let inFlight = 0, peak = 0;
    r.intercept(({ from, stream, payload }) => {
      if (from === "phone" && stream === "dat") peak = Math.max(peak, ++inFlight);
      if (from === "pc" && stream === "ctl" && new TextDecoder().decode(payload).includes('"ack"')) inFlight--;
      return false;
    });
    await until(() => !!tx.words);
    await sender.confirm();
    await until(() => !!rx.offer);
    receiver.accept();
    await until(() => tx.delivered);
    expect(peak).toBeLessThanOrEqual(WINDOW);
  });

  it("sends no bytes when the computer declines", async () => {
    const { r, rx, tx, receiver, sender } = pair(bytes(1000));
    await until(() => !!tx.words);
    await sender.confirm();
    await until(() => !!rx.offer);
    receiver.decline();
    await until(() => tx.fail !== null);
    expect(tx.fail).toBe("declined");
    expect(r.log.some((m) => m.stream === "dat")).toBe(false);
  });

  it("drops the partial copy when the phone cancels midway", async () => {
    const { r, rx, tx, receiver, sender } = pair(bytes(CHUNK * 30));
    let n = 0;
    r.intercept(({ stream }) => stream === "dat" && ++n === 5 && (sender.cancel(), false));
    await until(() => !!tx.words);
    await sender.confirm();
    await until(() => !!rx.offer);
    receiver.accept();
    await until(() => rx.fail !== null);
    expect(rx.fail).toBe("cancelled");
    expect(rx.got).toBeNull();
  });

  it("rejects a copy whose digest does not match", async () => {
    const { r, rx, tx, receiver, sender } = pair(bytes(5000));
    r.intercept(({ stream, payload }) => {
      if (stream === "dat") payload[10] ^= 1;
      return false;
    });
    await until(() => !!tx.words);
    await sender.confirm();
    await until(() => !!rx.offer);
    receiver.accept();
    await until(() => rx.fail !== null);
    expect(rx.fail).toBe("corrupt");
    expect(rx.got).toBeNull();
    await until(() => tx.fail !== null);
  });

  it("fails cleanly when the other side disappears", async () => {
    const { rx, tx, receiver, sender } = pair(bytes(100));
    await until(() => !!tx.words && !!rx.words);
    receiver.cancel();
    await until(() => tx.fail !== null);
    expect(["cancelled", "lost"]).toContain(tx.fail);
    expect(sender.done).toBe(true);
  });

  it("refuses an offer over the cap before allocating", async () => {
    const { r, rx, tx } = pair(bytes(10));
    await until(() => !!tx.words && !!rx.words);
    const offer = { name: "big.bin", size: MAX_BYTES + 1, type: "", sha256: "0".repeat(64) };
    r.raw("phone", "pc", "ctl", new TextEncoder().encode(JSON.stringify({ t: "offer", offer })));
    expect(rx.fail).toBe("too-big");
  });

  it("refuses chunks before Accept and chunks out of order", async () => {
    const a = pair(bytes(10));
    await until(() => !!a.rx.words);
    a.r.raw("phone", "pc", "dat", new Uint8Array(8));
    expect(a.rx.fail).toBe("peer");

    const b = pair(bytes(CHUNK * 3));
    await until(() => !!b.tx.words);
    await b.sender.confirm();
    await until(() => !!b.rx.offer);
    b.r.intercept(() => true); // hold the real stream
    b.receiver.accept();
    const frame = new Uint8Array(4 + 10);
    new DataView(frame.buffer).setUint32(0, 1);
    b.r.raw("phone", "pc", "dat", frame);
    expect(b.rx.fail).toBe("peer");
  });

  it("ignores a second device in the room", async () => {
    const { r, rx, tx, receiver, sender } = pair(bytes(3000));
    await until(() => !!rx.words);
    const intruder = r.pipe("other");
    const seen = vi.fn();
    intruder.onMessage(seen);
    await new Promise((res) => setTimeout(res, 10));
    r.raw("other", "pc", "ctl", new TextEncoder().encode(JSON.stringify({ t: "cancel", why: "x" })));
    expect(rx.fail).toBeNull();
    await sender.confirm();
    await until(() => !!rx.offer);
    receiver.accept();
    await until(() => tx.delivered);
    expect(seen).not.toHaveBeenCalled();
  });

  it("carries a draft flag and a plain position, and nothing else", async () => {
    const { rx, tx, receiver, sender } = pair(bytes(100), "draft.md", { draft: true, place: { editor: "codemirror", at: { line: 42 } } });
    await until(() => !!tx.words);
    await sender.confirm();
    await until(() => !!rx.offer);
    expect(rx.offer).toMatchObject({ draft: true, place: { editor: "codemirror", at: { line: 42 } } });
    receiver.accept();
    await until(() => tx.delivered);
  });

  it("copies an empty file", async () => {
    const { rx, tx, receiver, sender } = pair(new Uint8Array(0));
    await until(() => !!tx.words);
    await sender.confirm();
    await until(() => !!rx.offer);
    receiver.accept();
    await until(() => tx.delivered);
    expect(rx.got?.byteLength).toBe(0);
  });
});

describe("transfer helpers", () => {
  it("cleans names from the other side", () => {
    expect(cleanName("../../etc/passwd")).toBe("passwd");
    expect(cleanName("C:\\Users\\a\\b.docx")).toBe("b.docx");
    expect(cleanName("evil\u202Etxt.exe")).toBe("eviltxt.exe");
    expect(cleanName("")).toBe("file");
    expect(cleanName(".hidden")).toBe("hidden");
    expect(cleanName(42)).toBe("file");
    expect(cleanName("Relevé de compte été.pdf")).toBe("Relevé de compte été.pdf");
    const long = cleanName("x".repeat(300) + ".pdf");
    expect(long.length).toBe(120);
    expect(long.endsWith(".pdf")).toBe(true);
  });

  it("validates offers", () => {
    const ok = { name: "a.pdf", size: 10, type: "application/pdf", sha256: "a".repeat(64) };
    expect(validOffer(ok)).toEqual(ok);
    expect(validOffer({ ...ok, size: -1 })).toBeNull();
    expect(validOffer({ ...ok, size: 1.5 })).toBeNull();
    expect(validOffer({ ...ok, sha256: "zz" })).toBeNull();
    expect(validOffer({ ...ok, type: "<script>" })?.type).toBe("");
    expect(validOffer(null)).toBeNull();
  });

  it("drops positions that are not small plain values", () => {
    expect(validPlace({ editor: "milkdown", at: { pos: 3, top: 0.5 } })).toEqual({ editor: "milkdown", at: { pos: 3, top: 0.5 } });
    expect(validPlace({ editor: "../x", at: { line: 1 } })).toBeUndefined();
    expect(validPlace({ editor: "codemirror", at: [1] })).toBeUndefined();
    expect(validPlace({ editor: "codemirror", at: { nested: { a: 1 } } })).toBeUndefined();
    expect(validPlace({ editor: "codemirror", at: { line: Infinity } })).toBeUndefined();
    expect(validPlace({ editor: "codemirror", at: { s: "x".repeat(600) } })).toBeUndefined();
    expect(validOffer({ name: "a", size: 1, type: "", sha256: "a".repeat(64), draft: "yes" })?.draft).toBeUndefined();
  });

  it("only accepts its own code, never a URL", () => {
    const code = codeFor("abcdEFGH12", "0123456789abcdefXYZ_-");
    expect(parseCode(code)).toEqual({ roomId: "abcdEFGH12", secret: "0123456789abcdefXYZ_-" });
    expect(parseCode(`  ${code}\n`)).not.toBeNull();
    expect(parseCode("https://example.com/#collab=abc.def")).toBeNull();
    expect(parseCode("OMNITEXT-TRANSFER:2:abcdEFGH12.0123456789abcdef")).toBeNull();
    expect(parseCode("OMNITEXT-TRANSFER:1:abc.short")).toBeNull();
  });

  it("derives the same words on both ends, different for another pair", async () => {
    const a = await confirmWords("secret", "pc", "phone");
    expect(await confirmWords("secret", "phone", "pc")).toEqual(a);
    expect(a).toHaveLength(3);
    const others = await Promise.all(["x1", "x2", "x3", "x4"].map((p) => confirmWords("secret", "pc", p)));
    expect(others.some((w) => w.join() !== a.join())).toBe(true);
  });
});
