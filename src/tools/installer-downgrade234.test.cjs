'use strict';
/* П24DN234 (QC 06:29 CET 24 Dec 2026): запрет понижения обходился
 * неканонической формой установленной версии — ведущие нули ядра
 * VersionCompare считал старше того же компонента без нулей, а
 * пробел/буква в начале уходили в запасное сравнение, где первый
 * компонент превращался в единицу. Ремонт: установленная версия
 * нормализуется (пробелы/табы в начале и префикс v — как в
 * compareVersions продукта), ядро сравнивается десятичными строками
 * по компонентам без VersionCompare и без 32-битного переполнения,
 * нечитаемая форма закрыта наглухо, как неизвестный prerelease.
 * Тест исполняет настоящий текст CheckInstalledVersion и макросов из
 * installer.nsi интерпретатором NSIS-подмножества: неизвестная
 * инструкция краснеет поименно, а не пропускается молча. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { compareVersions } = require('../ota-decisions230.js');

const ROOT = path.join(__dirname, '..', '..');
const nsiText = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');

function extractMacro(text, name) {
  const m = text.match(new RegExp('^!macro ' + name + '([^\\n]*)\\n([\\s\\S]*?)^!macroend', 'm'));
  assert.ok(m, 'макрос не найден поименно: ' + name);
  return { params: m[1].trim().split(/\s+/).filter(Boolean), body: m[2].split('\n') };
}

function extractFunction(text, name) {
  const start = text.indexOf('Function ' + name + '\n');
  assert.ok(start >= 0, 'функция не найдена поименно: ' + name);
  const end = text.indexOf('\nFunctionEnd', start);
  assert.ok(end > start, 'тело функции не закрыто поименно: ' + name);
  return text.slice(start, end).split('\n').slice(1);
}

// Токены NSIS: "строка в кавычках" или голое слово.
function tokenize(line) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|`([^`]*)`|(\S+)/g;
  let m = re.exec(line);
  while (m !== null) {
    out.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
    m = re.exec(line);
  }
  return out;
}

function expandMacros(text, lines) {
  const macros = {
    RankPrerelease: extractMacro(text, 'RankPrerelease'),
    NormalizePreNum: extractMacro(text, 'NormalizePreNum'),
  };
  let current = lines;
  for (let round = 0; round < 8; round++) {
    let changed = false;
    const next = [];
    for (const line of current) {
      const m = line.trim().match(/^!insertmacro\s+(\S+)\s*(.*)$/);
      if (!m) {
        next.push(line);
        continue;
      }
      changed = true;
      if (m[1] === 'InstallerLogLine') continue; // журнал: на вердикт не влияет
      const macro = macros[m[1]];
      assert.ok(macro, 'неизвестный макрос в CheckInstalledVersion поименно: ' + m[1]);
      const args = tokenize(m[2]);
      assert.equal(args.length, macro.params.length, 'аргументы макроса ' + m[1]);
      for (const bodyLine of macro.body) {
        let expanded = bodyLine;
        macro.params.forEach((param, i) => {
          expanded = expanded.replaceAll('${' + param + '}', args[i]);
        });
        next.push(expanded);
      }
    }
    current = next;
    if (!changed) return current;
  }
  throw new Error('раскрытие макросов не сошлось');
}

// Точная семантика WordFunc VersionCompare для случаев, которые код
// мог бы вернуть: больше ведущих нулей — компонент старше, нецифровой
// компонент после префикса '1' превращается в единицу через atoi.
function atoi32(s) {
  const m = String(s).match(/^\s*(-?\d+)/);
  return (m ? Number.parseInt(m[1], 10) : 0) | 0;
}
function nsisVersionCompare(a, b) {
  let restA = a;
  let restB = b;
  for (;;) {
    const take = (s) => {
      const dot = s.indexOf('.');
      return dot < 0 ? [s, ''] : [s.slice(0, dot), s.slice(dot + 1)];
    };
    const [ca, ra] = take(restA);
    const [cb, rb] = take(restB);
    restA = ra;
    restB = rb;
    if (ca === '' && cb === '') return 0;
    const aZero = /^0*$/.test(ca);
    const bZero = /^0*$/.test(cb);
    if (aZero && bZero) continue;
    if (aZero) return 2;
    if (bZero) return 1;
    const za = ca.match(/^0*/)[0].length;
    const zb = cb.match(/^0*/)[0].length;
    if (za !== zb) return za < zb ? 1 : 2;
    const ia = atoi32('1' + ca);
    const ib = atoi32('1' + cb);
    if (ia !== ib) return ia > ib ? 1 : 2;
  }
}

