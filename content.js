/**
 * 隐图 QuietView · content.js
 *
 * 设计要点：
 * - 状态唯一来源是 chrome.storage.sync，内容脚本直接读取并监听 onChanged，
 *   不需要后台 Service Worker 转发消息，iframe 内的每个 frame 也能独立同步。
 * - 所有视觉效果都由注入的 <style> 完成：不改写页面节点的 src / style，
 *   关闭功能时只移除样式，页面保持原样。
 * - 支持动态内容、嵌套 Shadow DOM（含 closed shadow root）与动态挂载的 Shadow Root。
 */
(() => {
  'use strict';

  const LOADED_FLAG = '__quietview_content_loaded__';
  if (window[LOADED_FLAG]) return;
  window[LOADED_FLAG] = true;

  const ext = typeof chrome !== 'undefined' ? chrome : null;
  const storageArea = ext && ext.storage && ext.storage.sync;
  if (!storageArea) return;

  const STYLE_ID = 'quietview-style';
  const MUTED_COLOR = '#666666';
  const XHTML_NS = 'http://www.w3.org/1999/xhtml';
  const SWEEP_INTERVAL_MS = 1500;
  const DEFAULTS = Object.freeze({ hideImages: false, hideTextColor: false });
  const STATE_KEYS = Object.keys(DEFAULTS);

  const HIDE_IMAGES_CSS = `
    img,
    picture,
    video,
    canvas,
    svg,
    image,
    input[type="image"],
    [role="img"],
    object[type^="image" i],
    embed[type^="image" i] {
      visibility: hidden !important;
    }
    *,
    *::before,
    *::after {
      background-image: none !important;
    }
  `;

  const TEXT_COLOR_CSS = `
    *,
    *::before,
    *::after {
      color: ${MUTED_COLOR} !important;
      -webkit-text-fill-color: ${MUTED_COLOR} !important;
      caret-color: ${MUTED_COLOR} !important;
      text-decoration-color: ${MUTED_COLOR} !important;
    }
    ::placeholder {
      color: ${MUTED_COLOR} !important;
      -webkit-text-fill-color: ${MUTED_COLOR} !important;
      opacity: 1 !important;
    }
    ::marker {
      color: ${MUTED_COLOR} !important;
    }
    svg text,
    svg tspan,
    svg textPath {
      fill: ${MUTED_COLOR} !important;
    }
  `;

  let state = { ...DEFAULTS };
  let active = false;
  let currentCss = '';
  let observer = null;
  let sweepTimer = null;

  /** 已注入样式的 ShadowRoot 集合，关闭功能或 root 断开时清理 */
  const trackedRoots = new Set();
  /** onChanged 已收到的 key，避免初始化读取覆盖实时变更 */
  const seenKeys = new Set();
  let initResolved = false;

  function buildCss(nextState) {
    let css = '';
    if (nextState.hideImages) css += HIDE_IMAGES_CSS;
    if (nextState.hideTextColor) css += TEXT_COLOR_CSS;
    return css;
  }

  /* ==========================
     样式注入：document 与 Shadow DOM
     ========================== */

  function findStyle(root) {
    if (!root) return null;
    try {
      const node = root.getElementById ? root.getElementById(STYLE_ID) : null;
      return node && node.tagName === 'STYLE' ? node : null;
    } catch {
      return null;
    }
  }

  function ensureDocumentStyle() {
    const existing = findStyle(document);
    if (!currentCss) {
      if (existing) existing.remove();
      return;
    }
    let style = existing;
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = currentCss;
    } else if (style.textContent !== currentCss) {
      style.textContent = currentCss;
    }
    // document_start 阶段 <head> 可能尚未创建，先挂到 <html> 上，随后再挪进 <head>
    const target = document.head || document.documentElement;
    if (target && style.parentNode !== target) target.appendChild(style);
  }

  function ensureShadowStyle(root) {
    if (!currentCss || !root || !root.host || !root.host.isConnected) return false;
    let style = findStyle(root);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = currentCss;
      root.appendChild(style);
    } else if (style.textContent !== currentCss) {
      style.textContent = currentCss;
    }
    return true;
  }

  /**
   * 获取元素上的 ShadowRoot；chrome.dom.openOrClosedShadowRoot 可穿透 closed shadow root。
   */
  function getShadowRoot(el) {
    if (!el || el.nodeType !== 1 || el.namespaceURI !== XHTML_NS) return null;
    if (el.shadowRoot) return el.shadowRoot;
    try {
      if (ext && ext.dom && typeof ext.dom.openOrClosedShadowRoot === 'function') {
        return ext.dom.openOrClosedShadowRoot(el) || null;
      }
    } catch {
      /* 某些元素不支持 attachShadow，忽略 */
    }
    return null;
  }

  function registerShadowRoot(root) {
    if (!root || trackedRoots.has(root)) return;
    trackedRoots.add(root);
    ensureShadowStyle(root);
    scanForShadowRoots(root);
  }

  /**
   * 扫描 root 下（含 root 自身）所有元素，发现新的 ShadowRoot 就注入样式并递归处理嵌套根。
   */
  function scanForShadowRoots(root) {
    if (!root || !currentCss) return;

    if (root.nodeType === 1) {
      const own = getShadowRoot(root);
      if (own && !trackedRoots.has(own)) registerShadowRoot(own);
    }

    if (typeof root.querySelectorAll !== 'function') return;
    const elements = root.querySelectorAll('*');
    for (let i = 0; i < elements.length; i += 1) {
      const shadowRoot = getShadowRoot(elements[i]);
      if (shadowRoot && !trackedRoots.has(shadowRoot)) registerShadowRoot(shadowRoot);
    }
  }

  function refreshTrackedRoots() {
    for (const root of trackedRoots) {
      if (!root.host || !root.host.isConnected) {
        trackedRoots.delete(root);
      } else {
        ensureShadowStyle(root);
      }
    }
  }

  function removeAllStyles() {
    const docStyle = findStyle(document);
    if (docStyle) docStyle.remove();
    for (const root of trackedRoots) {
      if (!root || !root.host) continue;
      try {
        const style = findStyle(root);
        if (style) style.remove();
      } catch {
        /* root 已失效 */
      }
    }
    trackedRoots.clear();
  }

  /* ==========================
     DOM 监听与兜底扫描
     ========================== */

  function handleMutations(mutations) {
    if (!active) return;

    for (const mutation of mutations) {
      if (mutation.type !== 'childList') continue;
      for (const node of mutation.addedNodes) {
        if (node.nodeType === 1 && node.id !== STYLE_ID) scanForShadowRoots(node);
      }
    }

    // 页面可能移除/替换了我们的 <style> 或 <head>，缺失时立即补回
    const docStyle = findStyle(document);
    const target = document.head || document.documentElement;
    if (target && (!docStyle || docStyle.parentNode !== target || !docStyle.isConnected)) {
      ensureDocumentStyle();
    }
  }

  function startObserver() {
    if (observer) return;
    // 监听 document 本身：即使页面替换 <html> 或 <head> 也能继续生效
    observer = new MutationObserver(handleMutations);
    observer.observe(document, { childList: true, subtree: true });
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  function runSweep(force = false) {
    if (!active) return;
    // 定时兜底扫描在后台标签页暂停以节省资源；页面生命周期节点强制扫描一次
    if (!force && document.hidden) return;
    ensureDocumentStyle();
    refreshTrackedRoots();
    scanForShadowRoots(document.documentElement || document);
  }

  function scheduleSweep() {
    if (sweepTimer !== null) clearTimeout(sweepTimer);
    sweepTimer = setTimeout(() => {
      sweepTimer = null;
      if (!active) return;
      runSweep(false);
      if (active) scheduleSweep();
    }, SWEEP_INTERVAL_MS);
  }

  function stopSweep() {
    if (sweepTimer !== null) {
      clearTimeout(sweepTimer);
      sweepTimer = null;
    }
  }

  function handlePageActivity() {
    runSweep(true);
  }

  /* ==========================
     状态应用
     ========================== */

  function activate() {
    active = true;
    ensureDocumentStyle();
    scanForShadowRoots(document.documentElement || document);
    startObserver();
    scheduleSweep();
    document.addEventListener('visibilitychange', handlePageActivity);
    // DOMContentLoaded / load 时再扫一次，及时捕获页面脚本在解析期间挂载的 Shadow Root
    document.addEventListener('readystatechange', handlePageActivity);
    if (document.readyState !== 'loading') runSweep(true);
  }

  function deactivate() {
    active = false;
    stopObserver();
    stopSweep();
    document.removeEventListener('visibilitychange', handlePageActivity);
    document.removeEventListener('readystatechange', handlePageActivity);
    currentCss = '';
    removeAllStyles();
  }

  function applyState(nextState) {
    state = {
      hideImages: Boolean(nextState.hideImages),
      hideTextColor: Boolean(nextState.hideTextColor),
    };

    const nextCss = buildCss(state);
    if (!nextCss) {
      if (active) deactivate();
      return;
    }

    const cssChanged = nextCss !== currentCss;
    currentCss = nextCss;

    if (!active) {
      activate();
      return;
    }

    if (cssChanged) {
      ensureDocumentStyle();
      refreshTrackedRoots();
      scanForShadowRoots(document.documentElement || document);
    }
  }

  function onStorageChanged(changes, areaName) {
    if (areaName !== 'sync') return;
    let dirty = false;
    for (const key of STATE_KEYS) {
      if (Object.prototype.hasOwnProperty.call(changes, key)) {
        seenKeys.add(key);
        state = { ...state, [key]: Boolean(changes[key].newValue) };
        dirty = true;
      }
    }
    if (dirty) {
      initResolved = true;
      applyState(state);
    }
  }

  try {
    ext.storage.onChanged.addListener(onStorageChanged);
  } catch {
    /* 扩展上下文失效时忽略 */
  }

  (async () => {
    try {
      const stored = await storageArea.get(DEFAULTS);
      if (!initResolved || seenKeys.size < STATE_KEYS.length) {
        const merged = { ...state };
        for (const key of STATE_KEYS) {
          if (!seenKeys.has(key)) merged[key] = Boolean(stored[key]);
        }
        state = merged;
        initResolved = true;
        applyState(state);
      }
    } catch (err) {
      // 扩展被重载后旧内容脚本的 chrome.runtime 会失效，静默退出即可
      if (!String(err && err.message).includes('Extension context invalidated')) {
        console.warn('[QuietView] 读取初始状态失败:', err);
      }
    }
  })();
})();
