// Draws TikZ pictures with tikzkit off the main thread: a big picture takes seconds.
import { tikzToSvgAsync } from "@gezhi-io/tikzkit";

export interface TikzRequest {
  id: number;
  source: string;
  idPrefix: string;
}
export interface TikzReply {
  id: number;
  svg: string;
}

self.onmessage = async (e: MessageEvent<TikzRequest>) => {
  const { id, source, idPrefix } = e.data;
  let svg = "";
  try {
    svg = (await tikzToSvgAsync(source, { fontUrlPrefix: "tikzkit/fonts/", idPrefix })).svg ?? "";
  } catch {
    // left boxed
  }
  self.postMessage({ id, svg } satisfies TikzReply);
};