function runCheck(text, installed, core = '2.3.4', pre = '') {
  const lines = expandMacros(text, extractFunction(text, 'CheckInstalledVersion'));
  const defines = {
    VERSION_NUMERIC: core,
    VERSION_PRE: pre,
    VERSION: pre ? core + '-' + pre : core,
    APPNAME: 'Blitz Stats',
  };
  const vars = {
    $9: installed,
    $INSTDIR: 'C:\\Blitz Stats',
    $WINDIR: 'C:\\Windows',
    $OtaUpdated: '',
    $PrevRelaunchDir: '',
    $PrevInstallLocation: '',
    $PrevRelaunchSource: '',
    $PrevInstallLocationSource: '',
    $PrevRelaunchOk: '',
  };
  const expand = (token) => {
    let s = String(token);
    s = s.replace(/\$\{([A-Z_]+)\}/g, (_whole, name) => {
      assert.ok(name in defines, 'неизвестный define поименно: ' + name);
      return defines[name];
    });
    s = s.replace(/\$\(MsgDowngrade\)/g, 'downgrade');
    s = s.replaceAll('$$', '\u0001');
    s = s.replaceAll('$\\r', '\r').replaceAll('$\\n', '\n').replaceAll('$\\t', '\t');
    s = s.replace(/\$([A-Za-z_][A-Za-z0-9_]*|R\d|\d)/g, (_whole, name) => vars['$' + name] ?? '');
    return s.replaceAll('\u0001', '$');
  };
  const instructions = [];
  const labels = new Map();
  for (const raw of lines) {
    const line = raw.trim();
    if (line === '' || line.startsWith(';')) continue;
    const label = line.match(/^([A-Za-z_][\w]*):$/);
    if (label) {
      labels.set(label[1], instructions.length);
      instructions.push({ op: 'label', name: label[1] });
      continue;
    }
    const logic = line.match(/^\$\{(If|ElseIf|Else|EndIf|AndIf|OrIf)\}\s*(.*)$/);
    if (logic) {
      instructions.push({ op: logic[1], cond: logic[2] });
      continue;
    }
    const tokens = tokenize(line.replace(/\s;.*$/, ''));
    instructions.push({ op: tokens[0], args: tokens.slice(1), line });
  }
  const evalCond = (cond) => {
    const m = cond.match(/^("[^"]*"|\S+)\s*(==|!=|>=|<=|>|<)\s*("[^"]*"|\S+)$/);
    assert.ok(m, 'условие не разобрано поименно: ' + cond);
    const lhs = expand(tokenize(m[1])[0]);
    const rhs = expand(tokenize(m[3])[0]);
    const bothInt = /^-?\d+$/.test(lhs) && /^-?\d+$/.test(rhs);
    if (m[2] === '==' || m[2] === '!=') {
      const eq = bothInt ? Number(lhs) === Number(rhs) : lhs.toLowerCase() === rhs.toLowerCase(); // NSIS StrCmp без регистра
      return m[2] === '==' ? eq : !eq;
    }
    const a = atoi32(lhs);
    const b = atoi32(rhs);
    return { '>': a > b, '<': a < b, '>=': a >= b, '<=': a <= b }[m[2]];
  };
  const stack = [];
  const frames = [];
  let pc = 0;
  for (let steps = 0; steps < 200000; steps++) {
    assert.ok(pc >= 0 && pc < instructions.length, 'pc вне функции: ' + pc);
    const ins = instructions[pc];
    const active = frames.every((f) => f.active);
    if (ins.op === 'If' || ins.op === 'ElseIf') {
      // Группа условия: If/ElseIf плюс следующие AndIf/OrIf.
      const group = [ins];
      let look = pc + 1;
      while (
        look < instructions.length &&
        (instructions[look].op === 'AndIf' || instructions[look].op === 'OrIf')
      ) {
        group.push(instructions[look]);
        look++;
      }
      const kinds = new Set(group.slice(1).map((g) => g.op));
      assert.ok(kinds.size <= 1, 'смешанные AndIf/OrIf интерпретатор не гадает');
      const parentActive = ins.op === 'If' ? active : frames.slice(0, -1).every((f) => f.active);
      let cond = false;
      if (parentActive && (ins.op === 'If' || !frames[frames.length - 1].taken)) {
        const values = group.map((g) => evalCond(g.cond));
        cond = kinds.has('OrIf') ? values.some(Boolean) : values.every(Boolean);
      }
      if (ins.op === 'If') {
        frames.push({ active: parentActive && cond, taken: parentActive && cond });
      } else {
        const frame = frames[frames.length - 1];
        assert.ok(frame, 'ElseIf без If');
        frame.active = parentActive && !frame.taken && cond;
        frame.taken = frame.taken || frame.active;
      }
      pc = look;
      continue;
    }
    if (ins.op === 'Else') {
      const frame = frames[frames.length - 1];
      assert.ok(frame, 'Else без If');
      const parentActive = frames.slice(0, -1).every((f) => f.active);
      frame.active = parentActive && !frame.taken;
      frame.taken = true;
      pc++;
      continue;
    }
    if (ins.op === 'EndIf') {
      frames.pop();
      pc++;
      continue;
    }
    if (!active) {
      pc++;
      continue;
    }
    const jump = (name) => {
      if (name === '0') return pc + 1;
      assert.ok(labels.has(name), 'метка не найдена поименно: ' + name);
      frames.length = 0; // все метки функции — верхнего уровня
      return labels.get(name);
    };
    switch (ins.op) {
      case 'label':
        pc++;
        break;
      case 'Push':
        stack.push(vars[ins.args[0]] ?? '');
        pc++;
        break;
      case 'Pop':
        assert.ok(stack.length > 0, 'Pop из пустого стека');
        vars[ins.args[0]] = stack.pop();
        pc++;
        break;
      case 'StrCpy': {
        const src = expand(ins.args[1]);
        const maxLen = ins.args[2] === undefined ? '' : expand(ins.args[2]);
        const offset = ins.args[3] === undefined ? 0 : Number(expand(ins.args[3]));
        vars[ins.args[0]] =
          maxLen === '' ? src.slice(offset) : src.slice(offset, offset + Number(maxLen));
        pc++;
        break;
      }
      case 'StrLen':
        vars[ins.args[0]] = String(expand(ins.args[1]).length);
        pc++;
        break;
      case 'IntOp': {
        const a = atoi32(expand(ins.args[1]));
        const b = atoi32(expand(ins.args[3]));
        const ops = {
          '+': a + b,
          '-': a - b,
          '*': a * b,
          '&': a & b,
          '|': a | b,
        };
        assert.ok(ins.args[2] in ops, 'IntOp не поддержан поименно: ' + ins.line);
        vars[ins.args[0]] = String(ops[ins.args[2]] | 0);
        pc++;
        break;
      }
      case 'StrCmp': {
        const eq = expand(ins.args[0]).toLowerCase() === expand(ins.args[1]).toLowerCase();
        const target = eq ? ins.args[2] : ins.args[3];
        pc = target === undefined ? pc + 1 : jump(target);
        break;
      }
      case 'Goto':
        pc = jump(ins.args[0]);
        break;
      case 'Return':
        assert.equal(stack.length, 0, 'стек регистров не сбалансирован на Return');
        return 'allow';
      case 'Abort':
        return 'block';
      case 'MessageBox':
      case 'Exec':
        pc++;
        break;
      case 'Call':
        assert.equal(ins.args[0], 'RelaunchPrevCopy', 'чужой Call поименно: ' + ins.line);
        pc++;
        break;
      case 'IfFileExists':
        pc = jump(ins.args[2] ?? '0'); // файлов в тесте нет
        break;
      case '$' + '{VersionCompare}':
        vars[ins.args[2]] = String(nsisVersionCompare(expand(ins.args[0]), expand(ins.args[1])));
        pc++;
        break;
      default:
        assert.fail('неизвестная инструкция поименно: ' + ins.line);
    }
  }
  throw new Error('CheckInstalledVersion не завершилась за лимит шагов');
}

