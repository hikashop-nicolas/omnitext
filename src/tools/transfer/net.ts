import { joinRoom } from "trystero";
import type { Pipe, Stream } from "./protocol";

// The transfer's own Trystero room: a separate app id from collaboration, and the user's TURN
// servers when they configured some. Nothing about the room is stored.
//
// Control messages go through Trystero. File bytes go through a data channel of our own on the
// same peer connection (pre-negotiated, so it needs no signalling of its own): Trystero sends each
// large message as an offer, an accept and 64 KiB frames that wait for the buffer to drain, which
// held a phone on the same Wi-Fi to about 1.3 MiB/s. The channel is encrypted like Trystero's.

const APP_ID = "omnitext-transfer";
/** Fixed on both ends; far from the small ids the browser gives Trystero's own channel. */
const CHANNEL_ID = 750;

type Wire = ArrayBuffer | Uint8Array;
const asBytes = (d: Wire): Uint8Array => (d instanceof Uint8Array ? d : new Uint8Array(d));

export function transferPipe(roomId: string, secret: string, turnServers?: RTCIceServer[]): Pipe {
  const room = joinRoom(
    { appId: APP_ID, password: secret, identity: "none", ...(turnServers?.length ? { turnConfig: turnServers } : {}) },
    roomId,
  );
  let selfId = "";
  const ready = room.getSelf().then((s) => void (selfId = s.peerId), () => undefined);
  const actions = { ctl: room.makeAction<Wire>("xctl"), dat: room.makeAction<Wire>("xdat") };
  const handlers: ((s: Stream, b: Uint8Array, p: string) => void)[] = [];
  const emit = (s: Stream, b: Uint8Array, p: string): void => handlers.forEach((h) => h(s, b, p));
  /** Our channel per peer, with what was sent before it opened. */
  const channels = new Map<string, { ch: RTCDataChannel; queue: Uint8Array[] }>();
  let closed = false;

  for (const s of ["ctl", "dat"] as Stream[]) actions[s].onMessage((d, { peerId }) => emit(s, asBytes(d), peerId));

  const channelFor = (peer: string) => {
    let c = channels.get(peer);
    if (c) return c;
    const pc = room.getPeers()[peer]?.connection;
    if (!pc) return null;
    const ch = pc.createDataChannel("omnitext-transfer", { negotiated: true, id: CHANNEL_ID, ordered: true });
    ch.binaryType = "arraybuffer";
    c = { ch, queue: [] };
    const entry = c;
    ch.onopen = () => {
      for (const b of entry.queue) ch.send(b as Uint8Array<ArrayBuffer>);
      entry.queue = [];
    };
    ch.onmessage = (e) => emit("dat", new Uint8Array(e.data as ArrayBuffer), peer);
    channels.set(peer, c);
    return c;
  };

  const joinHandlers: ((p: string) => void)[] = [];
  const leaveHandlers: ((p: string) => void)[] = [];
  room.onPeerJoin(({ peerId }) => {
    channelFor(peerId);
    joinHandlers.forEach((h) => h(peerId));
  });
  room.onPeerLeave(({ peerId }) => {
    channels.get(peerId)?.ch.close();
    channels.delete(peerId);
    leaveHandlers.forEach((h) => h(peerId));
  });

  return {
    get selfId() {
      return selfId;
    },
    ready,
    send(stream, payload, peer) {
      if (closed) return;
      const c = stream === "dat" ? channelFor(peer) : null;
      if (!c) return void actions[stream].send(payload, { target: peer }).catch(() => undefined);
      if (c.ch.readyState === "open") c.ch.send(payload as Uint8Array<ArrayBuffer>);
      else c.queue.push(payload.slice());
    },
    onMessage: (fn) => void handlers.push(fn),
    onPeerJoin: (fn) => void joinHandlers.push(fn),
    onPeerLeave: (fn) => void leaveHandlers.push(fn),
    async close() {
      if (closed) return;
      closed = true;
      for (const { ch } of channels.values()) ch.close();
      channels.clear();
      await room.leave();
    },
  };
}
