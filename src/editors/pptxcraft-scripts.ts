import type { deckFontUrls } from "craftbridge/deck";

export type ScriptFace = Exclude<keyof typeof deckFontUrls, "latin">;

/** The faces the slide engine needs to draw `text`; `chinese`: its hanzi are Chinese rather than Japanese. */
export function scriptFaces(text: string, chinese: boolean): ScriptFace[] {
  const hanzi = /[㐀-䶿一-鿿豈-﫿]/.test(text);
  const want: ScriptFace[] = [];
  if (/[ᄀ-ᇿ㄰-㆏가-힯]/.test(text)) want.push("hangul");
  if (/[぀-ヿㇰ-ㇿｦ-ﾟ]/.test(text) || (hanzi && !chinese)) want.push("japanese");
  if (hanzi && chinese) want.push("hans");
  // Not U+FEFF, which is a byte order mark.
  if (/[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-ﻼ]/.test(text)) want.push("arabic");
  if (/[֐-׿יִ-ﭏ]/.test(text)) want.push("hebrew");
  if (/[฀-๿]/.test(text)) want.push("thai");
  return want;
}
