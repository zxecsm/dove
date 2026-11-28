import { createLetter, readLetter } from './api.js?v=3';
import {
  decryptText,
  encryptText,
  encryptionAvailable,
  generateKey,
  keyToToken,
  tokenToKey,
} from './crypto.js?v=3';
import {
  $,
  copyText,
  hide,
  initTheme,
  progress,
  show,
  toast,
} from './ui.js?v=3';

/* ------------------------------------------------------------------ *
 * 元素
 * ------------------------------------------------------------------ */

const els = {
  write: $('#write'),
  result: $('#result'),
  read: $('#read'),

  content: $('#content'),
  count: $('#count'),
  create: $('#create'),
  cryptoState: $('#cryptoState'),
  cryptoText: $('#cryptoText'),

  qr: $('#qr'),
  link: $('#link'),
  expire: $('#expireText'),
  copyLink: $('#copyLink'),
  download: $('#download'),
  new: $('#new'),

  envelope: $('#envelope'),
  envelopeTitle: $('#readTitle'),
  envelopeSub: $('#envelopeSub'),
  open: $('#open'),
  writeNew: $('#writeNew'),

  letter: $('#letter'),
  letterText: $('#letterText'),
  copyLetter: $('#copyLetter'),
  newAfterRead: $('#newAfterRead'),

  logo: $('#logo'),
};

const DEFAULT_TITLE = '飞鸽传书，阅后即焚';

/** 二维码库按需加载，首屏只加载必要脚本。 */
let qrModule;
function loadQrCode() {
  qrModule ??= import('./qr.js?v=3');
  return qrModule;
}

/* ------------------------------------------------------------------ *
 * 链接解析
 *
 * 链接格式：https://example.com/#<id>.<密钥>
 * id 用于定位文件，密钥只存在于 # 片段中，不会发送给服务器。
 * ------------------------------------------------------------------ */

function parseLetterLink() {
  const raw = window.location.hash.slice(1).trim();
  if (!raw) return null;

  const dot = raw.indexOf('.');
  const id = (dot === -1 ? raw : raw.slice(0, dot)).trim();
  const keyToken = dot === -1 ? '' : raw.slice(dot + 1).trim();

  let key = null;
  if (keyToken) {
    try {
      key = tokenToKey(keyToken);
    } catch {
      key = null;
    }
  }

  return { id, keyToken, key };
}

function hasLetterLink() {
  return Boolean(parseLetterLink());
}

/* ------------------------------------------------------------------ *
 * 视图切换
 * ------------------------------------------------------------------ */

function showWriteView() {
  hide(els.result);
  hide(els.read);
  show(els.write);
}

function resetEnvelope() {
  show(els.envelope);
  hide(els.letter);
  show(els.open);
  hide(els.writeNew);
  els.envelopeTitle.textContent = '你收到一封一次性信件';
  els.envelopeSub.textContent = '打开后立即销毁，无法再次查看';
}

function showReadFailure(title, sub) {
  els.envelopeTitle.textContent = title;
  els.envelopeSub.textContent = sub;
  hide(els.open);
  show(els.writeNew);
  toast(title, 'error');
}

function goHome() {
  if (hasLetterLink()) {
    history.replaceState(null, '', window.location.pathname);
  }
  resetEnvelope();
  showWriteView();
}

/* ------------------------------------------------------------------ *
 * 写信 / 生成二维码
 * ------------------------------------------------------------------ */

function updateCount() {
  els.count.textContent = String(els.content.value.length);
}

function setBusy(button, busy) {
  if (!button) return;
  button.disabled = busy;
  button.classList.toggle('is-loading', busy);
}

function errorMessage(error) {
  if (error?.name === 'AbortError') return '请求超时，请稍后再试';
  return error?.message || '网络异常，请稍后再试';
}

function selectedTtl() {
  const checked = document.querySelector('input[name="ttl"]:checked');
  return Number.parseInt(checked?.value, 10) || 86400;
}

const expiryFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function describeExpiry(expiresAt) {
  if (!expiresAt) return '到期自动销毁';
  return `有效期至 ${expiryFormatter.format(new Date(expiresAt))}，到期自动销毁`;
}

function updateCryptoState() {
  if (!els.cryptoState || !els.cryptoText) return;

  if (encryptionAvailable) {
    els.cryptoText.textContent = '端到端加密，服务器无法解密';
    return;
  }

  els.cryptoState.classList.add('secure--warn');
  els.cryptoText.textContent = '当前环境不支持加密，请使用 HTTPS 访问';
}

