// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { settleNumberBoxes } from "./filerobot.impl";

it("hands the picture editor a number once it is typed, never an empty box", () => {
  vi.useFakeTimers();
  const host = document.createElement("div");
  host.innerHTML = '<div><input type="number" value="14"></div>';
  document.body.append(host);
  settleNumberBoxes(host);
  const box = host.querySelector("input")!, seen: string[] = [];
  host.firstElementChild!.addEventListener("input", () => seen.push(box.value));
  const type = (v: string): void => { box.value = v; box.dispatchEvent(new Event("input", { bubbles: true })); };
  box.focus();
  type("");
  vi.advanceTimersByTime(1000);
  type("6");
  type("60");
  expect(seen).toEqual([]);
  vi.advanceTimersByTime(1000);
  expect(seen).toEqual(["60"]);
  type("80");
  box.blur(); // leaving does not wait
  expect(seen).toEqual(["60", "80"]);
  box.focus();
  type("");
  box.blur();
  expect([box.value, seen.length]).toEqual(["80", 2]);
  vi.useRealTimers();
});
