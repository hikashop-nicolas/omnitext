// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { codeLanguage, colourCodeBlocks } from "./code-colours";

function box(html: string): HTMLElement {
  const el = document.createElement("div");
  el.innerHTML = html;
  document.body.append(el);
  return el;
}

describe("code colours in previews", () => {
  it("reads the language from language-x or data-lang", () => {
    const el = box('<pre><code class="language-JS">x</code></pre><pre class="highlight"><code data-lang="java">y</code></pre>');
    expect(Array.from(el.querySelectorAll("code")).map(codeLanguage)).toEqual(["js", "java"]);
  });

  it("colours a named block and keeps its text", async () => {
    const el = box('<pre><code class="language-js">const a = "x"; // note</code></pre>');
    await colourCodeBlocks(el, document);
    const code = el.querySelector("code")!;
    expect(code.textContent).toBe('const a = "x"; // note');
    expect(code.querySelectorAll("span[class]").length).toBeGreaterThan(2);
    expect(document.getElementById("ot-code-light")).not.toBeNull();
  });

  it("keeps the elements inside a block, such as AsciiDoc callouts", async () => {
    const el = box('<pre class="highlight"><code class="language-java" data-lang="java">int a = 1; <i class="conum" data-value="1"></i><b>(1)</b>\nint b;</code></pre>');
    await colourCodeBlocks(el, document);
    const code = el.querySelector("code")!;
    expect(code.querySelector("i.conum")).not.toBeNull();
    expect(code.textContent).toBe("int a = 1; (1)\nint b;");
    expect(code.querySelector("span[class]")).not.toBeNull();
  });

  it("leaves unknown and unnamed blocks alone", async () => {
    const el = box('<pre><code class="language-nosuchlang">a b</code></pre><pre><code>c d</code></pre>');
    await colourCodeBlocks(el, document);
    expect(el.querySelectorAll("span").length).toBe(0);
  });
});
