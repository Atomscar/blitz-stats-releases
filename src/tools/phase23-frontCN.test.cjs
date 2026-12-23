// phase23-frontCN.test.cjs — ремонт DH1339-HO/HP/HQ (фаза 23, фронт CN).
// 14 дефектов поименно: HO01–HO05, HP1339-01..03, HQ01–HQ06.
// Proof-файлы hidden_files/test-frontDH-{HO,HP,HQ}-1339-230.js — полный
// набор утверждений; здесь unit-закрепление классов в деревьях exe+web.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web'); // фаза32 H: как остальные, не homedir
const read = (p) => fs.readFileSync(p, 'utf8');
const installer = read(path.join(ROOT, 'installer.nsi'));
const exeHtml = read(path.join(SRC, 'renderer', 'index.html'));
const webHtml = test.readNeighbour(path.join(WEB, 'index.html'));
const toast = read(path.join(SRC, 'renderer', 'toast.html'));
const buildMakensis = require('./build-makensis.cjs');
const delta = require('../delta-blockmap.js');
const ota = require('../ota-max230.js');
const SectionA = require('../section-a.js');
const A13 = require('../section-a13.js');
const Shot = require('../screenshot230.js');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'frontcn-'));
}

test('HO01: ассоциации регистрирует NSIS, удаление и откат — только свои', () => {
  const pkg = JSON.parse(read(path.join(SRC, 'package.json')));
  const declared = pkg.build.fileAssociations.map((f) => f.ext).sort();
  const registered = [...installer.matchAll(/!insertmacro RegisterFileAssoc (\S+) /g)]
    .map((m) => m[1])
    .sort();
  assert.deepEqual(registered, declared);
  assert.match(installer, /Classes\\\.wotbreplay|OpenWithProgids/);
  assert.match(installer, /!macro UnDeleteFileAssoc/);
  assert.match(installer, /UnCheckValueOurs[^\n]*PROGID[^\n]*shell\\open\\command/);
  assert.match(installer, /rw_restore_caps232:/); // Ф31+П23CAP232: метка восстановления снимка поименно, не откат только по протоколу
  assert.match(installer, /rw_rollback_proto/);
  assert.match(installer, /rw_rollback_protocol/);
  // Чужое значение по умолчанию не крадём: только пустое или своё.
  assert.match(installer, /\$\{If\} \$0 == ""\s*\n\s*\$\{OrIf\} \$0 == "\$\{PROGID\}"/);
});

test('HO02: манифест сверяется по версии и подписи, битый останавливает', () => {
  const root = tmpDir();
  const appRoot = tmpDir();
  const resDir = path.join(root, 'dist', 'win-unpacked', 'resources');
  fs.mkdirSync(resDir, { recursive: true });
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
  fs.writeFileSync(
    path.join(appRoot, 'main.js'),
    "const LATEST_YML_PUBLIC_KEY_PEM = '" + publicPem.replace(/\n/g, '\\n') + "';\n",
  );
  const manifest = { app: 'blitz-stats', kind: 'integrity-manifest', version: '2.3.0' };
  const bytes = Buffer.from(JSON.stringify(manifest));
  const sig = crypto.sign(null, bytes, privateKey).toString('base64');
  fs.writeFileSync(path.join(resDir, 'integrity-manifest.json'), bytes);
  fs.writeFileSync(path.join(resDir, 'integrity-manifest.json.sig'), sig + '\n');
  assert.deepEqual(buildMakensis.checkIntegrityManifest(root, { version: '2.3.0' }, appRoot), {
    version: '2.3.0',
  });
  // Seeded negative: устаревшая версия и битая подпись — отказ.
  assert.throws(
    () => buildMakensis.checkIntegrityManifest(root, { version: '2.3.1' }, appRoot),
    /версия манифеста/,
  );
  fs.writeFileSync(
    path.join(resDir, 'integrity-manifest.json.sig'),
    Buffer.alloc(64, 1).toString('base64'),
  );
  assert.throws(
    () => buildMakensis.checkIntegrityManifest(root, { version: '2.3.0' }, appRoot),
    /подпись манифеста/,
  );
});

