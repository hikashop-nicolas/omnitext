/** An engine fetched on first use was asked for with no connection: a reason to say so, rather
 *  than call the file unreadable. */
export function engineUnreachable(e: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return e instanceof TypeError && /^(Failed to fetch|NetworkError|Load failed)/i.test(e.message);
}
