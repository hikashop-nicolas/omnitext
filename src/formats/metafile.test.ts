import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gzipSync } from "fflate";
import { metafileKind, sniffFormat } from "../core/sniff";
import { emfFormat, wmfFormat } from "./metafile";
import { metafileImpl, metafileToSvg, type ShownPicture } from "./metafile.impl";

const fixture = (name: string) => new Uint8Array(readFileSync(`src/formats/__fixtures__/metafile/${name}`));
const svgText = (p: ShownPicture) => new TextDecoder().decode(p.bytes);

describe("metafile sniffing", () => {
  it("tells placeable WMF, plain WMF and EMF apart by their headers", () => {
    expect(metafileKind(fixture("placeable.wmf"))).toBe("wmf");
    expect(metafileKind(fixture("plain.wmf"))).toBe("wmf");
    expect(metafileKind(fixture("cow.emf"))).toBe("emf");
    expect(sniffFormat(fixture("placeable.wmf"))).toBe("wmf");
    expect(sniffFormat(fixture("plain.wmf"))).toBe("wmf");
    expect(sniffFormat(fixture("cow.emf"))).toBe("emf");
  });

  it("does not take other bytes for a metafile", () => {
    expect(metafileKind(new Uint8Array(64))).toBeNull();
    expect(metafileKind(new Uint8Array([1, 0, 9, 0, 0, 2, ...new Array(20).fill(0)]))).toBeNull(); // unknown version
    const emfNoSig = fixture("cow.emf").slice();
    emfNoSig[40] = 0;
    expect(metafileKind(emfNoSig)).toBeNull();
  });

  it("registers the extensions and MIME types", () => {
    expect(wmfFormat.manifest.extensions).toEqual([".wmf", ".wmz"]);
    expect(emfFormat.manifest.extensions).toEqual([".emf", ".emz"]);
    expect(wmfFormat.manifest.mimeTypes).toContain("application/x-msmetafile");
    expect(emfFormat.manifest.mimeTypes).toContain("image/emf");
    expect(wmfFormat.manifest.nativeEditor).toBe("image");
  });
});

describe("metafile to SVG", () => {
  const aspect = (p: ShownPicture) => p.width / p.height;

  it("draws a placeable WMF at its header's aspect ratio", () => {
    const p = metafileToSvg(fixture("placeable.wmf"))!;
    expect(p.mime).toBe("image/svg+xml");
    expect(aspect(p)).toBeCloseTo(1974 / 1763, 2); // the placeable bounding box
    expect(Math.max(p.width, p.height)).toBe(1200);
    const svg = svgText(p);
    expect(svg).toMatch(new RegExp(`^<svg width="${p.width}" height="${p.height}" xmlns=`));
    expect(svg).not.toContain('preserveAspectRatio="none"');
    expect(svg).toContain(`<rect width="100%" height="100%" fill="#fff"/>`);
    expect(svg).toContain("<path");
  });

  it("draws a plain WMF and an EMF", () => {
    const plain = metafileToSvg(fixture("plain.wmf"))!;
    expect(aspect(plain)).toBeCloseTo(366 / 205, 2);
    const emf = metafileToSvg(fixture("cow.emf"))!;
    expect(aspect(emf)).toBeCloseTo((15313 - 9375) / (-15656 + 19250), 2); // rclFrame
    expect(svgText(emf)).toContain("<path");
  });

  it("unwraps a gzip-compressed .emz / .wmz", () => {
    const p = metafileToSvg(gzipSync(fixture("cow.emf")))!;
    expect(p.bytes).toEqual(metafileToSvg(fixture("cow.emf"))!.bytes);
  });

  it("gives nothing for bytes that are not a metafile, and keeps the original bytes to save", () => {
    expect(metafileToSvg(new Uint8Array([0x1f, 0x8b, 1, 2, 3]))).toBeNull();
    expect(metafileToSvg(new TextEncoder().encode("not a picture at all, just text"))).toBeNull();
    const bytes = fixture("cow.emf");
    const model = metafileImpl.parseBinary!(bytes).model;
    expect(metafileImpl.serializeBinary!(model)).toBe(bytes);
    expect((metafileImpl.toView!(model, "image") as ShownPicture).mime).toBe("image/svg+xml");
    expect(metafileImpl.toView!(model, "text")).toBeUndefined();
  });
});
