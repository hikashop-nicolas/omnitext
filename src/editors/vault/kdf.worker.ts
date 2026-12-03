import { argon2, type Argon2Task } from "vaultkit";

// Turns the password into a key off the main thread: it takes seconds on purpose.
self.onmessage = (e: MessageEvent<Argon2Task>) => {
  argon2(e.data).then((key) => self.postMessage({ key }), () => self.postMessage({ failed: true }));
};
