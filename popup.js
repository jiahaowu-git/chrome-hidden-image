/**
 * 隐图 QuietView · popup.js
 * 弹窗只负责展示状态与写入 chrome.storage.sync，
 * 内容脚本监听存储变化后即时应用到所有标签页与 iframe。
 */
(() => {
  'use strict';

  const DEFAULTS = Object.freeze({ hideImages: false, hideTextColor: false });
  const STATE_KEYS = Object.keys(DEFAULTS);
  const NOTE_DEFAULT = '切换后即时生效';
  const NOTE_SAVE_ERROR = '保存失败，请重试';
  const NOTE_READ_ERROR = '读取设置失败';
  const ERROR_VISIBLE_MS = 2600;

  const storage = chrome.storage.sync;
  const ui = {
    imagesInput: document.getElementById('toggle-hide-images'),
    textInput: document.getElementById('toggle-hide-text-color'),
    imagesCard: document.getElementById('card-images'),
    textCard: document.getElementById('card-text'),
    chip: document.getElementById('status-chip'),
    statusText: document.getElementById('status-text'),
    note: document.getElementById('footer-note'),
    noteText: document.getElementById('footer-note-text'),
  };

  if (Object.values(ui).some((el) => !el)) {
    console.error('[QuietView] Popup DOM 初始化失败');
    return;
  }

  let state = { ...DEFAULTS };
  let noteTimer = null;
  let bound = false;

  function render() {
    const enabledCount = (state.hideImages ? 1 : 0) + (state.hideTextColor ? 1 : 0);
    ui.imagesInput.checked = state.hideImages;
    ui.textInput.checked = state.hideTextColor;
    ui.imagesCard.dataset.on = String(state.hideImages);
    ui.textCard.dataset.on = String(state.hideTextColor);
    ui.chip.dataset.active = enabledCount > 0 ? 'true' : 'false';
    ui.statusText.textContent = enabledCount > 0 ? `已启用 ${enabledCount} 项` : '未启用';
  }

  function showNote(message, isError) {
    if (noteTimer !== null) {
      clearTimeout(noteTimer);
      noteTimer = null;
    }
    ui.noteText.textContent = message;
    ui.note.classList.toggle('is-error', Boolean(isError));
    if (isError) {
      noteTimer = setTimeout(() => {
        noteTimer = null;
        ui.noteText.textContent = NOTE_DEFAULT;
        ui.note.classList.remove('is-error');
      }, ERROR_VISIBLE_MS);
    }
  }

  async function updateSetting(key, enabled) {
    const previous = state[key];
    state = { ...state, [key]: enabled };
    render();
    try {
      await storage.set({ [key]: enabled });
    } catch (err) {
      console.error('[QuietView] 保存设置失败:', err);
      // 仅当之后没有新的改动时回滚，避免覆盖用户的最新操作
      if (state[key] === enabled) {
        state = { ...state, [key]: previous };
        render();
      }
      showNote(NOTE_SAVE_ERROR, true);
    }
  }

  function handleStorageChanged(changes, areaName) {
    if (areaName !== 'sync') return;
    let changed = false;
    for (const key of STATE_KEYS) {
      if (Object.prototype.hasOwnProperty.call(changes, key)) {
        const next = Boolean(changes[key].newValue);
        if (state[key] !== next) {
          state = { ...state, [key]: next };
          changed = true;
        }
      }
    }
    if (changed) render();
  }

  function bindEvents() {
    if (bound) return;
    bound = true;
    ui.imagesInput.addEventListener('change', (event) => {
      updateSetting('hideImages', event.target.checked);
    });
    ui.textInput.addEventListener('change', (event) => {
      updateSetting('hideTextColor', event.target.checked);
    });
    chrome.storage.onChanged.addListener(handleStorageChanged);
  }

  (async function init() {
    try {
      const stored = await storage.get(DEFAULTS);
      state = {
        hideImages: Boolean(stored.hideImages),
        hideTextColor: Boolean(stored.hideTextColor),
      };
    } catch (err) {
      console.error('[QuietView] 读取设置失败:', err);
      showNote(NOTE_READ_ERROR, true);
    }
    render();
    bindEvents();
  })();
})();
