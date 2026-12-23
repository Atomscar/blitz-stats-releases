'use strict';
/*
 * prun230.cjs — ПRUN1/3/4/7-230 (волна установщика 103, 13 Dec 2026).
 * Локальная, проверяемая часть Windows-матриц: планы, парсеры и
 * fail-closed вердикты evidence. Сам Windows-прогон (WER, ProcDump,
 * GPU/DPI/suspend/RDP, отправка бинарей в AV) здесь НЕ имитируется:
 * без evidence вердикт красный/unknown, а не зелёный.
 * Секреты не читаются, сеть не используется, канал OTA не трогается.
 */
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

// ---------- ПRUN1: minidump + символикация ----------
function isMinidump(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 32) return false;
  // MINIDUMP_HEADER.Signature = 'MDMP' (0x504D444D, little-endian).
  return buf.readUInt32LE(0) === 0x504d444d;
}

function symbolicationPlan(opts) {
  const o = opts || {};
  const problems = [];
  if (!o.electronVersion) problems.push('версия Electron дампа неизвестна');
  if (!o.packageElectronVersion) problems.push('версия Electron пакета неизвестна');
  if (
    o.electronVersion &&
    o.packageElectronVersion &&
    String(o.electronVersion) !== String(o.packageElectronVersion)
  ) {
    problems.push(
      'символы чужой версии Electron: дамп ' +
        o.electronVersion +
        ', пакет ' +
        o.packageElectronVersion,
    );
  }
  if (!o.dumpPath) problems.push('нет пути к minidump');
  if (!o.symbolsDir) problems.push('нет каталога Breakpad-символов');
  return {
    ok: problems.length === 0,
    problems,
    // План, а не запуск: rust-minidump в дерево не вендорится, ставится
    // на Windows-стенде; символы — по точной версии Electron в evidence.
    steps: [
      'Проверить сигнатуру MDMP и версию Electron дампа против package.json.',
      'Скачать Breakpad-символы Electron ровно этой версии в отдельный каталог evidence.',
      'minidump-stackwalk --symbols-path <symbolsDir> <dumpPath> > stackwalk.txt',
      'Положить dump, stackwalk.txt и версию Electron в evidence bundle одним набором.',
    ],
    evidence: ['minidump', 'stackwalk.txt', 'electron-version.txt'],
  };
}

// ---------- ПRUN3: WER LocalDumps + ProcDump + Event Log + CFA ----------
function werLocalDumpsPlan(exeName, dumpFolder) {
  const name = String(exeName || '');
  const folder = String(dumpFolder || '');
  const problems = [];
  if (!/^[A-Za-z0-9 ._-]+\.exe$/i.test(name)) problems.push('имя exe для WER некорректно');
  if (!/^[A-Za-z]:\\/.test(folder))
    problems.push('DumpFolder должен быть абсолютным Windows-путём');
  return {
    ok: problems.length === 0,
    problems,
    // HKLM: запись требует admin на стенде smoke, приложение само себе
    // WER не настраивает и не должно.
    registryKey: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\Windows Error Reporting\\LocalDumps\\' + name,
    values: { DumpType: 2, DumpCount: 5, DumpFolder: folder },
    cleanup: 'Удалить ключ LocalDumps\\' + name + ' после smoke, дампы — в evidence.',
  };
}

function procdumpCommand(opts) {
  const o = opts || {};
  const problems = [];
  for (const [label, v] of [
    ['procdumpPath', o.procdumpPath],
    ['dumpFolder', o.dumpFolder],
  ]) {
    if (!/^[A-Za-z]:\\/.test(String(v || ''))) {
      problems.push(label + ' должен быть абсолютным Windows-путём (не голое имя из PATH)');
    }
  }
  if (!/^[A-Za-z0-9 ._-]+\.exe$/i.test(String(o.exeName || ''))) {
    problems.push('имя exe для ProcDump некорректно');
  }
  return {
    ok: problems.length === 0,
    problems,
    // -ma полный дамп, -e по исключению, -w ждать запуска процесса.
    argv: problems.length
      ? []
      : [o.procdumpPath, '-accepteula', '-ma', '-e', '-w', o.exeName, o.dumpFolder],
  };
}

