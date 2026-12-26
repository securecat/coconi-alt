'use strict';

const DEFAULTS = {
  fontSize: 16,
  color: '#1A1A1A',
  backgroundColor: '#F2F2F2',
  borderColor: '#949494',
  borderWidth: 1,
  panelOpacity: 100,
  emptyAltBehavior: 'display-none',
  missingAltBehavior: 'show',
  backgroundImageBehavior: 'hide',
  excludedDomains: []
};

const form = document.getElementById('options-form');
const fontSizeInput = document.getElementById('font-size');
const colorInput = document.getElementById('color');
const backgroundColorInput = document.getElementById('background-color');
const borderColorInput = document.getElementById('border-color');
const borderWidthInput = document.getElementById('border-width');
const panelOpacityInput = document.getElementById('panel-opacity');
const excludedDomainsInput = document.getElementById('excluded-domains');
const resetButton = document.getElementById('reset');
const shortcutStatusOutput = document.getElementById('shortcut-status');
const openShortcutsLink = document.getElementById('open-shortcuts');

const TOGGLE_ENABLED_COMMAND = 'toggle-enabled';

// 連続して変化する入力（文字入力・スピンボタン・カラーピッカー）は、
// 変化が止まってからまとめて保存する。chrome.storage.syncには
// 書き込み回数の上限（120回/分）があるため
const SAVE_DELAY_MS = 500;

function setRadioValue(name, value) {
  document.querySelectorAll(`input[name="${name}"]`).forEach((input) => {
    input.checked = input.value === value;
  });
}

function fillForm(values) {
  fontSizeInput.value = values.fontSize;
  colorInput.value = values.color;
  backgroundColorInput.value = values.backgroundColor;
  borderColorInput.value = values.borderColor;
  borderWidthInput.value = values.borderWidth;
  panelOpacityInput.value = values.panelOpacity;
  setRadioValue('empty-alt', values.emptyAltBehavior);
  setRadioValue('missing-alt', values.missingAltBehavior);
  setRadioValue('background-image', values.backgroundImageBehavior);
  excludedDomainsInput.value = values.excludedDomains.join('\n');
}

async function restore() {
  fillForm(await chrome.storage.sync.get(DEFAULTS));
}

async function updateShortcutStatus() {
  const commands = await chrome.commands.getAll();
  const command = commands.find((item) => item.name === TOGGLE_ENABLED_COMMAND);
  const shortcut = command ? command.shortcut : '';

  shortcutStatusOutput.textContent = '';
  if (shortcut) {
    shortcutStatusOutput.append('ここにaltモードの有効/無効切替は');
    const code = document.createElement('code');
    code.textContent = shortcut;
    shortcutStatusOutput.append(code);
    shortcutStatusOutput.append('に割り当てられています。変更するにはChromeのショートカット設定を開いてください。');
  } else {
    shortcutStatusOutput.textContent =
      'ここにaltモードの有効/無効切替にショートカットキーを割り当てることができます。現在は未設定です。';
  }
}