test('HO03: известные файлы backup знают манифест, гейт сверяет с dist', () => {
  const subtree = installer.slice(
    installer.indexOf('Function CheckBackupSubtreeExtras'),
    installer.indexOf('Function MoveBackExtras'),
  );
  assert.ok(subtree.includes('"integrity-manifest.json"'));
  assert.ok(subtree.includes('"integrity-manifest.json.sig"'));
  const ok = buildMakensis.checkBackupKnownList(ROOT);
  assert.ok(ok.known.includes('integrity-manifest.json'));
  // Seeded negative: новый файл resources без списка — гейт красный.
  const root = tmpDir();
  fs.mkdirSync(path.join(root, 'dist', 'win-unpacked', 'resources'), { recursive: true });
  fs.writeFileSync(path.join(root, 'installer.nsi'), installer);
  fs.writeFileSync(path.join(root, 'dist', 'win-unpacked', 'resources', 'new-file.bin'), 'x');
  assert.throws(() => buildMakensis.checkBackupKnownList(root), /new-file\.bin/);
});

test('HO04: канал только с чужой аркой не выбирается, своя и нейтральная — да', () => {
  const sha = Buffer.alloc(64, 7).toString('base64');
  const yml = (name) =>
    [
      'version: 2.3.0',
      'files:',
      '  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/' + name,
      '    sha512: ' + sha,
      '    size: 90000000',
      '    blockMapSize: 1000',
      'path: ' + name,
      'sha512: ' + sha,
      "releaseDate: '2026-12-14T00:00:00.000Z'",
      '',
    ].join('\n');
  const foreign = process.arch === 'arm64' ? 'x64' : 'arm64';
  const parsedForeign = delta.parseLatestYml(yml('BlitzStats-Setup-2.3.0-' + foreign + '.exe'));
  assert.ok(!String(parsedForeign.url || '').includes('-' + foreign + '.exe'));
  const parsedNeutral = delta.parseLatestYml(yml('BlitzStats-Setup-2.3.0.exe'));
  assert.ok(String(parsedNeutral.url).endsWith('BlitzStats-Setup-2.3.0.exe'));
  const parsedOwn = delta.parseLatestYml(yml('BlitzStats-Setup-2.3.0-' + process.arch + '.exe'));
  assert.ok(String(parsedOwn.url).includes('-' + process.arch + '.exe'));
  const base = 'https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/';
  assert.equal(ota.channelAssetMatchesVersion(base + 'BlitzStats-Setup-2.3.0.exe', '2.3.0'), true);
  assert.equal(
    ota.channelAssetMatchesVersion(
      base + 'BlitzStats-Setup-2.3.0-' + process.arch + '.exe',
      '2.3.0',
    ),
    true,
  );
  assert.equal(
    ota.channelAssetMatchesVersion(base + 'BlitzStats-Setup-2.3.0-' + foreign + '.exe', '2.3.0'),
    false,
  );
});

