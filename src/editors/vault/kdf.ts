import { argon2, setArgon2 } from "vaultkit";

type Key = Awaited<ReturnType<typeof argon2>>;

let set = false;
export function useWorker(): void {
  if (set) return;
  set = true;
  setArgon2((task) => new Promise<Key>((resolve, reject) => {
    let w: Worker;
    try {
      w = new Worker(new URL("./kdf.worker.ts", import.meta.url), { type: "module" });
    } catch {
      argon2(task).then(resolve, reject);
      return;
    }
    // Ended at once, so its memory (the password's key among it) goes too.
    w.onmessage = (e: MessageEvent<{ key?: Key }>) => {
      w.terminate();
      if (e.data.key) resolve(e.data.key);
      else reject(new Error("key"));
    };
    w.onerror = () => {
      w.terminate();
      reject(new Error("key"));
    };
    w.postMessage(task);
  }));
}
