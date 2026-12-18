// tools/win-smoke-test/cdp-launch.js — фаза 46 фронт B.
// Запуск УПАКОВАННОГО .exe для дыма БЕЗ Playwright _electron.launch:
// у покупательского exe fuse EnableNodeCliInspectArguments=false
// (src/tools/set-fuses.js), а _electron.launch подключается через
// Node-инспектор (--inspect) и вечно висит в таймауте. Fuse НЕ
// ослабляем: exe спавнится как покупатель его запускает, плюс
// --remote-debugging-port=0 (Chromium CDP, не Node-инспектор),
// Playwright подключается chromium.connectOverCDP. Проверки —
// через page/preload (window.blitz), app.evaluate в CDP нет.
// Порт 0 = свободный порт выбирает Chromium, реальный читаем из
// stderr-строки "DevTools listening on ws://127.0.0.1:<port>/...".
'use strict';
const { spawn } = require('node:child_process');

function isAppPage(page) {
  try {
    return !page.url().startsWith('devtools://');
  } catch (_e) {
    return true;
  }
}

async function launchViaCdp(opts) {
  const o = opts || {};
  const chromium = o.chromium;
  if (!chromium || typeof chromium.connectOverCDP !== 'function') {
    throw new Error('cdp-launch: нет chromium.connectOverCDP (@playwright/test)');
  }
  if (!o.executablePath) throw new Error('cdp-launch: нет executablePath');
  const timeoutMs = o.timeoutMs || 60000;
  const deadline = Date.now() + timeoutMs;
  const args = (o.args || []).concat([
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0',
  ]);
  const child = (o.spawnImpl || spawn)(o.executablePath, args, {
    env: o.env || process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderrTail = '';
  let exited = false;
  let exitInfo = null;
  const exitPromise = new Promise((resolve) => {
    child.once('exit', (code, signal) => {
      exited = true;
      exitInfo = { code: code, signal: signal };
      resolve(exitInfo);
    });
  });
  if (child.stdout) {
    child.stdout.on('data', (d) => {
      if (o.onStdout) o.onStdout(d);
    });
  }
  let portResolve = null;
  const portPromise = new Promise((resolve) => {
    portResolve = resolve;
  });
  if (child.stderr) {
    child.stderr.on('data', (d) => {
      const text = d.toString();
      stderrTail = (stderrTail + text).slice(-4000);
      if (o.onStderr) o.onStderr(d);
      const m = stderrTail.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) portResolve(Number(m[1]));
    });
  }
  const killChild = () => {
    try {
      if (!exited && child.exitCode === null) child.kill();
    } catch (_e) {
      /* уже мёртв */
    }
  };
  let timer = null;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), Math.max(1, deadline - Date.now()));
  });
  const first = await Promise.race([
    portPromise.then((port) => ({ port: port })),
    exitPromise.then(() => 'exited'),
    timeoutPromise,
  ]);
  clearTimeout(timer);
  if (first === 'exited' || first === 'timeout') {
    killChild();
    throw new Error(
      'cdp-launch: ' +
        (first === 'exited'
          ? 'процесс вышел до CDP (code=' + exitInfo.code + ' signal=' + exitInfo.signal + ')'
          : 'CDP не поднялся за ' + timeoutMs + 'ms') +
        '; stderr tail: ' +
        stderrTail.slice(-1000),
    );
  }
  let browser = null;
  try {
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + first.port, {
      timeout: Math.max(1000, deadline - Date.now()),
    });
    // Первое окно приложения: CDP-цель может появиться позже connect.
    let page = null;
    while (Date.now() < deadline && !exited) {
      const contexts = browser.contexts();
      const pages = contexts.length ? contexts[0].pages().filter(isAppPage) : [];
      if (pages.length) {
        page = pages[0];
        break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!page) {
      throw new Error(
        'cdp-launch: первое окно не появилось за ' +
          timeoutMs +
          'ms (exited=' +
          exited +
          '); stderr tail: ' +
          stderrTail.slice(-1000),
      );
    }
    const context = browser.contexts()[0];
    const handle = {
      child: child,
      browser: browser,
      context: context,
      page: page,
      pages: () => context.pages().filter(isAppPage),
      isExited: () => exited || child.exitCode !== null,
      waitForExit: async (ms) => {
        if (handle.isExited()) return true;
        const res = await Promise.race([
          exitPromise.then(() => true),
          new Promise((r) => setTimeout(() => r(false), ms)),
        ]);
        return res;
      },
      close: async () => {
        if (handle.isExited()) return;
        try {
          await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
        } catch (_e) {
          /* CDP уже оборван — добиваем процессом ниже */
        }
        if (await handle.waitForExit(5000)) return;
        killChild();
        if (await handle.waitForExit(5000)) return;
        try {
          child.kill('SIGKILL');
        } catch (_e) {
          /* уже мёртв */
        }
        await handle.waitForExit(5000);
      },
    };
    return handle;
  } catch (e) {
    killChild();
    throw e;
  }
}

module.exports = { launchViaCdp: launchViaCdp };