const ALLOW = [
  '',
  '2.3.3',
  '2.3.4',
  '02.3.3',
  '2.03.3',
  '2.3.03',
  '00.00.00',
  ' 2.3.3',
  '\t2.3.3',
  'v2.3.3',
  'V2.3.3', // NSIS StrCmp без регистра: V срезается как v
  ' v2.3.3',
  '2.3.4-beta.1',
  '02.3.4-beta.01',
  '2.3.3.9',
  '2.3.4.0',
  '2.3.4.00',
  '2.3',
  '1.9.9',
  '2.3.4 (64-bit)',
  '2.3.4\r\n',
  '2.3.3-beta.99',
];
const BLOCK = [
  '2.3.5',
  '02.3.5',
  '2.03.5',
  '2.3.05',
  '02.03.05',
  ' 2.3.5',
  '\t2.3.5',
  'v2.3.5',
  ' v2.3.5',
  'V2.3.5',
  'x2.3.5',
  '"2.3.5"',
  '-2.3.5',
  '2.3.5-beta.1',
  '02.3.5-beta.1',
  '2.3.4.1',
  '2.3.4.01',
  '3',
  '2.4',
  '99999999999999999999.0.0',
  '2.3.4294967297',
  '2..5',
  '.2.3.5',
  '2.3.',
  'garbage',
  '2.3.x',
  '2.3.5+build',
  '   ',
  'v',
  '2.3.5 foo',
  '2.3.5\r\n',
];

