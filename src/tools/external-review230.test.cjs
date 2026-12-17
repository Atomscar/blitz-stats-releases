// external-review230.test.cjs — пакет «Внешнее ИИ-ревью 2.3.0»
// (Pollinations A3: аудит границ доверия Electron тестами настроек
// окон). pack5b уже проверяет sandbox:false/hardenWebContents/CSP,
// но НЕ проверял явные nodeIntegration/contextIsolation/webviewTag
// у КАЖДОГО окна: новое окно могло молча положиться на дефолты
// Electron. Здесь — инвариант на каждое new BrowserWindow в main.js.
// Запуск: node --test tools/external-review230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');

// Блок опций окна: от 'new BrowserWindow({' до балансной '}' с
// учётом строк и комментариев (в опциях длинные комментарии).
function windowBlocks(src) {
  const blocks = [];
  for (const m of src.matchAll(/new BrowserWindow\(\{/g)) {
    let i = m.index + m[0].length - 1; // позиция '{'
    let depth = 0;
    let state = 'code'; // code | line | block | sq | dq | tpl
    for (; i < src.length; i += 1) {
      const c = src[i];
      const n = src[i + 1] || '';
      if (state === 'line') {
        if (c === '\n') state = 'code';
      } else if (state === 'block') {
        if (c === '*' && n === '/') {
          state = 'code';
          i += 1;
        }
      } else if (state === 'sq' || state === 'dq' || state === 'tpl') {
        if (c === '\\') i += 1;
        else if (
          (state === 'sq' && c === "'") ||
          (state === 'dq' && c === '"') ||
          (state === 'tpl' && c === '`')
        ) {
          state = 'code';
        }
      } else if (c === '/' && n === '/') {
        state = 'line';
        i += 1;
      } else if (c === '/' && n === '*') {
        state = 'block';
        i += 1;
      } else if (c === "'") state = 'sq';
      else if (c === '"') state = 'dq';
      else if (c === '`') state = 'tpl';
      else if (c === '{') depth += 1;
      else if (c === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    blocks.push(src.slice(m.index, i + 1));
  }
  return blocks;
}

test('A3: каждое окно явно nodeIntegration:false, contextIsolation:true, sandbox:true, webviewTag:false', () => {
  const blocks = windowBlocks(main);
  assert.ok(blocks.length >= 7, 'окон найдено: ' + blocks.length);
  blocks.forEach((block, idx) => {
    for (const needle of [
      'nodeIntegration: false',
      'contextIsolation: true',
      'sandbox: true',
      'webviewTag: false',
    ]) {
      assert.ok(
        block.includes(needle),
        'окно #' + idx + ' без явного ' + needle + ': ' + block.slice(0, 120),
      );
    }
  });
});

test('A3: опасных webPreferences нет нигде в main.js', () => {
  const code = main
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n');
  for (const bad of [
    /nodeIntegration:\s*true/,
    /contextIsolation:\s*false/,
    /sandbox:\s*false/,
    /webSecurity:\s*false/,
    /allowRunningInsecureContent:\s*true/,
    /webviewTag:\s*true/,
  ]) {
    assert.ok(!bad.test(code), 'запрещено: ' + bad);
  }
});

test('A3: навигационный гард на месте (will-navigate/window-open/webview)', () => {
  assert.ok(main.includes("wc.on('will-navigate', guardNavigation)"));
  assert.ok(main.includes('wc.setWindowOpenHandler'));
  assert.ok(main.includes("wc.on('will-attach-webview'"));
});
