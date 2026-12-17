import type { ArchiveLock } from "./sevenzip";

/** The password of each archive unlocked this session, by its Blob: Back to it does not ask again. */
export const archiveLocks = new WeakMap<Blob, ArchiveLock>();
