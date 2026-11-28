/**
 * 端到端加密工具。
 *
 * - 密钥在浏览器随机生成，只写入链接的 # 片段；
 * - # 片段不会随 HTTP 请求发送，服务端永远拿不到密钥；
 * - 使用 AES-256-GCM，密文格式为 base64url(iv + ciphertext + tag)。
 */

const KEY_BYTES = 32;
const IV_BYTES = 12;

/** 当前环境是否支持 Web Crypto（需要 HTTPS 或 localhost）。 */
export const encryptionAvailable = Boolean(globalThis.crypto?.subtle);

/** 生成 256 位随机密钥。 */
export function generateKey() {
  if (!encryptionAvailable) {
    throw new Error('当前环境不支持 Web Crypto');
  }
  return globalThis.crypto.getRandomValues(new Uint8Array(KEY_BYTES));
}

/** 密钥 → 可放进 URL 的 base64url 字符串。 */
export function keyToToken(key) {
  return bytesToBase64Url(key);
}

/** URL 中的字符串 → 密钥字节。 */
export function tokenToKey(token) {
  const key = base64UrlToBytes(token);
  if (key.length !== KEY_BYTES) {
    throw new Error('密钥格式不正确');
  }
  return key;
}

/**
 * 加密文本。
 * @param {string} text 明文
 * @param {Uint8Array} keyBytes 32 字节密钥
 * @returns {Promise<string>} base64url 密文
 */
export async function encryptText(text, keyBytes) {
  const key = await importKey(keyBytes, 'encrypt');
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const encrypted = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, tagLength: 128 },
      key,
      new TextEncoder().encode(text)
    )
  );

  const payload = new Uint8Array(iv.length + encrypted.length);
  payload.set(iv, 0);
  payload.set(encrypted, iv.length);

  return bytesToBase64Url(payload);
}

/**
 * 解密文本，密钥错误或密文被篡改时会抛错。
 * @param {string} token base64url 密文
 * @param {Uint8Array} keyBytes 32 字节密钥
 * @returns {Promise<string>} 明文
 */
export async function decryptText(token, keyBytes) {
  const payload = base64UrlToBytes(token);
  if (payload.length <= IV_BYTES) {
    throw new Error('密文格式不正确');
  }

  const iv = payload.slice(0, IV_BYTES);
  const data = payload.slice(IV_BYTES);
  const key = await importKey(keyBytes, 'decrypt');
  const plain = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, tagLength: 128 },
    key,
    data
  );

  return new TextDecoder().decode(plain);
}

/* ------------------------------------------------------------------ *
 * 编码辅助
 * ------------------------------------------------------------------ */

function importKey(keyBytes, usage) {
  return globalThis.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-GCM' },
    false,
    [usage]
  );
}

function bytesToBase64Url(bytes) {
  let binary = '';
  const chunkSize = 0x8000;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToBytes(token) {
  const normalized = String(token).replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}
