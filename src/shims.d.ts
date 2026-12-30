// Side-effect CSS imports (Vite injects these at build time).
declare module "*.css";

// Vite build flags (tsconfig types has vitest/globals, not vite/client).
interface ImportMetaEnv {
  readonly PROD: boolean;
  readonly DEV: boolean;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// Whether this build has the Portable Markdown engine (scripts/build-pmd.sh).
declare const __PMD_ENGINE__: boolean;

// Vite "?url" imports return the asset URL as a string.
declare module "*?url" {
  const url: string;
  export default url;
}

// The "ini" package ships no TypeScript types; declare the bits we use.
declare module "ini" {
  export function parse(text: string): Record<string, unknown>;
  export function decode(text: string): Record<string, unknown>;
  export function stringify(obj: unknown, opts?: unknown): string;
  export function encode(obj: unknown, opts?: unknown): string;
}

// "geojs" ships no TypeScript types and is a large UMD bundle; type it loosely.
declare module "geojs" {
  const geo: any;
  export default geo;
}

// "topojson-client" / "wellknown" ship no types; declare the bits we use.
declare module "topojson-client" {
  export function feature(topology: unknown, object: unknown): unknown;
}
declare module "wellknown" {
  export function parse(wkt: string): unknown;
  export function stringify(geometry: unknown): string;
}

// "notebookjs" ships no TypeScript types; declare the bits we use.
declare module "notebookjs" {
  interface RenderedNotebook {
    render(): HTMLElement;
  }
  export const nb: {
    parse(json: unknown): RenderedNotebook;
    markdown: (src: string) => string;
    highlighter: (text: string, pre: HTMLElement, code: HTMLElement, lang?: string) => string;
    sanitizer: (html: string) => string;
    ansi: (text: string) => string;
  };
}

// "utif" (UTIF.js) ships no TypeScript types; declare the bits we use.
declare module "utif" {
  interface IFD {
    width: number;
    height: number;
    [key: string]: unknown;
  }
  const UTIF: {
    decode(buffer: ArrayBuffer | Uint8Array): IFD[];
    decodeImage(buffer: ArrayBuffer | Uint8Array, ifd: IFD): void;
    toRGBA8(ifd: IFD): Uint8Array;
  };
  export default UTIF;
}

// "dxf-viewer" ships no TypeScript types; declare the bits we use.
declare module "dxf-viewer" {
  export class DxfViewer {
    constructor(domElement: HTMLElement, options?: Record<string, unknown>);
    Load(opts: {
      url: string;
      fonts?: unknown;
      progressCbk?: unknown;
      workerFactory?: unknown;
    }): Promise<void>;
    GetLayers?(): unknown[];
    SetSize(w: number, h: number): void;
    Clear(): void;
    Destroy(): void;
  }
}

// "dicom-parser" ships no TypeScript types; type it loosely.
declare module "dicom-parser" {
  const dicomParser: {
    parseDicom(byteArray: Uint8Array): {
      byteArray: Uint8Array;
      elements: Record<string, { dataOffset: number; length: number; encapsulatedPixelData?: boolean }>;
      uint16(tag: string): number | undefined;
      string(tag: string): string | undefined;
      intString(tag: string, index?: number): number | undefined;
      floatString(tag: string, index?: number): number | undefined;
    };
  };
  export default dicomParser;
}

// "foliate-js/view.js" registers the <foliate-view> custom element as a side effect and
// ships no types; makeBook parses a file into foliate's book object.
declare module "foliate-js/view.js" {
  export function makeBook(file: Blob): Promise<unknown>;
}

// "libheif-js/wasm-bundle" (WASM build of libheif) ships no types; typed loosely.
declare module "libheif-js/wasm-bundle" {
  const libheif: unknown;
  export default libheif;
}

// "xzwasm" and "bz2" ship no types. They decompress a lone .xz / .bz2, which libarchive
// cannot (see core/decompress-one.ts). xzwasm is UMD, so the export lands on the module or
// on its default depending on the bundler; both shapes are declared.
declare module "xzwasm" {
  type XzStream = new (source: ReadableStream<Uint8Array>) => ReadableStream<Uint8Array>;
  export const XzReadableStream: XzStream | undefined;
  const _default: { XzReadableStream?: XzStream } | undefined;
  export default _default;
}
declare module "bz2" {
  export function decompress(input: Uint8Array): Uint8Array;
  const _default: { decompress?: (input: Uint8Array) => Uint8Array } | undefined;
  export default _default;
}

// "latex.js" ships no TypeScript types; declare the bits we use.
declare module "latex.js" {
  export class HtmlGenerator {
    constructor(options?: { hyphenate?: boolean; [k: string]: unknown });
  }
  export interface LatexResult {
    domFragment(): DocumentFragment;
    htmlDocument(baseURL?: string): Document;
  }
  export function parse(latex: string, options: { generator: HtmlGenerator }): LatexResult;
}

// The F-Droid recipe checker, shared by the pre-commit hook in the fdroiddata clone.
declare module "*/check-recipe.mjs" {
  export function checkRecipe(text: string): string[];
  export function codeFor(versionName: string): number;
}

// The service worker generator and its per-file decisions (src/sw.test.ts).
declare module "*/sw-lib.mjs" {
  export function classify(path: string): "skip" | "lazy" | "precache";
  export function canCarry(url: string, oldHashes: Record<string, string> | null, newHashes: Record<string, string>): boolean;
  export function wantsLanguage(url: string, languages: readonly string[]): boolean;
}
// The website's format pages, whose names the formats catalogue must find (src/ui/formats-catalogue.test.ts).
declare module "*/format-pages.data.mjs" {
  export const PAGES: { id: string; name: string; formats?: string[] }[];
}
declare module "*/gen-sw.mjs" {
  export function generateSw(dist: string): { files: string[]; lazy: string[]; hashes: Record<string, string>; version: string; core: string[] };
}

// tikzkit ships plain JS; only the call Omnitext makes is typed.
declare module "@gezhi-io/tikzkit" {
  export interface TikzDiagnostic {
    severity: "error" | "warning" | "info";
    message: string;
  }
  export function tikzToSvgAsync(
    source: string,
    options?: { fontUrlPrefix?: string; idPrefix?: string },
  ): Promise<{ svg: string; diagnostics: TikzDiagnostic[] }>;
}
