// external-tools-gate.cjs — честный статус внешних инструментов
// DAST/SAST (nuclei/opengrep), 2.3.0, пакеты ПDAST9/ПOPENGREP7.
//
// Правило: нет инструмента, нет цели или версия не та — это SKIP,
// а не PASS. SKIP не зелёный: CLI возвращает exit 3, и вызывающий
// гейт обязан показать его как «не проверено», а не как успех.
// PASS возможен только когда инструмент реально запущен по цели
// и завершился чисто; это делает вызывающий код, здесь — только
// проверка предпосылок (бинарь, версия, цель).
// Nuclei: цель только localhost/127.0.0.1 (никогда прод), шаблоны —
// только свои из репозитория. Opengrep: правила обязаны лежать в
// репозитории (proof-правила из hidden_files в CI не существуют).
// CLI: node tools/external-tools-gate.cjs nuclei|opengrep
//        [--bin <path>] [--target <url>] [--rules <path>]
// Exit: 0 предпосылки выполнены, 3 SKIP (нет инструмента/цели/правил),
//       1 FAIL (версия не та, цель не localhost, бинарь не запускается).
'use strict';
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

const PINNED = {
  nuclei: '3.11.1',
  opengrep: '2.1.0',
};

function isLocalhostTarget(target) {
  let url;
  try {
    url = new URL(String(target || ''));
  } catch {
    return false;
  }
  return (
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    (url.hostname === '127.0.0.1' ||
      url.hostname === 'localhost' ||
      url.hostname === '::1' ||
      url.hostname === '[::1]')
  );
}

// Чистая оценка предпосылок: input — факты, output — статус.
// status: 'ready' | 'skip' | 'fail'; reason обязателен для skip/fail.
function evaluateTool(input) {
  const tool = input?.tool;
  if (!Object.hasOwn(PINNED, tool)) {
    return { status: 'fail', reason: 'неизвестный инструмент: ' + String(tool) };
  }
  if (!input.binPath || !input.binExists) {
    return {
      status: 'skip',
      reason: tool + ' не установлен (бинарь не найден) — проверка НЕ выполнена',
    };
  }
  if (input.version == null || input.version === '') {
    return { status: 'fail', reason: tool + ' не отдаёт версию — бинарь бит или не тот' };
  }
  if (String(input.version).trim() !== PINNED[tool]) {
    return {
      status: 'fail',
      reason:
        tool +
        ' версия ' +
        String(input.version).trim() +
        ' != пин ' +
        PINNED[tool] +
        ' — результат не воспроизводится',
    };
  }
  if (tool === 'nuclei') {
    if (!input.target) {
      return { status: 'skip', reason: 'nuclei: нет цели — сканировать нечего, НЕ проверено' };
    }
    if (!isLocalhostTarget(input.target)) {
      return {
        status: 'fail',
        reason: 'nuclei: цель не localhost (' + String(input.target) + ') — прод не сканируем',
      };
    }
    if (!input.rulesPath || !input.rulesExists || input.rulesEmpty) {
      return {
        status: 'skip',
        reason: 'nuclei: своих шаблонов в репозитории нет/пусты — НЕ проверено',
      };
    }
  }
  if (tool === 'opengrep') {
    if (!input.rulesPath || !input.rulesExists || input.rulesEmpty) {
      return {
        status: 'skip',
        reason: 'opengrep: правил в репозитории нет/пусты — НЕ проверено (proof-правила не в CI)',
      };
    }
    if (!input.target || input.targetExists === false) {
      return { status: 'skip', reason: 'opengrep: нет цели сканирования — НЕ проверено' };
    }
  }
  return { status: 'ready', reason: tool + ' ' + PINNED[tool] + ', предпосылки выполнены' };
}

function probeVersion(binPath) {
  const r = spawnSync(binPath, ['--version'], { encoding: 'utf8', timeout: 15000 }); // nosemgrep: blitz-no-shell-open-unchecked -- проба версии внешнего инструмента оператора, argv фиксирован, без shell
  if (r.error || r.status !== 0) return null;
  const text = String(r.stdout || '') + String(r.stderr || '');
  const m = text.match(/\d+\.\d+\.\d+/);
  return m ? m[0] : null;
}

function main(argv) {
  const tool = argv[0];
  const opts = {};
  for (let i = 1; i < argv.length; i += 2) {
    if (argv[i]?.startsWith('--')) opts[argv[i].slice(2)] = argv[i + 1];
  }
  if (!tool) {
    console.error(
      'usage: node tools/external-tools-gate.cjs nuclei|opengrep [--bin P] [--target URL] [--rules P]',
    );
    return 2;
  }
  const binPath = opts.bin || tool;
  const binExists = binPath.includes('/') ? fs.existsSync(binPath) : true;
  // Без явного --bin ищем в PATH через spawn: ENOENT = нет инструмента.
  let version = null;
  let exists = binExists;
  if (exists) {
    version = probeVersion(binPath);
    if (version == null && !binPath.includes('/')) exists = false;
  }
  // ФF-230: пустой файл/каталог правил и несуществующая цель opengrep —
  // SKIP, не READY (existsSync сам по себе ничего не доказывает).
  const rulesEmpty = (() => {
    if (!opts.rules || !fs.existsSync(opts.rules)) return false;
    try {
      const st = fs.statSync(opts.rules);
      return st.isDirectory() ? fs.readdirSync(opts.rules).length === 0 : st.size === 0;
    } catch {
      return true;
    }
  })();
  const verdict = evaluateTool({
    tool,
    binPath,
    binExists: exists,
    version,
    target: opts.target,
    targetExists: opts.target ? fs.existsSync(opts.target) : false,
    rulesPath: opts.rules,
    rulesExists: opts.rules ? fs.existsSync(opts.rules) : false,
    rulesEmpty,
  });
  if (verdict.status === 'skip') {
    console.log('SKIP ' + verdict.reason);
    return 3;
  }
  if (verdict.status === 'fail') {
    console.error('::error::external-tools-gate: ' + verdict.reason);
    return 1;
  }
  console.log('READY ' + verdict.reason + ' (сам скан — вызывающий гейт, не этот скрипт)');
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { PINNED, isLocalhostTarget, evaluateTool };