openShortcutsLink.addEventListener('click', (event) => {
  event.preventDefault();
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

// ショートカット設定ページで変更してからこのタブに戻ってきた際に反映するため、
// ウィンドウにフォーカスが戻るたび最新の割り当てを読み直す
window.addEventListener('focus', updateShortcutStatus);

function parseExcludedDomains(value) {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim().toLowerCase())
    .filter((line) => line !== '');
}

// フォームコントロールの現在の値を、保存する設定項目に変換する
function toSetting(control) {
  switch (control) {
    case fontSizeInput:
      return { fontSize: Number(control.value) };
    case colorInput:
      return { color: control.value };
    case backgroundColorInput:
      return { backgroundColor: control.value };
    case borderColorInput:
      return { borderColor: control.value };
    case borderWidthInput:
      return { borderWidth: Number(control.value) };
    case panelOpacityInput:
      return { panelOpacity: Number(control.value) };
    case excludedDomainsInput:
      return { excludedDomains: parseExcludedDomains(control.value) };
  }
  switch (control.name) {
    case 'empty-alt':
      return { emptyAltBehavior: control.value };
    case 'missing-alt':
      return { missingAltBehavior: control.value };
    case 'background-image':
      return { backgroundImageBehavior: control.value };
  }
  throw new Error('未対応のフォームコントロールです');
}

function getStatus(control) {
  return control.closest('.control').querySelector('.save-status');
}

function showStatus(control, message, isError = false) {
  const status = getStatus(control);
  status.classList.toggle('is-error', isError);
  status.textContent = message;
}

// 保存メッセージはユーザーの操作起因で消す：別のコントロールにフォーカスが
// 移ったとき、またはウィンドウのフォーカスが外れたとき。
// エラーは、保存されていないことに気づけるよう、解消されるまで残す
function clearSavedMessages(exceptControl) {
  const except = exceptControl ? getStatus(exceptControl) : null;
  document.querySelectorAll('.save-status:not(.is-error)').forEach((status) => {
    if (status !== except) {
      status.textContent = '';
    }
  });
}

// 保存待ちのコントロールとタイマーIDの対応
const pendingSaves = new Map();

async function writeSettings(control, values, { silent = false, message = '保存しました。' } = {}) {
  try {
    await chrome.storage.sync.set(values);
  } catch (error) {
    console.error(error);
    showStatus(control, '保存できませんでした。', true);
    return;
  }
  // 保存中に次の変更が始まっていたら、そちらの保存完了時に知らせる
  if (!silent && !pendingSaves.has(control)) {
    showStatus(control, message);
  }
}

function saveControl(control, silent = false) {
  clearTimeout(pendingSaves.get(control));
  pendingSaves.delete(control);

  if (control.type === 'number') {
    const isValid = control.checkValidity();
    control.setAttribute('aria-invalid', String(!isValid));
    if (!isValid) {
      const unit = control.step === '1' ? '整数' : `${control.step}刻みの数値`;
      showStatus(control, `保存されていません。${control.min}〜${control.max}の${unit}を入力してください。`, true);
      return;
    }
  }
  writeSettings(control, toSetting(control), { silent });
}

function flushPendingSaves(silent) {
  [...pendingSaves.keys()].forEach((control) => saveControl(control, silent));
}

form.addEventListener('input', (event) => {
  const control = event.target;
  clearSavedMessages();
  showStatus(control, '');
  if (control.type === 'radio') {
    // 同じグループの別の選択肢に残っているエラーも消す
    document.querySelectorAll(`input[name="${control.name}"]`).forEach((input) => showStatus(input, ''));
    saveControl(control);
    return;
  }
  clearTimeout(pendingSaves.get(control));
  pendingSaves.set(control, setTimeout(() => saveControl(control), SAVE_DELAY_MS));
});

form.addEventListener('focusin', (event) => {
  clearSavedMessages(event.target);
});

// 保存待ちのままコントロールやページを離れても、変更が失われないようにする
form.addEventListener('focusout', () => flushPendingSaves(false));
window.addEventListener('blur', () => {
  flushPendingSaves(true);
  clearSavedMessages();
});
window.addEventListener('pagehide', () => flushPendingSaves(true));

resetButton.addEventListener('click', () => {
  if (!window.confirm('すべての設定（除外リストを含む）を初期値にリセットします。この操作は元に戻せません。よろしいですか？')) {
    return;
  }
  pendingSaves.forEach((timer) => clearTimeout(timer));
  pendingSaves.clear();
  fillForm(DEFAULTS);
  form.querySelectorAll('[aria-invalid]').forEach((control) => control.removeAttribute('aria-invalid'));
  form.querySelectorAll('.save-status').forEach((status) => {
    status.classList.remove('is-error');
    status.textContent = '';
  });
  writeSettings(resetButton, DEFAULTS, { message: '初期値にリセットしました。' });
});

restore();
updateShortcutStatus();
