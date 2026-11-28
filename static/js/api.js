/**
 * 与 dove 服务端通信的极简封装。
 * 统一处理超时、HTTP 错误与 JSON 解析。
 */

const DEFAULT_TIMEOUT = 10_000;

/**
 * @param {string} url
 * @param {RequestInit & { timeout?: number }} [options]
 * @returns {Promise<{ code: number, data: any }>}
 */
async function request(url, options = {}) {
  const { timeout = DEFAULT_TIMEOUT, headers, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      ...rest,
      headers: { Accept: 'application/json', ...headers },
      signal: controller.signal,
    });

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok && !payload) {
      throw new Error(`请求失败（${response.status}）`);
    }

    return payload ?? { code: 1, data: '服务返回了空响应' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 创建一封信。
 * @param {string} content
 * @param {number} [ttl] 有效期（秒）
 */
export function createLetter(content, ttl = 86_400) {
  return request('/w', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json;charset=utf-8' },
    body: JSON.stringify({ data: content, ttl }),
  });
}

/**
 * 读取并销毁一封信。
 * @param {string} id
 */
export function readLetter(id) {
  return request(`/r?id=${encodeURIComponent(id)}`);
}
