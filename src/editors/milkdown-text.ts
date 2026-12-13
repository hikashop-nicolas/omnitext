// What the rich Markdown editor writes, made fit for other apps.

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
// an empty list item or checkbox: "- <br />", "1. <br />", "* [ ] <br />"
const EMPTY_ITEM = /^(\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)<br \/>\s*$/;

/**
 * The editor keeps each empty line as a "<br />" line, which other apps show or keep as
 * stray HTML. Drop those lines and the blank lines they leave, except inside code fences.
 */
export function dropEmptyLineMarkers(md: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of md.split("\n")) {
    const m = FENCE.exec(line);
    if (fence) {
      if (m && m[1]![0] === fence[0] && m[1]!.length >= fence.length && !line.slice(m[0].length).trim()) fence = null;
      out.push(line);
      continue;
    }
    if (m) fence = m[1]!;
    else if (line.trim() === "<br />") continue;
    else if (EMPTY_ITEM.test(line)) {
      out.push(line.replace(EMPTY_ITEM, "$1")); // the space after "[ ]" keeps it a checkbox
      continue;
    }
    else if (!line.trim() && out.length && !out[out.length - 1]!.trim()) continue;
    out.push(line);
  }
  while (out.length && !out[0]!.trim()) out.shift();
  return out.join("\n");
}
