// A question with two answers, in the app's modal style. Resolves "first", "second", or null
// when closed without answering (Escape, or a tap outside the card).

let seq = 0;

export function chooseBetween(title: string, body: string, first: string, second: string): Promise<"first" | "second" | null> {
  return new Promise((resolve) => {
    const returnFocus = document.activeElement as HTMLElement | null;
    const id = `choice-title-${++seq}`;
    const back = document.createElement("div");
    back.className = "modal choice-dialog";
    const card = document.createElement("div");
    card.className = "modal-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", id);
    const h = document.createElement("h2");
    h.className = "modal-title";
    h.id = id;
    h.textContent = title;
    const p = document.createElement("p");
    p.textContent = body;
    p.style.whiteSpace = "pre-line"; // a list in the body keeps its lines
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const a = document.createElement("button");
    a.type = "button";
    a.className = "btn btn-primary";
    a.textContent = first;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn";
    b.textContent = second;
    actions.append(b, a);
    card.append(h, p, actions);
    back.append(card);

    const finish = (answer: "first" | "second" | null): void => {
      back.remove();
      document.removeEventListener("keydown", onKey, true);
      returnFocus?.focus?.();
      resolve(answer);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish(null);
      } else if (e.key === "Tab") {
        e.preventDefault();
        (document.activeElement === a ? b : a).focus();
      }
    };
    a.addEventListener("click", () => finish("first"));
    b.addEventListener("click", () => finish("second"));
    back.addEventListener("click", (e) => {
      if (e.target === back) finish(null);
    });
    document.addEventListener("keydown", onKey, true);
    document.body.append(back);
    a.focus();
  });
}
