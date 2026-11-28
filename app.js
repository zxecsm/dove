import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import compression from 'compression';
import express from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number.parseInt(process.env.PORT ?? '8686', 10);
const HOST = process.env.HOST || '0.0.0.0';
const STATIC_DIR = path.join(__dirname, 'static');
const MAX_CONTENT_CHARS = 5_000_000;
const MAX_AGE_SECONDS = 60 * 60 * 24;
const ID_PATTERN = /^[a-f0-9]{32}$/;

/* 信件有效期：1 分钟 ~ 30 天，默认 1 天 */
const DEFAULT_TTL_SECONDS = 24 * 60 * 60;
const MIN_TTL_SECONDS = 60;
const MAX_TTL_SECONDS = 30 * 24 * 60 * 60;
const SWEEP_INTERVAL_MS = 60 * 1000;

/* ------------------------------------------------------------------ *
 * 数据目录
 * ------------------------------------------------------------------ */

const dataDir = await resolveDataDir();
const storeDir = path.join(dataDir, 'data');
await fsp.mkdir(storeDir, { recursive: true });
await cleanupStore();

/**
 * 依次尝试环境变量、Docker 约定目录、项目本地目录，
 * 返回第一个可写的数据目录。
 */
async function resolveDataDir() {
  const candidates = [
    process.env.DATA_DIR,
    fs.existsSync('/home/dove') ? '/home/dove' : null,
    path.join(__dirname, 'data'),
  ].filter(Boolean);

  for (const dir of candidates) {
    try {
      await fsp.mkdir(dir, { recursive: true });
      await fsp.access(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // 换下一个候选目录
    }
  }

  throw new Error('找不到可写的数据目录，请通过 DATA_DIR 环境变量指定');
}

/* ------------------------------------------------------------------ *
 * 应用
 * ------------------------------------------------------------------ */

const app = express();
app.disable('x-powered-by');

app.use(compression({ threshold: 1024 }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'"
  );
  next();
});

