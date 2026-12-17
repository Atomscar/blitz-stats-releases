'use strict';
// gates-internal-skip230.cjs — A15: внутренний SKIP шага gates не
// прячется за OK шага (аудит gates 13 Dec 2026). prepackage печатает
// [SKIP] registry-proof/manual-checklist при exit 0, pstat230 —
// semgrep/ast-grep SKIP при exit 0. Парсер достаёт имена для note и
// итога gates: «13/13» без оговорки эти проверки не доказывает.
function parseInternalSkips(name, out) {
  const text = String(out || '');
  const names = [];
  if (name === 'prepackage') {
    for (const line of text.split('\n')) {
      const m = line.match(/^\[SKIP\]\s+(\S+)/);
      if (m) names.push(m[1]);
    }
  } else if (name === 'pstat230') {
    for (const line of text.split('\n')) {
      const m = line.match(/^(semgrep|ast-grep):\s+SKIP\b/);
      if (m) names.push(m[1]);
    }
  }
  return { count: names.length, names };
}
function internalSkipNote(name, out) {
  const skips = parseInternalSkips(name, out);
  if (!skips.count) return '';
  return (
    'внутренний SKIP=' +
    skips.count +
    ' (' +
    skips.names.join(', ') +
    '): OK шага их НЕ доказывает, нужен strict/CI отдельно'
  );
}

module.exports = { parseInternalSkips, internalSkipNote };
