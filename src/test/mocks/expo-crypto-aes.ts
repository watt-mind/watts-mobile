import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** The AES-GCM part of `expo-crypto`, on Node: IV (12 bytes), ciphertext, tag (16 bytes). */
export class AESEncryptionKey {
  constructor(readonly raw: Buffer) {}
  static async generate() {
    return new AESEncryptionKey(randomBytes(32));
  }
  static async import(value: string, encoding: 'hex' | 'base64') {
    return new AESEncryptionKey(Buffer.from(value, encoding));
  }
  async encoded(encoding: 'hex' | 'base64') {
    return this.raw.toString(encoding);
  }
}

export class AESSealedData {
  constructor(readonly raw: Buffer) {}
  /** Android takes no string here, although the types allow it. */
  static fromCombined(value: string | Uint8Array) {
    if (typeof value === 'string')
      throw new TypeError("Cannot convert '[string]' to a Kotlin type");
    return new AESSealedData(Buffer.from(value));
  }
  static fromParts(iv: string, ciphertextWithTag: string) {
    return new AESSealedData(
      Buffer.concat([Buffer.from(iv, 'base64'), Buffer.from(ciphertextWithTag, 'base64')]),
    );
  }
  async combined(encoding: 'base64') {
    return this.raw.toString(encoding);
  }
}

export async function aesEncryptAsync(plaintext: Uint8Array, key: AESEncryptionKey) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key.raw, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return new AESSealedData(Buffer.concat([iv, ciphertext, cipher.getAuthTag()]));
}

export async function aesDecryptAsync({ raw }: AESSealedData, key: AESEncryptionKey) {
  const decipher = createDecipheriv('aes-256-gcm', key.raw, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(-16));
  return new Uint8Array(Buffer.concat([decipher.update(raw.subarray(12, -16)), decipher.final()]));
}
