/**
 * 通用 UI 工具：元素选择、显隐、Toast、进度条、剪贴板、主题。
 */

const THEME_KEY = 'dove:theme';
const root = document.documentElement;

export const $ = (selector, context = document) =>
  context.querySelector(selector);

export function show(element) {
  if (element) element.hidden = false;
}

export function hide(element) {
  if (element) element.hidden = true;
}

/* ------------------------------------------------------------------ *
 * Toast
 * ------------------------------------------------------------------ */

let toastTimer = 0;

/**
 * @param {string} message
 * @param {'info' | 'success' | 'error'} [type]
 */
export function toast(message, type = 'info') {
  const element = $('#toast');
  if (!element) return;

  element.textContent = message;
  element.className = `toast toast--${type} is-show`;

  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    element.classList.remove('is-show');
  }, 2600);
}

/* ------------------------------------------------------------------ *
 * 顶部进度条
 * ------------------------------------------------------------------ */

const progressElement = $('#progress');
const progressBar = progressElement?.firstElementChild;
let pending = 0;
let resetTimer = 0;

export const progress = {
  start() {
    pending += 1;
    if (pending > 1 || !progressBar) return;

    clearTimeout(resetTimer);
    progressElement.classList.add('is-active');

    progressBar.style.transition = 'none';
    progressBar.style.transform = 'scaleX(0.06)';
    void progressBar.offsetWidth;
    progressBar.style.transition = '';
    progressBar.style.transform = 'scaleX(0.82)';
  },

  end() {
    pending = Math.max(0, pending - 1);
    if (pending > 0 || !progressBar) return;

    progressBar.style.transform = 'scaleX(1)';
    resetTimer = window.setTimeout(() => {
      progressElement.classList.remove('is-active');
      progressBar.style.transition = 'none';
      progressBar.style.transform = 'scaleX(0)';
      void progressBar.offsetWidth;
      progressBar.style.transition = '';
    }, 280);
  },
};

/* ------------------------------------------------------------------ *
 * 剪贴板
 * ------------------------------------------------------------------ */

/**
 * @param {string} text
 * @returns {Promise<boolean>}
 */
export async function copyText(text) {
  const content = String(text ?? '').trim();
  if (!content) return false;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(content);
      return true;
    }
  } catch {
    // 继续尝试降级方案
  }

  try {
    const area = document.createElement('textarea');
    area.value = content;
    area.setAttribute('readonly', '');
    area.style.cssText =
      'position:fixed;top:-1000px;left:-1000px;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ *
 * 主题
 * ------------------------------------------------------------------ */

const media = window.matchMedia('(prefers-color-scheme: dark)');
const themeMeta = document.querySelector('meta[name="theme-color"]');
const themeButtons = document.querySelectorAll('.theme-option');
const THEME_MODES = ['light', 'dark', 'system'];

let preference = 'system';

function readPreference() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (THEME_MODES.includes(saved)) return saved;
  } catch {
    // 隐私模式下忽略
  }
  return 'system';
}

function applyTheme(mode) {
  preference = mode;
  const dark = mode === 'dark' || (mode === 'system' && media.matches);

  root.classList.toggle('dark', dark);
  root.dataset.theme = mode;

  themeButtons.forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.theme === mode));
  });

  if (themeMeta) {
    themeMeta.setAttribute('content', dark ? '#04100f' : '#0f766e');
  }
}

export function initTheme() {
  applyTheme(readPreference());

  themeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const mode = button.dataset.theme;
      if (!THEME_MODES.includes(mode)) return;

      applyTheme(mode);
      try {
        localStorage.setItem(THEME_KEY, mode);
      } catch {
        // 隐私模式下忽略
      }
    });
  });

  media.addEventListener('change', () => {
    if (preference === 'system') applyTheme('system');
  });
}