// Оракул журнала событий: текст/экспорт wevtutil. Падение приложения
// (Application Error 1000, Windows Error Reporting 1001 по нашему exe),
// блокировка CodeIntegrity 3077/3089 и CFA block 1123 — красный smoke.
// CFA audit 1124 — предупреждение: в AuditMode блокировки ещё нет, но
// при включении CFA сценарий сломается. Пустой/непонятный вход —
// unknown, не «чисто».
// Фаза 44 фронт B: wevtutil/Node stdout через PowerShell Out-File
// давал mojibake русского (UTF-8, прочитанный как OEM-кодовая
// страница) и NUL-байты в eventlog.txt (артефакт buyer-audit #30).
// Файлы evidence пишет сам Node в UTF-8, пайп PowerShell не участвует.
function cleanEventLogText(text) {
  return String(text == null ? '' : text).replace(/\0/g, '');
}
function decodeEventLogBuffer(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf || ''), 'utf8');
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe)
    return cleanEventLogText(b.toString('utf16le'));
  return cleanEventLogText(b.toString('utf8'));
}
function writePlan(outFile) {
  const data = plan();
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(data, null, 2) + '\n', 'utf8');
  return data;
}
function captureEventLog(outFile, runner) {
  const run =
    runner ||
    (() =>
      spawnSync('wevtutil', ['qe', 'Application', '/c:200', '/f:text'], {
        maxBuffer: 64 * 1024 * 1024,
      }));
  let text = '';
  try {
    const r = run();
    text = decodeEventLogBuffer(r?.stdout);
    if (!text.trim() && r?.error) text = 'wevtutil error: ' + r.error.message + '\n';
  } catch (e) {
    text = 'wevtutil error: ' + e.message + '\n';
  }
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(outFile, text, 'utf8');
  return parseEventLogOracle(text);
}
function parseEventLogOracle(rawText) {
  const text = cleanEventLogText(rawText);
  if (typeof rawText !== 'string' || !text.trim()) {
    return { status: 'unknown', ok: false, findings: ['журнал событий не получен'] };
  }
  const findings = [];
  // C17-230: wevtutil /f:text даёт событие многострочным блоком
  // (Provider Name / Event ID / описание с именем exe — разные
  // строки). Построчная проверка «код + наше имя в одной строке»
  // давала ложный зелёный: SAC/CFA/краш не ловились. Разбираем по
  // блокам Event[...]; без маркеров — прежний построчный режим.
  const blocks = /Event\[\d+\]:/.test(text)
    ? text.split(/(?=Event\[\d+\]:)/).filter((b) => b.trim())
    : text.split(/\r?\n/);
  let sawRecord = false;
  for (const line of blocks) {
    if (/Event\[|EventID|Event ID|Provider Name|Log Name/i.test(line)) sawRecord = true;
    const ours = /Blitz Stats|BlitzStats/i.test(line);
    if (ours && /\b1000\b|Application Error/i.test(line)) {
      findings.push(
        'Application Error по Blitz Stats: ' + line.replace(/\s+/g, ' ').trim().slice(0, 160),
      );
    }
    if (/\b(3077|3089)\b|CodeIntegrity/i.test(line) && ours) {
      findings.push(
        'CodeIntegrity/SAC блокировка: ' + line.replace(/\s+/g, ' ').trim().slice(0, 160),
      );
    }
    if (/\b1123\b/.test(line) && ours) {
      findings.push(
        'Controlled Folder Access заблокировал доступ: ' +
          line.replace(/\s+/g, ' ').trim().slice(0, 160),
      );
    }
    if (/\b1124\b/.test(line) && ours) {
      findings.push(
        'CFA AuditMode: доступ был бы заблокирован: ' +
          line.replace(/\s+/g, ' ').trim().slice(0, 160),
      );
    }
  }
  if (!sawRecord && findings.length === 0) {
    return { status: 'unknown', ok: false, findings: ['в экспорте нет записей событий'] };
  }
  const hard = findings.filter((f) => !f.startsWith('CFA AuditMode'));
  return {
    status: hard.length ? 'fail' : findings.length ? 'warn' : 'ok',
    ok: hard.length === 0,
    findings,
  };
}

function cfaVerdict(state) {
  const s = String(state == null ? 'unknown' : state)
    .trim()
    .toLowerCase();
  if (s === 'audit') {
    return {
      status: 'warn',
      detail: 'CFA в AuditMode: блокировок нет, события 1124 собирать в smoke.',
    };
  }
  if (s === 'block' || s === 'on') {
    return {
      status: 'warn',
      detail:
        'CFA включён: экспорт/реплеи в защищённые папки могут блокироваться, нужна инструкция allow-app.',
    };
  }
  if (s === 'off')
    return { status: 'ok', detail: 'CFA выключен на этом стенде; сценарий CFA этим не доказан.' };
  return { status: 'unknown', detail: 'Состояние CFA не прочитано — проверка не выполнена.' };
}

// ---------- ПRUN4: GPU/DPI/suspend/RDP матрица ----------
const GPU_DPI_MATRIX = [
  { id: 'gpu-default', what: 'GPU по умолчанию, главный экран и виджет' },
  { id: 'gpu-disabled', what: '--disable-gpu: старт, виджет, попап без GPU' },
  { id: 'gpu-swiftshader', what: 'Программный рендер (SwiftShader) без падения' },
  { id: 'dpi-100-150', what: 'Два монитора 100% и 150%: виджет/попап размер ±2px' },
  { id: 'dpi-200', what: 'Масштаб 200%: текст и кнопки не обрезаны' },
  { id: 'suspend-resume', what: 'Сон и пробуждение: сессия/виджет живы, store сохранён' },
  { id: 'rdp-connect', what: 'RDP подключение: окна на живом дисплее, размер сохранён' },
  { id: 'rdp-disconnect', what: 'RDP отключение/переподключение: нет окон вне экрана' },
];

function matrixVerdict(evidence) {
  const ev = evidence && typeof evidence === 'object' ? evidence : {};
  const missing = [];
  const failed = [];
  for (const row of GPU_DPI_MATRIX) {
    if (ev[row.id] === true) continue;
    if (ev[row.id] === false) failed.push(row.id);
    else missing.push(row.id);
  }
  return { ok: missing.length === 0 && failed.length === 0, missing, failed };
}

// ---------- ПRUN7: AV-матрица внутренних бинарей ----------
function avMatrixVerdict(binaries, results, maxSubmitBytes) {
  const list = Array.isArray(binaries) ? binaries : [];
  const res = results && typeof results === 'object' ? results : {};
  const limit = Number.isSafeInteger(maxSubmitBytes) && maxSubmitBytes > 0 ? maxSubmitBytes : null;
  const problems = [];
  if (!list.length) problems.push('список внутренних бинарей пуст');
  if (!limit) problems.push('предел размера отправки в AV не зафиксирован');
  for (const b of list) {
    const name = b?.name;
    if (!name || !Number.isSafeInteger(b.size) || b.size <= 0) {
      problems.push('бинарь без имени/размера: ' + String(name));
      continue;
    }
    if (limit && b.size > limit) {
      problems.push(
        name +
          ': ' +
          b.size +
          ' байт выше предела отправки ' +
          limit +
          ' — ручная проверка, не зелёный пропуск',
      );
      continue;
    }
    const r = res[name];
    if (!r || typeof r !== 'object') {
      problems.push(name + ': нет результата Jotti/MetaDefender');
      continue;
    }
    if (!Number.isSafeInteger(r.malicious) || r.malicious < 0) {
      problems.push(name + ': результат AV без числа malicious');
    } else if (r.malicious > 0) {
      problems.push(name + ': malicious=' + r.malicious);
    }
    if (!r.sha256 || !/^[0-9a-f]{64}$/i.test(String(r.sha256))) {
      problems.push(name + ': результат AV не привязан к SHA-256 бинаря');
    }
  }
  return { ok: problems.length === 0, problems };
}

function plan() {
  return {
    prun1: symbolicationPlan({}),
    prun3: {
      wer: werLocalDumpsPlan('Blitz Stats.exe', 'C:\\BlitzEvidence\\dumps'),
      procdump: procdumpCommand({
        procdumpPath: 'C:\\BlitzTools\\procdump.exe',
        exeName: 'Blitz Stats.exe',
        dumpFolder: 'C:\\BlitzEvidence\\dumps',
      }),
      eventLog: 'wevtutil qe Application /c:200 /f:text — оракул parseEventLogOracle',
      cfa: cfaVerdict('unknown'),
    },
    prun4: GPU_DPI_MATRIX,
    prun7:
      'Каждый внутренний .exe/.dll: SHA-256 + Jotti/MetaDefender, предел размера зафиксировать до отправки.',
  };
}

if (require.main === module) {
  const cmd = process.argv[2];
  if (cmd === 'plan' && process.argv[3] === '--out' && process.argv[4]) {
    writePlan(process.argv[4]);
    console.log('prun-plan written: ' + process.argv[4]);
  } else if (cmd === 'plan') {
    console.log(JSON.stringify(plan(), null, 2));
  } else if (cmd === 'eventlog-capture' && process.argv[3]) {
    const verdict = captureEventLog(process.argv[3]);
    console.log(JSON.stringify(verdict));
    process.exit(verdict.status === 'fail' ? 1 : verdict.status === 'unknown' ? 3 : 0);
  } else if (cmd === 'eventlog' && process.argv[3]) {
    const verdict = parseEventLogOracle(fs.readFileSync(process.argv[3], 'utf8'));
    console.log(JSON.stringify(verdict));
    process.exit(verdict.status === 'fail' ? 1 : verdict.status === 'unknown' ? 3 : 0);
  } else if (cmd === 'matrix' && process.argv[3]) {
    const verdict = matrixVerdict(JSON.parse(fs.readFileSync(process.argv[3], 'utf8')));
    console.log(JSON.stringify(verdict));
    process.exit(verdict.ok ? 0 : 1);
  } else {
    console.error(
      'usage: node tools/prun230.cjs plan [--out <file>]|eventlog <file>|eventlog-capture <file>|matrix <evidence.json>',
    );
    process.exit(2);
  }
}

module.exports = {
  isMinidump,
  symbolicationPlan,
  werLocalDumpsPlan,
  procdumpCommand,
  parseEventLogOracle,
  cleanEventLogText,
  decodeEventLogBuffer,
  writePlan,
  captureEventLog,
  cfaVerdict,
  GPU_DPI_MATRIX,
  matrixVerdict,
  avMatrixVerdict,
  plan,
  _path: path,
};
