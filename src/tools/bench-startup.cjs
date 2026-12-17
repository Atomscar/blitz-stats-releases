// Бенчмарк запуска (п.72): медиана 7 запусков + budgets.json.
// Локально на Linux/xvfb числа — НЕ Windows; честный бюджет для
// Windows ставится после замера на реальном ПК/раннере.
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const A4 = require('../section-a4.js');
const budgets = JSON.parse(fs.readFileSync(path.join(__dirname, 'budgets.json'), 'utf8'));
async function oneRun() {
  const started = Date.now();
  const electron = path.join(
    __dirname,
    '..',
    'node_modules',
    'electron',
    'dist',
    process.platform === 'win32' ? 'electron.exe' : 'electron',
  );
  const args = [path.join(__dirname, '..')];
  if (process.env.BLITZ_BENCH_NO_SANDBOX === '1') args.push('--no-sandbox'); // Linux root/xvfb разработка
  const child = spawn(electron, args, {
    env: Object.assign({}, process.env, { BLITZ_TEST_BENCH: '1' }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve) => {
    let done = false;
    const finish = (ms) => {
      if (!done) {
        done = true;
        try {
          child.kill();
        } catch (_e) {
          console.error('[bench] kill:', _e.message);
        }
        resolve(ms);
      }
    };
    child.stdout.on('data', (d) => {
      if (String(d).includes('[perf] startup')) finish(Date.now() - started);
    });
    child.on('exit', () => finish(null)); // выход до [perf] — не замер, а сбой запуска
    setTimeout(() => finish(null), 30000);
  });
}
async function main() {
  const samples = [];
  for (let i = 0; i < 7; i++) {
    const ms = await oneRun();
    if (ms != null) samples.push(ms);
    console.log('run ' + (i + 1) + ': ' + ms + ' ms');
  }
  const budget = budgets[process.platform] || budgets.linux;
  const verdict = A4.benchVerdict(samples, budget.startupMedianMs);
  console.log(
    JSON.stringify({ platform: process.platform, samples: samples, verdict: verdict }, null, 2),
  );
  // BX2: нет замеров (ok=null) — тоже провал, не exit 0.
  if (verdict.ok !== true) process.exit(1);
}
if (require.main === module) main();
module.exports = { budgets: budgets };
