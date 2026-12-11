// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const asked: string[][] = [];
let answer = true;
vi.mock("../remote-consent", () => ({
  requestWebPictures: vi.fn(async (hosts: string[]) => {
    asked.push(hosts);
    return answer;
  }),
}));

const { heldAddress, heldPictureProxy, holdHtmlPictures, realAddress, restoreHeldAddresses, holdWebPictures, releaseWebPictures, markdownPictureHosts, pictureGate, showWithWebPictures, webPictureHosts } =
  await import("./web-pictures");

function frag(html: string): DocumentFragment {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  return tpl.content;
}

beforeEach(() => {
  asked.length = 0;
  answer = true;
});

describe("web pictures", () => {
  const HTML =
    '<img src="https://a.test/x.png" alt="X"><img src="local.png"><img src="data:image/png;base64,AA==">' +
    '<img srcset="//b.test/s.png 2x, local@1x.png 1x">' +
    '<video poster="https://c.test/p.jpg" src="https://media.test/v.mp4"></video>' +
    '<p style="background:url(\'https://d.test/bg.png\')">t</p><a href="https://link.test/">l</a>';

  it("finds the sites pictures load from, not players, links or local files", () => {
    expect(webPictureHosts(frag(HTML))).toEqual(["a.test", "b.test", "c.test", "d.test"]);
  });

  it("holds them off the tree and puts them back", () => {
    const f = frag(HTML);
    expect(holdWebPictures(f)).toEqual(["a.test", "b.test", "c.test", "d.test"]);
    const box = document.createElement("div");
    box.append(f);
    expect(box.innerHTML).not.toMatch(/ (src|srcset|poster|style)="[^"]*\/\/(a|b|c|d)\.test/);
    expect(box.querySelector("img")!.getAttribute("alt")).toBe("X");
    expect(box.querySelectorAll("img")[1].getAttribute("src")).toBe("local.png");
    expect(box.querySelector("video")!.getAttribute("src")).toBe("https://media.test/v.mp4");
    releaseWebPictures(box);
    expect(box.querySelector("img")!.getAttribute("src")).toBe("https://a.test/x.png");
    expect(box.querySelectorAll("img")[3].getAttribute("srcset")).toBe("//b.test/s.png 2x, local@1x.png 1x");
    expect(box.querySelector("video")!.getAttribute("poster")).toBe("https://c.test/p.jpg");
    expect(box.querySelector("p")!.getAttribute("style")).toContain("d.test");
    expect(box.querySelector(".ot-held-picture")).toBeNull();
  });

  it("shows a tree and loads its pictures only once allowed", async () => {
    const box = document.createElement("div");
    answer = false;
    showWithWebPictures(frag('<img src="https://a.test/x.png">'), box, "doc.md");
    await Promise.resolve();
    expect(asked).toEqual([["a.test"]]);
    expect(box.querySelector("img")!.hasAttribute("src")).toBe(false);

    const box2 = document.createElement("div");
    answer = true;
    showWithWebPictures(frag('<img src="https://a.test/x.png">'), box2, "doc.md");
    await new Promise((r) => setTimeout(r, 0));
    expect(box2.querySelector("img")!.getAttribute("src")).toBe("https://a.test/x.png");
  });

  it("asks nothing for a document without web pictures", () => {
    showWithWebPictures(frag('<img src="local.png"><a href="https://x.test">x</a>'), document.createElement("div"), "d");
    expect(asked).toEqual([]);
  });

  it("reads the picture sites of a Markdown text", () => {
    const md = "![a](https://a.test/x.png) ![b](<//b.test/y.png>) ![c](local.png)\n<img src='https://c.test/z.gif'>\n[link](https://l.test)";
    expect(markdownPictureHosts(md)).toEqual(["a.test", "b.test", "c.test"]);
  });

  it("gate asks once for every site of the text, then for new ones", async () => {
    const gate = pictureGate("![a](https://a.test/1.png) ![b](https://b.test/2.png)", "d.md");
    expect(await gate("local.png")).toBe(true);
    expect(await gate("https://a.test/1.png")).toBe(true);
    expect(await gate("https://b.test/2.png")).toBe(true);
    expect(await gate("https://n.test/3.png")).toBe(true);
    expect(asked).toEqual([["a.test", "b.test"], ["n.test"]]);
  });

  it("Rich proxy answers at once, then swaps the picture in once allowed", async () => {
    const root = document.createElement("div");
    const proxy = heldPictureProxy("![a](https://a.test/1.png)", "r.md", () => root);
    expect(proxy("local.png")).toBe("local.png");
    const held = proxy("https://a.test/1.png");
    expect(held).toMatch(/^data:image\/svg\+xml,.*#ot-held=/);
    root.innerHTML = `<img src="${held}">`;
    await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelector("img")!.getAttribute("src")).toBe("https://a.test/1.png");
    expect(proxy("https://a.test/2.png")).toBe("https://a.test/2.png");
  });

  it("Rich proxy keeps the placeholder when refused", async () => {
    answer = false;
    const root = document.createElement("div");
    const proxy = heldPictureProxy("", "r2.md", () => root);
    const held = proxy("https://a.test/1.png");
    root.innerHTML = `<img src="${held}">`;
    await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelector("img")!.getAttribute("src")).toBe(held);
  });

  it("HTML for Quill: placeholders carry the address, and saving puts it back", () => {
    const url = "https://a.test/p.png?x=1&y=2";
    const { html, hosts } = holdHtmlPictures(`<p>t<img src="${url}" alt="a"><img src="local.png"></p>`);
    expect(hosts).toEqual(["a.test"]);
    expect(html).not.toContain("a.test/p.png");
    expect(html).toContain('src="local.png"');
    expect(realAddress(heldAddress(url))).toBe(url);
    expect(realAddress("local.png")).toBeNull();
    // the attribute was serialized with &amp;, and comes back the same way
    expect(restoreHeldAddresses(html)).toContain('src="https://a.test/p.png?x=1&amp;y=2"');
    expect(holdHtmlPictures("<p>no pictures</p>")).toEqual({ html: "<p>no pictures</p>", hosts: [] });
  });

  it("holds web addresses in a <style> and gives them back", () => {
    const css = '@import url("https://f.test/a.css"); h1 { background: url(https://g.test/b.png) } p { color: red }';
    const f = frag(`<style>${css}</style><style>em { color: blue }</style>`);
    expect(holdWebPictures(f)).toEqual(["f.test", "g.test"]);
    const box = document.createElement("div");
    box.append(f);
    const [held, plain] = Array.from(box.querySelectorAll("style"));
    expect(held.textContent).not.toMatch(/f\.test|g\.test/);
    expect(held.textContent).toContain("p { color: red }");
    expect(plain.textContent).toBe("em { color: blue }");
    releaseWebPictures(box);
    expect(held.textContent).toBe(css);
  });
});
