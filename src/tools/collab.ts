import type { Disposable, HostAPI, ToolModule } from "../core/types";
import { t } from "../i18n";
import { VersionStore } from "./version-store";
import { snapshot } from "./history";
import { hashBytes, type BaseDoc } from "./collab/base";
import { newRoomKey, parseInvite, roomLink, withoutRoom } from "./collab/link";
import { saveSettings, userName } from "../settings";
import type { CollabSession, SessionHost } from "./collab/session";
import type { Peer } from "./collab/provider";

// Live collaboration. One session at a time, tied to the open document.
//
// The honest summary, which the panel repeats rather than hiding in the docs: no server,
// end-to-end encrypted, and the link is the key. Anyone who ever sees the link is in, for
// as long as the room lasts.

const STYLE_ID = "omnitext-collab-style";

const COLOURS = ["#e5484d", "#3fb950", "#4c8dff", "#d29922", "#a371f7", "#00b3a4", "#f778ba"];
const pick = <T>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    .ot-collab { font: 13px/1.55 system-ui, -apple-system, sans-serif; }
    .ot-collab h4 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase;
      letter-spacing: .06em; color: var(--muted); font-weight: 600; }
    .ot-collab section { margin-bottom: 14px; }
    .ot-collab-state { font-weight: 600; }
    .ot-collab-link { width: 100%; box-sizing: border-box; font: 12px ui-monospace, Menlo, monospace;
      padding: 6px 7px; border: 1px solid var(--border); border-radius: 6px;
      background: var(--surface); color: var(--text); }
    .ot-collab-row { display: flex; gap: 6px; margin-top: 7px; flex-wrap: wrap; }
    .ot-collab-peers { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
    .ot-collab-peers li { display: flex; align-items: center; gap: 6px; border: 1px solid var(--border);
      border-radius: 999px; padding: 2px 10px; }
    .ot-collab-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
    .ot-collab-kick {
      border: none; background: none; color: var(--muted); cursor: pointer; padding: 0 0 0 2px;
      font: inherit; line-height: 1; margin-inline-start: 2px;
    }
    .ot-collab-kick:hover { color: #e5484d; }
    .ot-collab-muted { color: var(--muted); }
    .ot-collab-warn { border: 1px solid var(--border); border-inline-start: 3px solid #d29922;
      border-radius: 6px; padding: 8px 10px; color: var(--muted); font-size: 12px; }
    .ot-collab-warn ul { margin: 5px 0 0; padding-inline-start: 17px; }
    .ot-collab-viewonly { display: flex; align-items: center; gap: 6px; margin-top: 8px; }
    /* Someone waiting is the one thing in this panel that is asking for an answer now. */
    .ot-collab-waiting { border: 1px solid var(--border); border-inline-start: 3px solid #3fb950;
      border-radius: 6px; padding: 8px 10px; }
    .ot-collab-waiting li { display: flex; align-items: center; gap: 6px; }
    .ot-collab-waiting button { padding: 1px 8px; font-size: 12px; }
    .ot-collab-about summary { cursor: pointer; color: var(--muted); font-size: 12px; }
    .ot-collab-about[open] summary { margin-bottom: 6px; }

    /* Chat fills the rest of the panel, with the composer pinned under it. */
    .ot-collab { display: flex; flex-direction: column; height: 100%; }
    .ot-collab-chat { display: flex; flex-direction: column; flex: 1; min-height: 140px; }
    .ot-collab-log {
      flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 7px;
      border: 1px solid var(--border); border-radius: 7px; padding: 8px; min-height: 90px;
    }
    .ot-collab-msg { display: flex; flex-direction: column; gap: 1px; }
    .ot-collab-who { font-size: 11px; font-weight: 600; }
    .ot-collab-body { white-space: pre-wrap; overflow-wrap: anywhere; }
    .ot-collab-compose { display: flex; gap: 6px; margin-top: 7px; }
    .ot-collab-compose input {
      flex: 1; min-width: 0; font: inherit; padding: 5px 8px; border: 1px solid var(--border);
      border-radius: 6px; background: var(--surface); color: var(--text);
    }
    /* Unread count on the toolbar button. */
    #toolbtn-collab { position: relative; }
    .ot-collab-badge {
      position: absolute; top: 1px; inset-inline-end: 1px; min-width: 15px; height: 15px; padding: 0 3px;
      border-radius: 999px; background: #e5484d; color: #fff; font: 600 10px/15px system-ui, sans-serif;
      text-align: center; pointer-events: none;
    }
  `;
  document.head.appendChild(s);
}

const el = (tag: string, cls?: string, text?: string): HTMLElement => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const button = (label: string, primary = false): HTMLButtonElement => {
  const b = document.createElement("button");
  b.className = primary ? "ot-mini primary" : "ot-mini";
  b.textContent = label;
  return b;
};

/** Whether a live session is running, for features that must not run alongside one. */
let live: ToolState | null = null;
export const collabActive = (): boolean => !!live?.session;

/** State the tool keeps between panel openings. */
interface ToolState {
  session: CollabSession | null;
  me: { name: string; colour: string };
  repaint: (() => void) | null;
  /** Open, so the toolbar button can toggle rather than always open. */
  panelOpen: boolean;
  /** Messages already seen, so the badge counts only what arrived while closed. */
  readCount: number;
  chatSub: { dispose(): void } | null;
  /** Show the view-only variant of the invitation. Host-side display choice only. */
  offerViewOnly: boolean;
  /** Hold newcomers until let in. Remembered across sessions this tab starts. */
  approveJoins: boolean;
  /** Who we have already said is waiting, so one knock is announced once. */
  announced: Set<string>;
}

/** Unread count on the toolbar button; the tool owns the badge inside its own button. */
function paintBadge(unread: number): void {
  const button = document.getElementById("toolbtn-collab");
  if (!button) return;
  let badge = button.querySelector<HTMLElement>(".ot-collab-badge");
  if (!unread) {
    badge?.remove();
    return;
  }
  if (!badge) {
    badge = el("span", "ot-collab-badge");
    button.appendChild(badge);
  }
  badge.textContent = unread > 9 ? "9+" : String(unread);
  badge.title = t("collab.unread", { n: unread, count: unread });
}

function refreshBadge(state: ToolState): void {
  const total = state.session?.messages().length ?? 0;
  if (state.panelOpen) {
    state.readCount = total;
    paintBadge(0);
    return;
  }
  paintBadge(Math.max(0, total - state.readCount));
}

/**
 * What to call the file we send. An untitled document has no name, and sending it as
 * "document" strips the extension, which is how the other side decides what it is: a
 * shared spreadsheet arrived as plain text and opened in the text editor, with no way to
 * reach the grid. So an unnamed document travels under its format's extension.
 */
function baseName(host: HostAPI, filename: string | null, formatId: string | null): string {
  if (filename) return filename;
  const ext = formatId ? host.formats.byId(formatId)?.manifest.extensions?.[0] : undefined;
  return ext ? `untitled${ext.startsWith(".") ? ext : `.${ext}`}` : "document";
}

function sessionHostFor(host: HostAPI, state: ToolState, store: VersionStore): SessionHost {
  return {
    async currentDoc(): Promise<BaseDoc | null> {
      const doc = host.workspace.getActiveDocument();
      if (!doc) return null;
      const bytes = doc.binary
        ? await (host.workspace.getCollabBase?.() ?? host.workspace.getActiveBytes())
        : new TextEncoder().encode(doc.text);
      if (!bytes) return null;
      return { name: baseName(host, doc.filename, doc.formatId), bytes, hash: await hashBytes(bytes) };
    },

    localState() {
      const doc = host.workspace.getActiveDocument();
      if (!doc) return null;
      // The hash is unknown without reading the bytes, and the decision that matters
      // (never discard unsaved work) only needs the dirty flag. A clean document is
      // reported with a hash that cannot match, so it is replaced rather than assumed.
      return { hash: doc.dirty ? "dirty" : "clean-unknown", dirty: doc.dirty };
    },

    async openBase(doc: BaseDoc) {
      // The original is snapshotted first: once a remote peer can change your document,
      // being able to get back to what you had is the whole safety net.
      await snapshot(host, store, "BeforeJoin").catch(() => undefined);

      // openFile mounts the new editor asynchronously, so this must not resolve until it
      // has. Returning early binds the session to the editor being replaced, which for a
      // recovered document is an editor that may not collaborate at all.
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = (): void => {
          if (done) return;
          done = true;
          sub.dispose();
          clearTimeout(timer);
          resolve();
        };
        const sub = host.events.on("documentOpened", finish);
        const timer = setTimeout(finish, 15_000); // never hang if the open fails
        host.workspace.openFile?.(doc.name, doc.bytes);
      });
    },

    binding() {
      return host.workspace.activeCollabBinding?.() ?? null;
    },

    editorId() {
      return host.workspace.getActiveDocument()?.editorId ?? null;
    },

    async useEditor(editorId) {
      await host.workspace.useEditor?.(editorId);
    },

    notify(message) {
      host.notifications.warn(message);
    },

    /**
     * Removed from the session: the document closes, leaving nothing of the shared copy
     * behind. Nothing is lost to the group, since every other peer still holds the edits
     * this side contributed. History from before the session is that person's own earlier
     * data and is left alone.
     */
    onBlocked(reason) {
      if (reason === "structural") host.notifications.warn(t("collab.noStructural"));
    },

    onEvicted() {
      state.session = null;
      state.repaint?.();
      host.workspace.closeActive?.();
    },

    onKnock(waiting) {
      // Said out loud, not only drawn: the panel is usually closed, and someone standing
      // at a door nobody is looking at waits for as long as they have patience. Once each,
      // though: this is called again on every arrival and every decision.
      for (const peer of waiting) {
        const id = peer.peerId ?? peer.name;
        if (state.announced.has(id)) continue;
        state.announced.add(id);
        host.notifications.info(t("collab.knockedName", { name: peer.name }));
      }
      const here = new Set(waiting.map((p) => p.peerId ?? p.name));
      for (const id of [...state.announced]) if (!here.has(id)) state.announced.delete(id);
      state.repaint?.();
    },

    onWaiting(what) {
      if (what === "waiting") host.notifications.info(t("collab.youAreWaiting"));
      else if (what === "admitted") host.notifications.info(t("collab.youWereAdmitted"));
      state.repaint?.();
    },

    onChange() {
      state.repaint?.();
    },
  };
}

async function startSession(
  host: HostAPI,
  state: ToolState,
  store: VersionStore,
  key?: { roomId: string; secret: string },
  readOnly = false,
): Promise<void> {
  if (state.session) return;
  // Sharing needs something to share. Joining does not: the session exists to hand the
  // joiner the host's file, and requiring them to have one open first is backwards. It
  // also fails the case that matters most, someone opening Omnitext for the first time
  // because a colleague sent them a link, who has nothing open by definition.
  if (!key && !host.workspace.getActiveDocument()) {
    host.notifications.warn(t("collab.openDocFirst"));
    return;
  }
  await snapshot(host, store, key ? "BeforeJoin" : "BeforeShare").catch(() => undefined);
  // Loaded here, not at boot: the session pulls in yjs, which only a room needs.
  const { CollabSession } = await import("./collab/session");
  if (state.session) return;
  const session = new CollabSession(sessionHostFor(host, state, store), {
    ...state.me,
    key,
    readOnly,
    approveJoins: state.approveJoins,
  });
  state.session = session;
  await session.start();
  state.repaint?.();
}

async function leaveSession(host: HostAPI, state: ToolState, store: VersionStore): Promise<void> {
  const session = state.session;
  if (!session) return;
  state.session = null;
  await session.leave();
  await snapshot(host, store, "AfterCollab").catch(() => undefined);
  state.repaint?.();
}

function renderPeers(into: HTMLElement, peers: Peer[], onRemove: (peer: Peer) => void): void {
  into.textContent = "";
  if (!peers.length) {
    into.appendChild(el("li", "ot-collab-muted", t("collab.nobodyElse")));
    return;
  }
  for (const peer of peers) {
    const li = el("li");
    const dot = el("span", "ot-collab-dot");
    dot.style.background = peer.colour;
    li.append(dot, document.createTextNode(peer.name));
    if (peer.peerId) {
      const kick = el("button", "ot-collab-kick", "×");
      const label = t("collab.remove", { name: peer.name });
      kick.title = label;
      kick.setAttribute("aria-label", label);
      kick.addEventListener("click", () => onRemove(peer));
      li.appendChild(kick);
    }
    into.appendChild(li);
  }
}

/**
 * Who is waiting to be let in, with a decision beside each name.
 *
 * Nothing is drawn at all when nobody is waiting: an empty "nobody is knocking" panel
 * suggests a permanent gate where there is a passing one, and the room already has enough
 * to read.
 */
function renderWaiting(
  session: CollabSession,
  onAdmit: (peer: Peer) => void,
  onRefuse: (peer: Peer) => void,
): HTMLElement | null {
  const waiting = session.waiting();
  if (!waiting.length) return null;

  const box = el("section", "ot-collab-waiting");
  box.appendChild(el("h4", undefined, t("collab.knocking")));
  const list = el("ul", "ot-collab-peers");
  for (const peer of waiting) {
    const li = el("li");
    const dot = el("span", "ot-collab-dot");
    dot.style.background = peer.colour;
    li.append(dot, document.createTextNode(peer.name));
    const yes = button(t("collab.admit"), true);
    yes.addEventListener("click", () => onAdmit(peer));
    const no = button(t("collab.refuse"));
    no.addEventListener("click", () => onRefuse(peer));
    li.append(yes, no);
    list.appendChild(li);
  }
  box.appendChild(list);
  // Said here rather than only in the docs: the person deciding is the one who needs to
  // know what the decision does and does not cover.
  box.appendChild(el("div", "ot-collab-muted", t("collab.knockHint")));
  return box;
}

async function removePeer(host: HostAPI, state: ToolState, peer: Peer): Promise<void> {
  const session = state.session;
  if (!session || !peer.peerId) return;
  const { stranded } = await session.remove(peer.peerId);
  host.notifications.info(t("collab.removed", { name: peer.name }));
  if (stranded.length) {
    host.notifications.warn(
      t("collab.stranded", { names: stranded.map((p) => p.name).join(", "), name: peer.name }),
    );
  }
  state.repaint?.();
}

/** Who the others see you as, editable where you can see it. */
function renderMe(session: CollabSession, state: ToolState): HTMLElement {
  const box = el("section");
  box.appendChild(el("h4", undefined, t("app.yourName")));
  const row = el("div", "ot-collab-row");
  const input = document.createElement("input");
  input.className = "ot-collab-link";
  input.value = session.myName;
  input.setAttribute("aria-label", t("app.yourName"));
  const apply = (): void => {
    const name = input.value.trim();
    if (!name || name === session.myName) return;
    state.me.name = name;
    saveSettings({ name }); // one name, the same one comments are signed with
    session.setName(name);
  };
  input.addEventListener("change", apply);
  input.addEventListener("blur", apply);
  row.appendChild(input);
  box.appendChild(row);
  box.appendChild(el("div", "ot-collab-muted", t("collab.nameHint")));
  return box;
}

const clock = (at: number): string =>
  new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** The chat: a scrolling log and a composer. */
function renderChat(session: CollabSession, state: ToolState): HTMLElement {
  const chat = el("section", "ot-collab-chat");
  chat.appendChild(el("h4", undefined, t("collab.chat")));

  const log = el("div", "ot-collab-log");
  const draw = (): void => {
    const messages = session.messages();
    log.textContent = "";
    if (!messages.length) {
      log.appendChild(el("div", "ot-collab-muted", t("collab.noMessages")));
    }
    for (const m of messages) {
      const row = el("div", "ot-collab-msg");
      const who = el("div", "ot-collab-who", `${m.author} · ${clock(m.at)}`);
      who.style.color = m.colour;
      row.append(who, el("div", "ot-collab-body", m.text));
      log.appendChild(row);
    }
    log.scrollTop = log.scrollHeight; // newest is what you want to see
  };
  draw();
  chat.appendChild(log);

  const compose = el("div", "ot-collab-compose");
  const input = document.createElement("input");
  input.placeholder = t("collab.messagePlaceholder");
  input.setAttribute("aria-label", t("collab.chatLabel"));
  const send = button(t("collab.send"), true);
  const submit = (): void => {
    if (!input.value.trim()) return;
    session.sendMessage(input.value);
    input.value = "";
  };
  send.onclick = submit;
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  });
  compose.append(input, send);
  chat.appendChild(compose);

  // Redraw on any change without repainting the whole panel, so typing is not interrupted.
  state.chatSub?.dispose();
  state.chatSub = session.onMessages(() => {
    draw();
    refreshBadge(state);
  });
  return chat;
}

function openPanel(host: HostAPI, state: ToolState, store: VersionStore): void {
  ensureStyles();
  host.ui.openPanel({
    title: t("collab.title"),
    render(container) {
      const root = el("div", "ot-collab");
      container.appendChild(root);

      const paint = (): void => {
        root.textContent = "";
        const session = state.session;

        const status = el("section");
        status.appendChild(el("h4", undefined, t("collab.session")));
        if (!session) {
          status.appendChild(el("div", "ot-collab-muted", t("collab.notSharing")));
          const row = el("div", "ot-collab-row");
          const share = button(t("collab.share"), true);
          share.onclick = () => void startSession(host, state, store);
          row.appendChild(share);
          status.appendChild(row);
        } else {
          const peers = session.peers();
          status.appendChild(
            el(
              "div",
              "ot-collab-state",
              peers.length
                ? t("collab.connected", { n: peers.length, count: peers.length })
                : t("collab.waiting"),
            ),
          );
          if (session.readOnly) {
            status.appendChild(el("div", "ot-collab-muted", t("collab.readOnlyHere")));
          }
          // Say what is happening while nobody has arrived. There is no relay for the
          // document, so two networks that cannot be joined never connect and nothing
          // times out on its own; without this the panel would read "waiting" forever and
          // the person would have no way to tell that from a slow relay.
          if (session.reachability === "slow") {
            status.appendChild(el("div", "ot-collab-muted", t("collab.reachSlow")));
          } else if (session.reachability === "unreachable") {
            status.appendChild(el("div", "ot-collab-warn", t("collab.reachFailed")));
          }
          if (session.status === "oldBuild") {
            status.appendChild(el("div", "ot-collab-warn", t("collab.wrongBuild")));
          } else if (session.status === "mismatch") {
            status.appendChild(
              el(
                "div",
                "ot-collab-muted",
                t("collab.wrongEditorHint", { editor: session.sharedEditorId ?? "?" }),
              ),
            );
          } else if (session.status === "unsupported") {
            status.appendChild(
              el("div", "ot-collab-muted", t("collab.unsupported")),
            );
          } else if (session.status === "waiting") {
            status.appendChild(
              el("div", "ot-collab-muted", t("collab.waitingDoc")),
            );
          }
        }
        root.appendChild(status);

        if (session) {
          const link = el("section");
          link.appendChild(el("h4", undefined, t("collab.invitation")));
          const input = document.createElement("input");
          input.className = "ot-collab-link";
          input.readOnly = true;
          input.value = roomLink(session.key, location.href, { viewOnly: state.offerViewOnly });
          link.appendChild(input);

          const row = el("div", "ot-collab-row");
          const copy = button(t("collab.copyLink"), true);
          copy.onclick = () => {
            void navigator.clipboard.writeText(input.value).then(
              () => host.notifications.info(t("collab.linkCopied")),
              () => input.select(),
            );
          };
          const leave = button(t("collab.leave"));
          leave.onclick = () => void leaveSession(host, state, store);
          row.append(copy, leave);
          link.appendChild(row);

          const viewRow = el("label", "ot-collab-viewonly");
          const box = document.createElement("input");
          box.type = "checkbox";
          box.checked = state.offerViewOnly;
          box.addEventListener("change", () => {
            state.offerViewOnly = box.checked;
            input.value = roomLink(session.key, location.href, { viewOnly: box.checked });
          });
          viewRow.append(box, document.createTextNode(t("collab.viewOnly")));
          link.appendChild(viewRow);
          link.appendChild(el("div", "ot-collab-muted", t("collab.viewOnlyHint")));

          // Only the peer that started the room can hold the door; a joiner offering the
          // choice would be offering something it cannot do.
          if (session.isHost) {
            const askRow = el("label", "ot-collab-viewonly");
            const askBox = document.createElement("input");
            askBox.type = "checkbox";
            askBox.checked = session.gatekeeping;
            askBox.addEventListener("change", () => {
              state.approveJoins = askBox.checked;
              session.setApproveJoins(askBox.checked);
              state.repaint?.();
            });
            askRow.append(askBox, document.createTextNode(t("collab.approveJoins")));
            link.appendChild(askRow);
            link.appendChild(el("div", "ot-collab-muted", t("collab.approveJoinsHint")));
          }
          root.appendChild(link);

          const knocking = renderWaiting(
            session,
            (peer) => {
              session.admit(peer.peerId ?? "");
              host.notifications.info(t("collab.admitted", { name: peer.name }));
              state.repaint?.();
            },
            (peer) => {
              session.refuse(peer.peerId ?? "");
              state.repaint?.();
            },
          );
          if (knocking) root.appendChild(knocking);

          const who = el("section");
          who.appendChild(el("h4", undefined, t("collab.people")));
          const list = el("ul", "ot-collab-peers");
          renderPeers(list, session.peers(), (peer) => void removePeer(host, state, peer));
          who.appendChild(list);
          who.appendChild(
            el("div", "ot-collab-muted", t("collab.removeHint")),
          );
          root.appendChild(who);
        }

        if (session) root.appendChild(renderMe(session, state));
        if (session) root.appendChild(renderChat(session, state));

        // The warnings still have to be here: they are the honest description of what a
        // link is. Folded away rather than dropped, so the panel is mostly chat.
        const about = document.createElement("details");
        about.className = "ot-collab-about";
        const summary = document.createElement("summary");
        summary.textContent = t("collab.aboutSummary");
        about.appendChild(summary);
        const box = el("div", "ot-collab-warn");
        box.appendChild(document.createTextNode(t("collab.aboutIntro")));
        const points = el("ul");
        for (const key of ["aboutLink", "aboutLeak", "aboutPeers", "aboutChat"]) {
          const line = t(`collab.${key}`);
          points.appendChild(el("li", undefined, line));
        }
        box.appendChild(points);
        about.appendChild(box);
        root.appendChild(about);
      };

      state.panelOpen = true;
      state.repaint = paint;
      paint();
      refreshBadge(state); // opening the panel is reading the chat
      return () => {
        state.panelOpen = false;
        state.repaint = null;
        state.chatSub?.dispose();
        state.chatSub = null;
        // Keep watching while closed, or the badge would never light up.
        if (state.session) {
          state.chatSub = state.session.onMessages(() => refreshBadge(state));
        }
      };
    },
  });
}

export const collabTool: ToolModule = {
  manifest: { kind: "tool", id: "collab", capabilities: ["collaboration", "presence"] },
  activate(host: HostAPI): Disposable {
    const store = new VersionStore();
    const state: ToolState = {
      session: null,
      // The name from Settings, which is the same one comments are signed with. Left empty
      // the session calls you "Guest n": a plausible first name would have been a small
      // lie about who is in the room, and demanding a real one before sharing would be an
      // account arriving by another route.
      me: { name: userName() ?? "", colour: pick(COLOURS) },
      repaint: null,
      panelOpen: false,
      readCount: 0,
      chatSub: null,
      offerViewOnly: false,
      approveJoins: false,
      announced: new Set<string>(),
    };
    live = state;

    /** Slide the panel in or out, rather than only ever opening it. */
    const toggle = (): void => {
      if (state.panelOpen) host.ui.closePanels();
      else openPanel(host, state, store);
    };

    // Arriving on a link. The room comes out of the address bar at once, so the secret
    // stops sitting where a screen share or a synced browser history would pick it up.
    type Invite = { key: { roomId: string; secret: string }; viewOnly: boolean } | null;

    const takeInvite = (): Invite => {
      const invite = parseInvite(location.hash);
      if (invite) history.replaceState(null, "", withoutRoom());
      return invite;
    };

    /**
     * Join, open document or not.
     *
     * This used to hold the invitation until a document was opened, and say nothing while
     * it waited. On a browser with nothing open, which is exactly the person following a
     * colleague's link for the first time, following it did nothing at all.
     */
    const accept = (invite: Invite): void => {
      if (!invite || state.session) return;
      void startSession(host, state, store, invite.key, invite.viewOnly);
    };

    // Pasting a link into a tab that already has Omnitext open changes only the fragment,
    // which does not reload the page. Without this, the commonest way to accept an
    // invitation does nothing at all.
    const onHashChange = (): void => accept(takeInvite());
    window.addEventListener("hashchange", onHashChange);
    accept(takeInvite());

    const disposables = [
      // A session pins the editor: see CollabSession.pinsEditor for why re-binding to
      // whatever someone switched to would corrupt the shared document rather than follow
      // them. Leaving the session first is the way to change view.
      host.events.hook("willChangeEditor", (ctx) => {
        if (!state.session?.pinsEditor) return;
        ctx.cancel = true;
        host.notifications.warn(t("collab.editorPinned"));
      }),
      // The other half of that: a session that is not pinned is one that never bound, and
      // the person was told to switch editor. Bind to the one they switched to.
      host.events.on("documentOpened", () => void state.session?.rebind()),
      host.commands.register({
        id: "collab.share",
        title: t("app.collaborate"),
        run: toggle,
      }),
      host.ui.addToolbarButton({
        id: "collab",
        title: t("app.collaborate"),
        hideWhenReadOnly: true, // nothing to share on a surface that cannot be edited
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
        onClick: toggle,
      }),
    ];

    return {
      dispose() {
        window.removeEventListener("hashchange", onHashChange);
        state.chatSub?.dispose();
        void state.session?.leave();
        for (const d of disposables) d.dispose();
      },
    };
  },
};

/** Exposed for the tests: a fresh room key, as the share button mints one. */
export { newRoomKey };
