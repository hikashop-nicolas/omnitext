// AES modes Web Crypto lacks, built on its AES-CBC: CBC without padding, and ECB.

const subtle = () => globalThis.crypto.subtle;
const asBuf = (b: Uint8Array): ArrayBuffer => b.slice().buffer as ArrayBuffer;

export const aesKey = (raw: Uint8Array): Promise<CryptoKey> => subtle().importKey("raw", asBuf(raw), "AES-CBC", false, ["encrypt", "decrypt"]);

/** CBC encryption of whole blocks, without the padding block Web Crypto adds. */
export async function cbcEncrypt(key: CryptoKey, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  if (data.length % 16) throw new Error("aes: not whole blocks");
  const out = new Uint8Array(await subtle().encrypt({ name: "AES-CBC", iv: asBuf(iv) }, key, asBuf(data)));
  return out.subarray(0, data.length);
}

/** CBC decryption of whole blocks that carry no padding: a padding block is made for them. */
export async function cbcDecrypt(key: CryptoKey, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  if (!data.length) return new Uint8Array(0);
  if (data.length % 16) throw new Error("aes: not whole blocks");
  const pad = new Uint8Array(await subtle().encrypt({ name: "AES-CBC", iv: asBuf(data.subarray(data.length - 16)) }, key, new ArrayBuffer(0)));
  const all = new Uint8Array(data.length + 16);
  all.set(data);
  all.set(pad, data.length);
  return new Uint8Array(await subtle().decrypt({ name: "AES-CBC", iv: asBuf(iv) }, key, asBuf(all)));
}

/** ECB decryption: CBC from a zero IV, then each block unchained from the ciphertext before it. */
export async function ecbDecrypt(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  const out = await cbcDecrypt(key, new Uint8Array(16), data);
  for (let i = 16; i < out.length; i++) out[i] = out[i]! ^ data[i - 16]!;
  return out;
}
