// @vitest-environment happy-dom
import { DomTextZoom, savedZoom } from "./text-zoom";

describe("text size for the DOM text editors", () => {
  beforeEach(() => localStorage.clear());

  function mount(): { wrap: HTMLElement; scroller: HTMLElement; zoom: DomTextZoom } {
    const wrap = document.createElement("div");
    const scroller = document.createElement("div");
    wrap.appendChild(scroller);
    document.body.appendChild(wrap);
    return { wrap, scroller, zoom: new DomTextZoom(wrap, scroller) };
  }

  it("starts from the size the code editor remembers", () => {
    localStorage.setItem("omnitext:codeZoom", "150");
    const { wrap, zoom } = mount();
    expect(wrap.style.getPropertyValue("--ot-zoom")).toBe("1.5");
    expect(zoom.bar.el.querySelector<HTMLInputElement>("input[type=range]")!.value).toBe("150");
    zoom.dispose();
  });

  it("follows the slider and remembers it once let go", () => {
    const { wrap, zoom } = mount();
    const range = zoom.bar.el.querySelector<HTMLInputElement>("input[type=range]")!;
    range.value = "200";
    range.dispatchEvent(new Event("input"));
    expect(wrap.style.getPropertyValue("--ot-zoom")).toBe("2");
    expect(zoom.bar.el.querySelector(".cm-statusbar-pct")!.textContent).toBe("200%");
    expect(savedZoom()).toBe(100);
    range.dispatchEvent(new Event("change"));
    expect(savedZoom()).toBe(200);
    zoom.dispose();
  });

  // happy-dom's WheelEvent drops ctrlKey, so a plain event carries the fields
  const wheel = (deltaY: number, ctrlKey: boolean): Event =>
    Object.assign(new Event("wheel", { cancelable: true }), { deltaY, ctrlKey, clientX: 0, clientY: 0 });

  it("grows with Ctrl+wheel and stays within 50 to 300 %", () => {
    const { wrap, scroller, zoom } = mount();
    scroller.dispatchEvent(wheel(-1000, true));
    expect(wrap.style.getPropertyValue("--ot-zoom")).toBe("3");
    expect(savedZoom()).toBe(300);
    scroller.dispatchEvent(wheel(100, false));
    expect(savedZoom()).toBe(300); // a plain wheel scrolls
    zoom.dispose();
  });

  it("brings the other open editors to the size once it is chosen", () => {
    const a = mount();
    const b = mount();
    const range = a.zoom.bar.el.querySelector<HTMLInputElement>("input[type=range]")!;
    range.value = "130";
    range.dispatchEvent(new Event("input"));
    expect(b.wrap.style.getPropertyValue("--ot-zoom")).toBe("1");
    range.dispatchEvent(new Event("change"));
    expect(b.wrap.style.getPropertyValue("--ot-zoom")).toBe("1.3");
    a.zoom.dispose();
    b.zoom.dispose();
  });
});
