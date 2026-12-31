export interface EncryptedBlob {
  v: number;
  salt: string;
  iv: string;
  ct: string;
}

export interface GlossaryEntry {
  src: string;
  dst: string;
  info?: string;
}

export interface ChapterSummary {
  index: number;
  title: string;
  title_raw: string;
  translated: boolean;
}

export interface NovelSection {
  title: string;
  start?: number;
  end?: number;
}

export interface NovelSummary {
  id: string;
  slug: string;
  title: string;
  title_raw: string;
  author: string;
  source_url?: string;
  description: string;
  updated_at: string;
  glossary: GlossaryEntry[];
  sections?: NovelSection[];
  chapters: ChapterSummary[];
}

export interface NovelIndex {
  novels: NovelSummary[];
}

export interface ChapterContent {
  index: number;
  title: string;
  title_raw: string;
  source_url: string;
  body: string;
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function deriveKey(password: string, saltB64: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  const saltBytes = b64ToBytes(saltB64);
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: 150000,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    true,
    ["decrypt"]
  );
}

export async function exportKeyJwk(key: CryptoKey): Promise<JsonWebKey> {
  return crypto.subtle.exportKey("jwk", key);
}

export async function importKeyJwk(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
}

export async function decryptBlob<T>(blob: EncryptedBlob, key: CryptoKey): Promise<T> {
  const iv = b64ToBytes(blob.iv);
  const ct = b64ToBytes(blob.ct);
  const plainBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv.buffer as ArrayBuffer },
    key,
    ct.buffer as ArrayBuffer
  );
  const text = new TextDecoder().decode(plainBuf);
  return JSON.parse(text) as T;
}
