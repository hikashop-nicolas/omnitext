import { t } from "../../i18n";

export interface PasswordAsk {
  title: string;
  /** A line above the field, such as the file's name. */
  message?: string;
  label?: string;
  ok?: string;
  /** The last password was not the right one. */
  wrong?: boolean;
  wrongText?: string;
}

let seq = 0;

/** The app's modal password prompt; null when it is cancelled. A plain field, so pasting works. */
export function askPassword(o: PasswordAsk): Promise<string | null> {
  return new Promise((resolve) => {
    const id = `ot-pw-${++seq}`;
    const returnFocus = document.activeElement as HTMLElement | null;
    const back = document.createElement("div");
    back.className = "modal";
    const card = document.createElement("form");
    card.className = "modal-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", `${id}-title`);

    const title = document.createElement("h2");
    title.className = "modal-title";
    title.id = `${id}-title`;
    title.textContent = o.title;
    card.append(title);
    if (o.message) {
      const p = document.createElement("p");
      p.className = "modal-hint";
      p.textContent = o.message;
      card.append(p);
    }
    const field = document.createElement("label");
    field.className = "modal-field";
    const label = document.createElement("span");
    label.textContent = o.label ?? t("lock.label");
    const input = document.createElement("input");
    input.type = "password";
    input.autocomplete = "off";
    input.spellcheck = false;
    field.append(label, input);
    const err = document.createElement("p");
    err.className = "modal-hint ot-pw-err";
    err.setAttribute("aria-live", "polite");
    err.textContent = o.wrong ? (o.wrongText ?? t("lock.wrong")) : "";
    err.hidden = !o.wrong;

    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn";
    cancel.textContent = t("app.cancel");
    const ok = document.createElement("button");
    ok.type = "submit";
    ok.className = "btn btn-primary";
    ok.textContent = o.ok ?? t("lock.open");
    actions.append(cancel, ok);
    card.append(field, err, actions);
    back.appendChild(card);

    const finish = (answer: string | null) => {
      back.remove();
      document.removeEventListener("keydown", onKey, true);
      returnFocus?.focus();
      resolve(answer);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      finish(null);
    };
    card.addEventListener("submit", (e) => {
      e.preventDefault();
      finish(input.value);
    });
    cancel.addEventListener("click", () => finish(null));
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(back);
    input.focus();
  });
}
