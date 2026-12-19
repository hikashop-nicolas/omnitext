// The one place Omnitext asks before something is fetched from outside the device. The AI
// features (OCR, translation, the writing assist, transcription) run locally, but download
// their model on first use; localml calls this handler before each of those downloads.
//
// The first time, a dialog names the feature, the size and where it comes from. The answer is
// kept in Settings (aiDownloads) and covers every AI feature from then on; Settings is also
// where it can be changed. Closing the dialog without answering refuses this once only.
import { setRemoteConsentHandler } from "localml/consent";
import { getLocale, t } from "./i18n";
import { getSettings, saveSettings } from "./settings";

export function formatSize(mb: number | undefined): string {
  if (!mb) return "";
  // Units are localized: French writes Mo and Go.
  // Numbers too: French writes 0,3 Mo.
  const n = (x: number) => new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(x);
  return mb >= 1000 ? t("consent.gb", { n: n(mb / 1000) }) : t("consent.mb", { n: n(mb) });
}

export function installRemoteConsent(notify: (message: string) => void): void {
  setRemoteConsentHandler(async (req) => {
    const choice = getSettings().aiDownloads;
    if (choice === "allow") return true;
    if (choice === "deny") {
      notify(t("consent.turnedOff"));
      return false;
    }
    const answer = await ask(
      t("consent.body", {
        feature: t(`consent.feature.${req.feature}`),
        what: req.label ? `${req.label}${req.sizeMb ? ` (${t("consent.about")} ${formatSize(req.sizeMb)})` : ""}` : formatSize(req.sizeMb),
        hosts: req.hosts.join(", "),
      }),
      t("consent.note"),
    );
    if (answer !== null) saveSettings({ aiDownloads: answer ? "allow" : "deny" });
    if (answer === false) notify(t("consent.turnedOff"));
    return answer === true;
  });
}

/** The map editor's background tiles. Unlike a model download this repeats while the map is
 *  panned, so it gets its own question and its own setting rather than the AI one. A refusal
 *  leaves the features drawn on an empty canvas, which is a usable map. */
export async function requestBasemap(): Promise<boolean> {
  const choice = getSettings().mapBasemap;
  if (choice === "allow") return true;
  if (choice === "deny") return false;
  const answer = await askOnce("basemap", () => ask(t("consent.mapBody", { hosts: "openstreetmap.org" }), t("consent.mapNote")));
  if (answer !== null) saveSettings({ mapBasemap: answer ? "allow" : "deny" });
  return answer === true;
}

/** The score player's recorded instruments: asked once, the answer kept in Settings and
 *  applying to every score. A refusal plays the built-in sound, which needs nothing. */
export async function requestInstrumentSounds(req: { names: string[]; bytes: number; host: string }): Promise<boolean> {
  const choice = getSettings().instrumentSounds;
  if (choice === "allow") return true;
  if (choice === "deny") return false;
  const mb = Math.max(0.1, Math.round(req.bytes / 1e5) / 10);
  const names = req.names.length > 4 ? `${req.names.slice(0, 4).join(", ")}…` : req.names.join(", ");
  const answer = await askOnce("sounds", () => ask(t("consent.soundsBody", { what: `${names} (${t("consent.about")} ${formatSize(mb)})`, hosts: req.host }), t("consent.soundsNote")));
  if (answer !== null) saveSettings({ instrumentSounds: answer ? "allow" : "deny" });
  return answer === true;
}

/** A playlist with entries on the web. Asked for each playlist rather than remembered: the
 *  addresses differ every time, and what they cost is a request that names the file asked for. */
export async function requestRemoteMedia(hosts: string[]): Promise<boolean> {
  const answer = await ask(t("consent.mediaBody", { hosts: hosts.join(", ") }), t("consent.mediaNote"));
  return answer === true;
}

/** A Power BI report going online: its web pictures or a link, asked for each report as the sites differ
 *  from one file to the next; or the list of places for its maps, downloaded once and kept. */