test('HO05: генератор канала принимает I386-стаб, dist exe обязан быть x64', () => {
  const makeLatest = read(path.join(SRC, 'tools', 'make-latest-yml.js'));
  assert.ok(!/readUInt16LE\(peOff \+ 4\) === 0x8664/.test(makeLatest));
  assert.match(makeLatest, /\[0x014c, 0x8664\]\.includes/);
  const pe = (machine) => {
    // DH0224D17: версия — настоящий RT_VERSION ресурс (как build-makensis
    // test), голая подстрока '2.3.0' гейт версии больше не доказывает.
    const buf = Buffer.alloc(4096);
    buf[0] = 0x4d;
    buf[1] = 0x5a;
    buf.writeUInt32LE(0x80, 0x3c);
    buf.write('PE\0\0', 0x80, 'latin1');
    buf.writeUInt16LE(machine, 0x84);
    buf.writeUInt16LE(1, 0x80 + 6);
    buf.writeUInt16LE(240, 0x80 + 20);
    const opt = 0x80 + 24;
    buf.writeUInt16LE(0x20b, opt);
    buf.writeUInt32LE(0x1000, opt + 112 + 16);
    buf.writeUInt32LE(0x200, opt + 112 + 20);
    const sect = opt + 240;
    buf.writeUInt32LE(0x200, sect + 8);
    buf.writeUInt32LE(0x1000, sect + 12);
    buf.writeUInt32LE(0x200, sect + 16);
    buf.writeUInt32LE(0x400, sect + 20);
    const resDir = (off, name, target) => {
      buf.writeUInt16LE(1, off + 14);
      buf.writeUInt32LE(name, off + 16);
      buf.writeUInt32LE(target, off + 20);
    };
    resDir(0x400, 16, 0x80000018);
    resDir(0x418, 1, 0x80000030);
    resDir(0x430, 0x409, 0x48);
    // Ф56P: заголовок + VS_VERSION_INFO, как Electron/resedit.
    const parts = [Buffer.alloc(6), Buffer.from('VS_VERSION_INFO\0', 'utf16le')];
    let len = parts[0].length + parts[1].length;
    for (const key of ['FileVersion', 'ProductVersion']) {
      const kb = Buffer.from(key + '\0', 'utf16le');
      parts.push(kb);
      len += kb.length;
      const pad = (4 - (len % 4)) % 4;
      if (pad) parts.push(Buffer.alloc(pad));
      len += pad;
      const vb = Buffer.from('2.3.0.0\0', 'utf16le');
      parts.push(vb);
      len += vb.length;
    }
    const versionData = Buffer.concat(parts);
    versionData.writeUInt16LE(versionData.length, 0);
    versionData.writeUInt16LE(0x34, 2);
    versionData.copy(buf, 0x500);
    buf.writeUInt32LE(0x1100, 0x448);
    buf.writeUInt32LE(versionData.length, 0x44c);
    return buf;
  };
  const dir = tmpDir();
  const exe64 = path.join(dir, 'app64.exe');
  const exe32 = path.join(dir, 'app32.exe');
  fs.writeFileSync(exe64, pe(0x8664));
  fs.writeFileSync(exe32, pe(0x014c));
  assert.equal(buildMakensis.checkDistExeVersion(exe64, '2.3.0'), true);
  assert.throws(() => buildMakensis.checkDistExeVersion(exe32, '2.3.0'), /не PE x64/);
});

test('HP1339-01: число перед подписью читается верно, обычный порядок цел', () => {
  const shifted = A13.parseResultScreen('Победа 3056 Урон 1234 Опыт 23456 Кредиты 3 Фраги');
  assert.deepEqual(
    [shifted.damage, shifted.xp, shifted.credits, shifted.frags, shifted.confidence],
    [3056, 1234, 23456, 3, 'high'],
  );
  const entry = A13.buildPreliminaryEntry(shifted, '2026-12-14T12:00:00.000Z');
  assert.deepEqual([entry.damage, entry.xp, entry.credits], [3056, 1234, 23456]);
  const normal = A13.parseResultScreen('Победа Урон 3056 Опыт 1234 Кредиты 23456 Фраги 3');
  assert.deepEqual(
    [normal.damage, normal.xp, normal.credits, normal.frags],
    [3056, 1234, 23456, 3],
  );
  const en = SectionA.parseBattleResultText('Victory 3056 Damage 1234 Experience 23456 Credits');
  assert.deepEqual([en.damage, en.xp, en.credits], [3056, 1234, 23456]);
  // Имя танка с цифрой перед подписями обычный порядок не ломает.
  const withTank = SectionA.parseBattleResultText(
    'Победа ИС-7 Урон 3200 Фраги 3 Опыт 1100 Кредиты 45000 Медали Воин',
  );
  assert.deepEqual(
    [withTank.damage, withTank.frags, withTank.xp, withTank.credits],
    [3200, 3, 1100, 45000],
  );
  // Две пары неоднозначны: честный null вместо сдвинутой догадки.
  const ambiguous = SectionA.parseBattleResultText('Победа 3056 Урон 1234 Опыт');
  assert.deepEqual([ambiguous.damage, ambiguous.xp], [null, null]);
});

test('HP1339-02: квалифицированные опыт и кредиты не отравляют основное поле', () => {
  const cases = [
    'Победа Урон 3056 Опыт 1234 Свободный опыт 50 Кредиты 23456',
    'Победа Урон 3056 Опыт 1234 Бонусный опыт 500 Кредиты 23456',
    'Победа Урон 3056 Базовый опыт 800 Опыт 1234 Кредиты 23456',
    'Победа Урон 3056 Опыт 1234 Кредиты 23456 Дополнительные кредиты 5000',
    'Победа Урон 3056 Опыт 1234 Премиум кредиты 5000 Кредиты 23456',
    'Victory Damage 3056 Free experience 50 Experience 1234 Premium credits 5000 Credits 23456',
  ];
  for (const text of cases) {
    const parsed = SectionA.parseBattleResultText(text);
    assert.equal(parsed.xp, 1234, text);
    assert.equal(parsed.credits, 23456, text);
  }
});

