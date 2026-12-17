// What unlocking a password-protected file gives back.

export type LockProblem = "wrong" | "unsupported";

export class LockError extends Error {
  readonly code: LockProblem;
  constructor(code: LockProblem) {
    super(code === "wrong" ? "wrong password" : "unsupported encryption");
    this.code = code;
  }
}

export interface Unlocked {
  /** The file without its password. */
  bytes: Uint8Array;
  /** The edited file locked again with the same password. */
  relock(plain: Uint8Array): Promise<Uint8Array>;
}
