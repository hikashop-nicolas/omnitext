import { describe, expect, it } from "vitest";
import type { PageObject } from "craftbridge/pdf";
import { darkenPixels, pictureBoxes } from "./pdfcraft-dark";

const pixels = (...rgb: [number, number, number][]) => new Uint8ClampedArray(rgb.flatMap((c) => [...c, 255]));
const hue = (r: number, g: number, b: number) => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

describe("dark PDF pages", () => {
  it("turns white paper dark grey and black text light grey", () => {
    const px = pixels([255, 255, 255], [0, 0, 0]);
    darkenPixels(px, 2, 1);
    expect([...px]).toEqual([0x1c, 0x1c, 0x1e, 255, 0xe6, 0xe6, 0xe6, 255]);
  });

  it("keeps a colour's hue: saturated red stays red, dark blue turns light blue", () => {
    const px = pixels([220, 20, 30], [0, 0, 128]);
    darkenPixels(px, 2, 1);
    const [r, g, b, , r2, g2, b2] = [...px];
    expect(Math.abs(hue(r!, g!, b!) - hue(220, 20, 30))).toBeLessThan(2);
    expect(r).toBeGreaterThan(150);
    expect(Math.abs(hue(r2!, g2!, b2!) - 240)).toBeLessThan(1);
    expect(r2! + g2! + b2!).toBeGreaterThan(400); // light now, readable on the dark page
  });

  it("darkens a bright yellow highlight, so light text on it stays readable", () => {
    const px = pixels([255, 255, 0]);
    darkenPixels(px, 1, 1);
    const [r, g, b] = [...px];
    expect(r! + g! + b!).toBeLessThan(200);
    expect(r).toBe(g);
    expect(r!).toBeGreaterThan(b!);
  });

  it("leaves the pixels inside a picture's box as drawn", () => {
    const px = pixels(...Array.from({ length: 16 }, (): [number, number, number] => [255, 255, 255]));
    darkenPixels(px, 4, 4, [[1, 1, 3, 3]]);
    const white = (x: number, y: number) => px[(y * 4 + x) * 4] === 255;
    expect([white(1, 1), white(2, 2), white(2, 1)]).toEqual([true, true, true]);
    expect([white(0, 0), white(3, 1), white(1, 3), white(0, 2)]).toEqual([false, false, false, false]);
    expect(px[3]).toBe(255); // alpha untouched
  });

  it("places pictures in pixels, and darkens a full-page scan", () => {
    const obj = (view: [number, number, number, number]): PageObject => ({ kind: "image", index: 0, type: "image", text: null, view, style: null });
    const page = { w: 600, h: 800 };
    expect(pictureBoxes([obj([100, 200, 300, 400])], page, 2)).toEqual([[200, 400, 600, 800]]);
    expect(pictureBoxes([obj([300, 400, 100, 200])], page, 2, 50, 100)).toEqual([[150, 300, 550, 700]]);
    expect(pictureBoxes([obj([0, 0, 600, 800])], page, 2)).toEqual([]);
  });
});
