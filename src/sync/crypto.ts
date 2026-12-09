/** Шифрование записей для сервера: AES-GCM 256, ключ из пароля (PBKDF2-SHA-256). Сервер видит только шифротекст. */
import { b64, deriveKey, unb64 } from '../lib/backup';

export const KDF_ITER = 310_000;
const CHECK = 'finance-sync-v1';

export const keyFromPassword = (password: string, salt: Uint8Array, iter = KDF_ITER) => deriveKey(password, salt, iter);

export async function encryptJson(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value)));
  return `${b64(iv)}.${b64(c)}`;
}

export async function decryptJson<T = unknown>(key: CryptoKey, text: string): Promise<T> {
  const [iv, c] = text.split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) as BufferSource }, key, unb64(c) as BufferSource);
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

/** Хранилище на сервере: соль и проверочная строка — чтобы на новом устройстве понять, что пароль верный */
export interface Vault { salt: string; iter: number; check: string }

export async function createVault(password: string): Promise<{ vault: Vault; key: CryptoKey }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await keyFromPassword(password, salt);
  return { vault: { salt: b64(salt), iter: KDF_ITER, check: await encryptJson(key, CHECK) }, key };
}

export class WrongSyncPassword extends Error {}

export async function openVault(password: string, v: Vault): Promise<CryptoKey> {
  const key = await keyFromPassword(password, unb64(v.salt), v.iter);
  try {
    if ((await decryptJson(key, v.check)) === CHECK) return key;
  } catch { /* неверный ключ */ }
  throw new WrongSyncPassword('Неверный пароль шифрования');
}

/** Отпечаток записи (cyrb53): изменилась ли она с прошлой отправки */
export function fingerprint(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + ':' + s.length;
}
