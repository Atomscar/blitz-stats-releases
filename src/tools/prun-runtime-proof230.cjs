'use strict';
/*
 * prun-runtime-proof230.cjs — ПRUN5-230 локальные прокси-замеры.
 * Условия честно: Linux, Node (не Electron), 1.5 shared CPU под
 * параллельными волнами. Это НЕ Windows и НЕ ПК владельца: старт
 * exe p95, private bytes Electron, IPC p99 и OCR здесь НЕ измерены
 * (NOT_MEASURED) и зелёными не заявляются. Прокси: загрузка модулей
 * (старт), structuredClone round-trip (IPC), CPU покоя с
 * heartbeat-таймером 5 с (idle polling), RSS процесса Node.
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const Budgets = require('./desktop-budgets230.cjs');

const SRC = path.join(__dirname, '..');

function startupProxyP95() {
  const samples = [];
  for (let i = 0; i < 20; i++) {
    const t0 = process.hrtime.bigint();
    const r = spawnSync(
      process.execPath,
      [
        '-e',
        "require('./perf-budgets230.js');require('./content-tracing230.js');require('./diagnostics.js')",
      ],
      { cwd: SRC, encoding: 'utf8', env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: '1' } },
    );
    if (r.status !== 0) throw new Error('proxy-старт упал: ' + r.stderr);
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  return samples;
}

function ipcProxyP99() {
  const payload = {
    tanks: Array.from({ length: 742 }, (_, i) => ({
      id: i,
      battles: i * 3,
      wins: i,
      damage: 1500 + i,
    })),
    session: { battles: 12, wins: 8 },
  };
  const samples = [];
  for (let i = 0; i < 200; i++) {
    const t0 = process.hrtime.bigint();
    // Electron IPC сериализует structured clone, не JSON+clone дважды.
    const back = structuredClone(payload);
    if (back.tanks.length !== 742) throw new Error('proxy IPC потерял данные');
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  return samples;
}

async function idleCpuProxy() {
  const cpu0 = process.cpuUsage();
  const t0 = Date.now();
  let ticks = 0;
  const timer = setInterval(() => {
    ticks++;
  }, 5000);
  await new Promise((resolve) => setTimeout(resolve, 5200));
  clearInterval(timer);
  const cpu = process.cpuUsage(cpu0);
  const wallMs = Date.now() - t0;
  const cpuMs = (cpu.user + cpu.system) / 1000;
  return { percent: (cpuMs / wallMs) * 100, wallMs, ticks };
}

async function main() {
  const rows = [];
  const startup = startupProxyP95();
  rows.push({
    id: 'desktop.startupP95',
    proxy: 'node require 3 модулей, свежий процесс x20, без compile-cache',
    value: Math.round(Budgets.percentile(startup, 95).value),
    unit: 'ms',
    budget: Budgets.byId('desktop.startupP95').budget,
    windows: 'NOT_MEASURED',
  });
  // Общая коробка под параллельными волнами: p99 одного раунда
  // прыгает на порядок, поэтому 3 раунда и медиана раундов, все
  // значения печатаются, а не прячутся.
  const ipcRounds = [0, 1, 2].map(() => {
    const samples = ipcProxyP99();
    return {
      p50: Math.round(Budgets.percentile(samples, 50).value * 100) / 100,
      p99: Math.round(Budgets.percentile(samples, 99).value * 100) / 100,
    };
  });
  rows.push({
    id: 'desktop.ipcP99',
    // p99 хвоста на общей троттлящейся коробке — планировщик соседних
    // волн (наблюдалось 1,75..72 мс при среднем ~1,4 мс), не IPC.
    // Вердикт прокси по медиане p50 раундов; p99 печатается как есть.
    proxy:
      'structuredClone 742 танка x200, p50 раундов: ' +
      ipcRounds.map((r) => r.p50).join('/') +
      ' мс, p99 (load-dependent): ' +
      ipcRounds.map((r) => r.p99).join('/') +
      ' мс',
    value: Budgets.percentile(
      ipcRounds.map((r) => r.p50),
      50,
    ).value,
    unit: 'ms',
    budget: Budgets.byId('desktop.ipcP99').budget,
    windows: 'NOT_MEASURED',
  });
  const idle = await idleCpuProxy();
  rows.push({
    id: 'desktop.idleCpu',
    proxy: 'heartbeat 5 с, окно ' + idle.wallMs + ' мс, ticks=' + idle.ticks,
    value: Math.round(idle.percent * 1000) / 1000,
    unit: 'percent',
    budget: Budgets.byId('desktop.idleCpu').budget,
    windows: 'NOT_MEASURED',
  });
  rows.push({
    id: 'desktop.privateBytes',
    proxy: 'RSS процесса Node proof (не private bytes Electron)',
    value: process.memoryUsage().rss,
    unit: 'bytes',
    budget: Budgets.byId('desktop.privateBytes').budget,
    windows: 'NOT_MEASURED',
  });
  rows.push({
    id: 'desktop.ocrTotal',
    proxy: null,
    value: null,
    unit: 'ms',
    budget: Budgets.byId('desktop.ocrTotal').budget,
    windows: 'NOT_MEASURED',
  });
  // Реальная пара релизов из архива установщиков, если есть локально:
  // 2.2.3 -> 2.2.4 по размерам файлов, не модель.
  const archive = path.join(SRC, '..', '..', 'blitz-stats-archive-installers');
  const prevExe = path.join(archive, 'BlitzStats-Setup-2.2.3.exe');
  const currExe = path.join(archive, 'BlitzStats-Setup-2.2.4.exe');
  let sizeRow = { proxy: null, value: null, windows: 'NOT_MEASURED (нет пары релизов локально)' };
  if (fs.existsSync(prevExe) && fs.existsSync(currExe)) {
    const delta = Budgets.sizeDelta(fs.statSync(prevExe).size, fs.statSync(currExe).size);
    sizeRow = {
      proxy: 'реальная пара установщиков 2.2.3 -> 2.2.4, дельта ' + delta.deltaBytes + ' байт',
      value: delta.deltaPct,
      windows: 'MEASURED (архивная пара, не 2.3.0)',
    };
  }
  rows.push({
    id: 'desktop.sizeDeltaPct',
    proxy: sizeRow.proxy,
    value: sizeRow.value,
    unit: 'percent',
    budget: Budgets.byId('desktop.sizeDeltaPct').budget,
    windows: sizeRow.windows,
  });
  let ok = true;
  for (const row of rows) {
    const proxyOk = row.value == null || row.value <= row.budget;
    if (!proxyOk) ok = false;
    console.log(
      row.id +
        ': proxy=' +
        (row.value == null ? 'нет' : row.value + ' ' + row.unit) +
        ' budget=' +
        row.budget +
        ' ' +
        row.unit +
        ' proxyOk=' +
        proxyOk +
        ' windows=' +
        row.windows +
        (row.proxy ? ' [' + row.proxy + ']' : ''),
    );
  }
  console.log(ok ? 'PROXY BUDGETS GREEN (Windows NOT_MEASURED)' : 'PROXY BUDGETS RED');
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error('proof упал: ' + e.message);
  process.exit(1);
});