// 信件接口与健康检查禁止任何缓存，避免内容残留在浏览器或代理中。
app.use(['/w', '/r', '/healthz'], (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.use(express.json({ limit: '5mb' }));
app.use(
  express.urlencoded({
    extended: false,
    limit: '5mb',
    parameterLimit: 1_000_000,
  })
);

/* ------------------------------------------------------------------ *
 * 接口
 * ------------------------------------------------------------------ */

/**
 * 创建信件。
 * 服务端只接收客户端加密后的密文，永远不接触明文与密钥。
 * body: { data: string, ttl?: number }
 * 返回: { code: 0, data: id, expiresAt }
 */
app.post('/w', async (req, res) => {
  const ciphertext = req.body?.data;

  if (typeof ciphertext !== 'string' || ciphertext === '') {
    return res.status(400).json({ code: 1, data: '信件内容不能为空' });
  }

  if (ciphertext.length > MAX_CONTENT_CHARS) {
    return res.status(413).json({ code: 1, data: '信件内容过大' });
  }

  const ttl = normalizeTtl(req.body?.ttl);
  const expiresAt = Date.now() + ttl * 1000;
  const id = crypto.randomBytes(16).toString('hex');

  const record = JSON.stringify({ v: 2, data: ciphertext, expiresAt });
  await writeAtomic(path.join(storeDir, id), record);

  res.json({ code: 0, data: id, expiresAt, ttl });
});

/**
 * 取出密文并立即销毁。解密只发生在持有密钥的浏览器里。
 * query: id
 * 返回: { code: 0, data: 密文, expiresAt } | { code: 1, data: 提示 }
 */
app.get('/r', async (req, res) => {
  const id = typeof req.query.id === 'string' ? req.query.id : '';

  if (!ID_PATTERN.test(id)) {
    return res.json({ code: 1, data: '信件已销毁' });
  }

  const file = path.join(storeDir, id);
  const claimed = `${file}.claim`;

  // 先原子重命名「认领」文件，避免并发请求同时读到同一封信。
  try {
    await fsp.rename(file, claimed);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return res.json({ code: 1, data: '信件已销毁' });
    }
    throw error;
  }

  try {
    const record = parseRecord(await fsp.readFile(claimed, 'utf8'));

    if (!record) {
      return res.json({ code: 1, data: '信件无法读取' });
    }

    if (record.expiresAt && record.expiresAt <= Date.now()) {
      return res.json({ code: 1, data: '信件已过期' });
    }

    res.json({ code: 0, data: record.data, expiresAt: record.expiresAt ?? null });
  } finally {
    await fsp.rm(claimed, { force: true });
  }
});

/** 健康检查，方便容器编排与探活。 */
app.get('/healthz', (req, res) => {
  res.json({ status: 'ok', uptime: Math.round(process.uptime()) });
});

/* ------------------------------------------------------------------ *
 * 静态资源
 * ------------------------------------------------------------------ */

app.use(
  express.static(STATIC_DIR, {
    index: 'index.html',
    etag: true,
    lastModified: true,
    setHeaders(res, filePath) {
      if (/\.(?:css|js|webmanifest|html)$/.test(filePath)) {
        // 页面与脚本始终协商缓存，避免升级后拿到旧界面。
        res.setHeader('Cache-Control', 'no-cache');
        return;
      }
      res.setHeader(
        'Cache-Control',
        `public, max-age=${MAX_AGE_SECONDS}, immutable`
      );
    },
  })
);

/* ------------------------------------------------------------------ *
 * 错误处理
 * ------------------------------------------------------------------ */

app.use((req, res) => {
  res.status(404).json({ code: 1, data: '页面不存在' });
});

app.use(async (error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  if (error.type === 'entity.too.large') {
    return res.status(413).json({ code: 1, data: '信件内容过大' });
  }

  if (error instanceof SyntaxError && 'body' in error) {
    return res.status(400).json({ code: 1, data: '请求格式错误' });
  }

  await logError(error);
  res.status(500).json({ code: 1, data: '操作失败' });
});

/* ------------------------------------------------------------------ *
 * 存储记录
 * ------------------------------------------------------------------ */

/**
 * 记录格式：{ v: 2, data: 客户端密文, expiresAt: 时间戳 }
 * 服务端不解密，拿不到密钥也就无法还原内容。
 */
function parseRecord(raw) {
  try {
    const record = JSON.parse(raw);
    if (
      record &&
      record.v === 2 &&
      typeof record.data === 'string' &&
      record.data !== ''
    ) {
      return record;
    }
  } catch {
    // 非法记录
  }
  return null;
}

function normalizeTtl(value) {
  const ttl = Number.parseInt(value, 10);
  if (!Number.isFinite(ttl)) return DEFAULT_TTL_SECONDS;
  return Math.min(Math.max(ttl, MIN_TTL_SECONDS), MAX_TTL_SECONDS);
}

/* ------------------------------------------------------------------ *
 * 过期清理
 * ------------------------------------------------------------------ */

/** 删除所有已过期的信件，由定时器每分钟触发一次。 */
async function sweepExpired() {
  const entries = await fsp.readdir(storeDir).catch(() => []);
  const now = Date.now();

  await Promise.all(
    entries.map(async (name) => {
      if (!ID_PATTERN.test(name)) return;

      const file = path.join(storeDir, name);
      try {
        const record = parseRecord(await fsp.readFile(file, 'utf8'));
        if (record?.expiresAt && record.expiresAt <= now) {
          await fsp.rm(file, { force: true });
        }
      } catch {
        // 文件可能刚被读取删除，忽略
      }
    })
  );
}

/* ------------------------------------------------------------------ *
 * 工具函数
 * ------------------------------------------------------------------ */

/** 先写临时文件再重命名，避免读到半截内容。 */
async function writeAtomic(target, content) {
  const temp = `${target}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    await fsp.writeFile(temp, content, { encoding: 'utf8', mode: 0o600 });
    await fsp.rename(temp, target);
  } catch (error) {
    await fsp.rm(temp, { force: true });
    throw error;
  }
}

async function logError(error) {
  const line = `[${new Date().toISOString()}] ${error?.stack || error}\n`;
  try {
    await fsp.appendFile(path.join(dataDir, 'err.log'), line);
  } catch {
    console.error(line);
  }
}

/** 清理上次进程异常退出遗留的临时文件。 */
async function cleanupStore() {
  const entries = await fsp.readdir(storeDir).catch(() => []);
  const stale = entries.filter(
    (name) => name.endsWith('.tmp') || name.endsWith('.claim')
  );
  await Promise.all(
    stale.map((name) => fsp.rm(path.join(storeDir, name), { force: true }))
  );
}

function getLocalAddresses() {
  const result = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family === 'IPv4' && !item.internal) {
        result.push(item.address);
      }
    }
  }
  return result;
}

/* ------------------------------------------------------------------ *
 * 启动
 * ------------------------------------------------------------------ */

await sweepExpired();
setInterval(() => {
  sweepExpired().catch(() => {});
}, SWEEP_INTERVAL_MS).unref();

const server = app.listen(PORT, HOST, () => {
  const suffix = PORT === 80 ? '' : `:${PORT}`;
  const urls = ['localhost', ...getLocalAddresses()].map(
    (host) => `http://${host}${suffix}`
  );

  console.log('🕊  dove 服务已启动');
  console.log(`   数据目录：${dataDir}`);
  console.log('   存储模式：端到端加密（服务端仅保存密文，无法解密）');
  console.log(`   访问地址：\n${urls.map((url) => `   - ${url}`).join('\n')}`);
});

function shutdown(signal) {
  console.log(`\n收到 ${signal}，正在关闭服务…`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