async function handleCreate() {
  const content = els.content.value.trim();
  if (!content) {
    toast('先写点什么吧', 'error');
    els.content.focus();
    return;
  }

  if (!encryptionAvailable) {
    toast('当前环境不支持端到端加密，请使用 HTTPS 访问', 'error');
    return;
  }

  setBusy(els.create, true);
  progress.start();

  try {
    // 密钥只在本地生成和使用，永远不会发送给服务器。
    const key = generateKey();
    const keyToken = keyToToken(key);
    const ciphertext = await encryptText(content, key);

    const [result, { default: jrQrcode }] = await Promise.all([
      createLetter(ciphertext, selectedTtl()),
      loadQrCode(),
    ]);

    if (result.code !== 0) throw new Error(result.data || '创建失败');

    const url = `${window.location.origin}${window.location.pathname}#${result.data}.${keyToken}`;
    els.link.value = url;
    els.expire.textContent = describeExpiry(result.expiresAt);
    els.qr.src = jrQrcode.getQrBase64(url, {
      width: 480,
      height: 480,
      padding: 16,
      foreground: '#0f766e',
      background: '#ffffff',
    });

    els.content.value = '';
    updateCount();

    hide(els.write);
    hide(els.read);
    show(els.result);
    toast('信封已创建，把链接寄出去吧', 'success');
  } catch (error) {
    toast(errorMessage(error), 'error');
  } finally {
    progress.end();
    setBusy(els.create, false);
  }
}

async function handleCopyLink() {
  const ok = await copyText(els.link.value);
  toast(ok ? '链接已复制' : '复制失败，请手动选择', ok ? 'success' : 'error');
}

function handleDownload() {
  if (!els.qr.src) return;
  const id =
    (els.link.value.split('#')[1] || 'letter').split('.')[0] || 'letter';
  const anchor = document.createElement('a');
  anchor.href = els.qr.src;
  anchor.download = `dove-${id}.png`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  toast('二维码已保存', 'success');
}

/* ------------------------------------------------------------------ *
 * 读信（本地解密）
 * ------------------------------------------------------------------ */

async function handleOpen() {
  const link = parseLetterLink();
  if (!link) {
    goHome();
    return;
  }

  if (!encryptionAvailable) {
    showReadFailure(
      '当前环境无法解密',
      '浏览器要求 HTTPS 或 localhost 才能使用端到端加密'
    );
    return;
  }

  if (!link.key) {
    showReadFailure('链接缺少密钥', '请向写信人索取完整链接');
    return;
  }

  setBusy(els.open, true);
  progress.start();

  try {
    const result = await readLetter(link.id);

    if (result.code !== 0) {
      showReadFailure(
        result.data || '信件已销毁',
        '这封信已经不存在了，写信人可能已经看过'
      );
      return;
    }

    let content;
    try {
      content = await decryptText(result.data, link.key);
    } catch {
      showReadFailure('解密失败', '链接可能不完整或已被修改');
      return;
    }

    els.letterText.textContent = content;
    hide(els.envelope);
    show(els.letter);

    // 从地址栏移除 id 与密钥，刷新后不会再次请求。
    history.replaceState(null, '', window.location.pathname);
    toast('信件已打开，服务器副本已销毁', 'success');
  } catch (error) {
    toast(errorMessage(error), 'error');
  } finally {
    progress.end();
    setBusy(els.open, false);
  }
}

async function handleCopyLetter() {
  const ok = await copyText(els.letterText.textContent);
  toast(ok ? '内容已复制' : '复制失败，请手动选择', ok ? 'success' : 'error');
}

/* ------------------------------------------------------------------ *
 * 事件绑定
 * ------------------------------------------------------------------ */

function bindEvents() {
  els.content.addEventListener('input', updateCount);

  els.create.addEventListener('click', handleCreate);

  els.content.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      handleCreate();
    }
  });

  els.copyLink.addEventListener('click', handleCopyLink);
  els.download.addEventListener('click', handleDownload);
  els.new.addEventListener('click', () => {
    goHome();
    els.content.focus();
  });

  els.open.addEventListener('click', handleOpen);
  els.copyLetter.addEventListener('click', handleCopyLetter);
  els.newAfterRead.addEventListener('click', goHome);
  els.writeNew.addEventListener('click', goHome);

  els.logo.addEventListener('click', goHome);

  // 手动修改地址栏 hash 时同步视图
  window.addEventListener('hashchange', () => {
    if (hasLetterLink()) {
      resetEnvelope();
      hide(els.write);
      hide(els.result);
      show(els.read);
    } else {
      goHome();
    }
  });

  document.title = DEFAULT_TITLE;
}

/* ------------------------------------------------------------------ *
 * 启动
 * ------------------------------------------------------------------ */

initTheme();
bindEvents();
updateCount();
updateCryptoState();

if (hasLetterLink()) {
  hide(els.write);
  hide(els.result);
  resetEnvelope();
  show(els.read);
} else {
  showWriteView();
}

// 注册 Service Worker，启用 PWA 离线外壳
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // 非 HTTPS 或浏览器不支持时静默失败
    });
  });
}