export async function requestReportAccess(what: "images" | "places" | "link", hosts: string[], sizeMb?: number): Promise<boolean> {
  const at = { hosts: hosts.join(", ") };
  if (what === "places") return (await ask(t("consent.reportPlacesBody", { ...at, size: formatSize(sizeMb) }), t("consent.reportPlacesNote"))) === true;
  return (await ask(t(what === "images" ? "consent.reportImagesBody" : "consent.reportLinkBody", at), t("consent.reportNote"))) === true;
}

/** Answers per document and site, until the app closes: switching views must not ask again.
 *  A question still open is shared, so two views of one document never stack two dialogs. */
const pictureAnswers = new Map<string, Promise<boolean | null>>();

/** Web pictures in a document (Markdown, AsciiDoc, HTML). Setting first; on "ask", one question
 *  for the sites not answered yet for this document. Closing the dialog leaves them unloaded. */
export async function requestWebPictures(hosts: string[], doc: string): Promise<boolean> {
  const choice = getSettings().webPictures;
  if (choice === "allow") return true;
  if (choice === "deny") return false;
  const key = (h: string) => `${doc}\n${h}`;
  const open = hosts.filter((h) => !pictureAnswers.has(key(h)));
  if (open.length) {
    const asked = ask(t("consent.picturesBody", { hosts: open.join(", ") }), t("consent.picturesNote"));
    for (const h of open) pictureAnswers.set(key(h), asked);
    // Closed without an answer: forget it, so the next view asks again.
    void asked.then((a) => { if (a === null) for (const h of open) pictureAnswers.delete(key(h)); });
  }
  const answers = await Promise.all(hosts.map((h) => pictureAnswers.get(key(h))));
  return answers.every((a) => a === true);
}

/** A remembered question still on screen is shared: a second map opened meanwhile must not stack a second dialog. */
const pending = new Map<string, Promise<boolean | null>>();
function askOnce(key: string, show: () => Promise<boolean | null>): Promise<boolean | null> {
  let asked = pending.get(key);
  if (!asked) {
    asked = show().finally(() => pending.delete(key));
    pending.set(key, asked);
  }
  return asked;
}

/** Show the dialog; true = allow, false = don't allow, null = closed without answering. */
function ask(body: string, note: string): Promise<boolean | null> {
  return new Promise((resolve) => {
    const returnFocus = document.activeElement as HTMLElement | null;
    const back = document.createElement("div");
    back.className = "modal";
    const card = document.createElement("div");
    card.className = "modal-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", "consent-title");

    const title = document.createElement("h2");
    title.className = "modal-title";
    title.id = "consent-title";
    title.textContent = t("consent.title");
    const bodyEl = document.createElement("p");
    bodyEl.textContent = body;
    const noteEl = document.createElement("p");
    noteEl.className = "modal-hint";
    noteEl.textContent = note;

    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const no = document.createElement("button");
    no.type = "button";
    no.className = "btn";
    no.textContent = t("consent.deny");
    const yes = document.createElement("button");
    yes.type = "button";
    yes.className = "btn btn-primary";
    yes.textContent = t("consent.allow");
    actions.append(no, yes);
    card.append(title, bodyEl, noteEl, actions);
    back.appendChild(card);

    const finish = (answer: boolean | null) => {
      back.remove();
      document.removeEventListener("keydown", onKey, true);
      returnFocus?.focus();
      resolve(answer);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish(null);
      } else if (e.key === "Tab") {
        // Keep focus on the two buttons while the dialog is up.
        e.preventDefault();
        (document.activeElement === yes ? no : yes).focus();
      }
    };
    no.addEventListener("click", () => finish(false));
    yes.addEventListener("click", () => finish(true));
    back.addEventListener("click", (e) => {
      if (e.target === back) finish(null);
    });
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(back);
    yes.focus();
  });
}
