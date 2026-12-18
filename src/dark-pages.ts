// Dark document pages: one recolouring for every viewer. Each colour's HSL lightness is inverted with
// its hue and chroma kept (every channel moves by 1 - max - min), then the result is softened.

/** Where white paper and black ink land once softened: about #1c1c1e and #e6e6e6. */
export const SOFT = { lo: [0x1c, 0x1c, 0x1e], hi: 0xe6 } as const;

const FILTERS_ID = "ot-dark-filters";

/** The lightness flip of an opaque copy ("o") of the source, as SVG filter primitives; the result is "f". */
const flip = (from: string) => `
  <feColorMatrix in="${from}" values="0 1 0 0 0 0 0 1 0 0 1 0 0 0 0 0 0 0 1 0" result="gbr"/>
  <feColorMatrix in="${from}" values="0 0 1 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1 0" result="brg"/>
  <feBlend in="${from}" in2="gbr" mode="lighten" result="mx1"/><feBlend in="mx1" in2="brg" mode="lighten" result="mx"/>
  <feBlend in="${from}" in2="gbr" mode="darken" result="mn1"/><feBlend in="mn1" in2="brg" mode="darken" result="mn"/>
  <feColorMatrix in="mx" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 0 1" result="imx"/>
  <feColorMatrix in="mn" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 0 1" result="imn"/>
  <feComposite in="${from}" in2="imx" operator="arithmetic" k2="1" k3="1" result="a"/>
  <feComposite in="a" in2="imn" operator="arithmetic" k2="1" k3="1" k4="-1" result="f"/>`;

/** A per-channel line through the softened range, or its inverse. */
const soften = (from: string, inverse: boolean, result: string) => {
  const fn = (lo: number) => {
    const slope = (SOFT.hi - lo) / 255;
    const b = lo / 255;
    return inverse ? `type="linear" slope="${1 / slope}" intercept="${-b / slope}"` : `type="linear" slope="${slope}" intercept="${b}"`;
  };
  const [r, g, b] = SOFT.lo;
  return `<feComponentTransfer in="${from}" result="${result}"><feFuncR ${fn(r)}/><feFuncG ${fn(g)}/><feFuncB ${fn(b)}/></feComponentTransfer>`;
};

const OPAQUE = `<feColorMatrix in="SourceGraphic" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1" result="o"/>`;
const KEEP_ALPHA = (from: string) => `<feComposite in="${from}" in2="SourceGraphic" operator="in"/>`;
const filter = (id: string, body: string) =>
  `<filter id="${id}" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">${OPAQUE}${body}</filter>`;

/** Adds the dark-page CSS filters once: ot-dark-page (flip, soften), ot-dark-flip (pictures: flip
 *  back, so only softened) and ot-dark-undo (chrome inside a page, e.g. sheet headers: as it was). */
export function ensureDarkFilters(): void {
  if (typeof document === "undefined" || document.getElementById(FILTERS_ID)) return;
  const holder = document.createElement("div");
  holder.innerHTML = `<svg id="${FILTERS_ID}" aria-hidden="true" focusable="false" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden">
    ${filter("ot-dark-page", `${flip("o")}${soften("f", false, "s")}${KEEP_ALPHA("s")}`)}
    ${filter("ot-dark-flip", `${flip("o")}${KEEP_ALPHA("f")}`)}
    ${filter("ot-dark-undo", `${soften("o", true, "u")}${flip("u")}${KEEP_ALPHA("f")}`)}
  </svg>`;
  document.body.appendChild(holder.firstElementChild!);
}