test('П24DN234: неканоническая установленная версия не обходит запрет понижения', () => {
  for (const installed of ALLOW) {
    assert.equal(
      runCheck(nsiText, installed),
      'allow',
      'установленная ' + JSON.stringify(installed) + ' при установщике 2.3.4',
    );
  }
  for (const installed of BLOCK) {
    assert.equal(
      runCheck(nsiText, installed),
      'block',
      'установленная ' + JSON.stringify(installed) + ' при установщике 2.3.4',
    );
  }
});

test('П24DN234: prerelease-установщик — та же нормализация ядра и номера', () => {
  const cases = [
    ['2.3.4-beta.1', 'allow'],
    ['02.3.4-beta.01', 'allow'],
    ['2.3.4-beta.2', 'allow'],
    ['2.3.4', 'block'],
    ['02.3.4', 'block'],
    ['2.3.4-beta.3', 'block'],
    ['2.3.4-beta.03', 'block'],
    [' 2.3.4-rc.1', 'block'],
    ['v2.3.4-beta.9', 'block'],
    ['2.3.5-beta.1', 'block'],
  ];
  for (const [installed, want] of cases) {
    assert.equal(
      runCheck(nsiText, installed, '2.3.4', 'beta.2'),
      want,
      'установленная ' + JSON.stringify(installed) + ' при установщике 2.3.4-beta.2',
    );
  }
});

test('П24DN234 seeded: без нормализации компонента ядра обход возвращается', () => {
  const seeded = nsiText.replace(
    '!insertmacro NormalizePreNum $R9 $5 coreinst',
    '; seeded: нормализация компонента убрана',
  );
  assert.ok(seeded !== nsiText, 'seeded-подмена не применилась');
  assert.equal(runCheck(seeded, '02.3.5'), 'allow', 'seeded обязан пропускать понижение');
  assert.equal(runCheck(nsiText, '02.3.5'), 'block');
});

test('П24DN234: все пути запрета понижения идут через одну проверку поименно', () => {
  assert.equal(
    (nsiText.match(/Call CheckInstalledVersion/g) || []).length,
    6,
    'шесть вызовов: реестр x4, маркер TryPrevDir, маркер ручной папки',
  );
  assert.equal(
    (
      nsiText.match(
        /ReadRegStr \$9 HK(LM|CU) "\$\{UNINST_KEY\}" "DisplayVersion"\n\s*Call CheckInstalledVersion/g,
      ) || []
    ).length,
    4,
    'четыре вида реестра поименно',
  );
  assert.equal(
    (nsiText.match(/StrCpy \$9 \$4 "" 12/g) || []).length,
    2,
    'два маркера папки поименно',
  );
  const fn = extractFunction(nsiText, 'CheckInstalledVersion').join('\n');
  assert.ok(!fn.includes('$' + '{VersionCompare}'), 'VersionCompare в проверке остался');
  assert.ok(!fn.includes('civ_fallback'), 'запасное сравнение мусором осталось');
  const portable = fs.readFileSync(path.join(ROOT, 'portable.nsi'), 'utf8');
  assert.ok(
    !portable.includes('CheckInstalledVersion'),
    'portable поверх установленной не ставится — отдельной проверки нет поименно',
  );
});

test('П24DN234: OTA-сравнение продукта — те же формы не проходят как старше', () => {
  // Канал: ведущие нули и чужая буква — не версия (NaN, вызывающие
  // места fail-closed), пробелы и v нормализуются как в установщике.
  assert.ok(Number.isNaN(compareVersions('02.3.5', '2.3.4')));
  assert.ok(Number.isNaN(compareVersions('V2.3.5', '2.3.4')));
  assert.ok(Number.isNaN(compareVersions('x2.3.5', '2.3.4')));
  assert.equal(compareVersions(' 2.3.5 ', '2.3.4'), 1);
  assert.equal(compareVersions('v2.3.5', '2.3.4'), 1);
  assert.equal(compareVersions('2.3.5', '2.3.4'), 1);
});
