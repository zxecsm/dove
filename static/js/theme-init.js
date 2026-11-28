/**
 * 在首屏渲染前恢复主题，避免深色模式闪白。
 * 支持三种模式：light / dark / system。
 * 以普通脚本加载，保证同步执行。
 */
(() => {
  try {
    const saved = localStorage.getItem('dove:theme');
    const mode = ['light', 'dark', 'system'].includes(saved) ? saved : 'system';
    const dark =
      mode === 'dark' ||
      (mode === 'system' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);

    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.dataset.theme = mode;
  } catch {
    // 忽略隐私模式下的存储异常
  }
})();