test('HP1339-03: гомоглифы в исходе, подписях, probe и медалях свёрнуты', () => {
  const win = A13.parseResultScreen('П\u006fбеда Урон 3056 Опыт 1234 Кредиты 23456');
  assert.deepEqual([win.win, win.isResult], [true, true]);
  assert.equal(SectionA.parseBattleResultText('Победа Ур\u006fн 3056 Опыт 1234').damage, 3056);
  assert.equal(SectionA.parseBattleResultText('Победа Урон 3056 \u004fпыт 1234').xp, 1234);
  assert.equal(Shot.probeLooksLikeResult('П\u006fбеда Ур\u006fн \u004fпыт'), true);
  assert.ok(A13.parseMedals('Победа В\u006fин').includes('Воин'));
  // Чистая латиница и отрицания не ослаблены.
  assert.equal(SectionA.parseBattleResultText('Victory Damage 3056 Experience 1234').damage, 3056);
  assert.equal(SectionA.parseBattleResultText('Не победа Урон 3056 Опыт 1234').win, null);
  assert.equal(
    A13.parseResultScreen('П\u006fбеда будет наша! Урон 3056 Опыт 1234').isResult,
    false,
  );
});

test('HQ01/HQ02: кнопка 3D названа с танком, итоги действий объявляются', () => {
  for (const html of [exeHtml, webHtml]) {
    const fn = (html.match(/function tank3dLinkHtml[\s\S]{0,500}?\n\}/) || [''])[0];
    assert.match(fn, /aria-label="3D-просмотр танка \$\{[^}]*name/);
  }
  const tagWithId = (text, id) => {
    const i = text.indexOf('id="' + id + '"');
    assert.ok(i >= 0, id);
    return text.slice(text.lastIndexOf('<', i), text.indexOf('>', i) + 1);
  };
  for (const id of ['hotkeyMsg', 'viewHotkeyMsg', 'quitHotkeyMsg'])
    assert.match(tagWithId(exeHtml, id), /role="status"/, id);
  for (const id of ['diagReportMsg', 'bundleMsg', 'clanMsg', 'watchMsg'])
    assert.match(tagWithId(webHtml, id), /role="status"/, id);
});

test('HQ03: vw/vh делятся на --ui-zoom в трёх местах', () => {
  assert.match(read(path.join(SRC, 'renderer', 'keyboard230-view.js')), /92vw \/ var\(--ui-zoom/);
  assert.match(read(path.join(SRC, 'renderer', 'section-a4-ui.js')), /84vh \/ var\(--ui-zoom/);
  assert.match(exeHtml, /body\.widget-settings #app\{[^}]*100vw[^}]*\/ var\(--ui-zoom/);
});

test('HQ04: регионы таблиц названы по содержимому, generic-имени нет', () => {
  assert.ok(!exeHtml.includes('aria-label="Прокручиваемая таблица"'));
  assert.ok(!webHtml.includes('aria-label="Прокручиваемая таблица"'));
  for (const name of [
    'Таблица отметок на стволе',
    'Таблица взвода',
    'Таблица танков сессии',
    'Таблица сравнения с соперником',
    'Таблица техники',
    'Таблица характеристик танка',
    'Таблица фарма по опыту',
  ])
    assert.ok(exeHtml.includes('aria-label="' + name + '"'), name);
  assert.ok(webHtml.includes('aria-label="Таблица танков сессии"'));
});

test('HQ05/HQ06: ручка виджета с клавиатуры, регион попапа локализован', () => {
  const grip = (exeHtml.match(/const gripAttrsRV =[^;]+;/) || [''])[0]; // Ф31: атрибуты переменной
  assert.match(grip, /tabindex="0"/);
  assert.match(grip, /role="button"/);
  assert.match(grip, /aria-label=/);
  assert.match(exeHtml, /grip\.addEventListener\('keydown'/);
  assert.ok(!toast.includes('aria-label="Разбор боя"'));
  assert.match(toast, /setAttribute\('aria-label', toastLabel\('battleReview'\)/); // Ф31: регион при прокрутке
  assert.match(toast, /battleReview: 'Разбор боя'/);
  assert.match(toast, /battleReview: 'Battle review'/);
  assert.match(toast, /battleReview: 'Розбір бою'/);
});
