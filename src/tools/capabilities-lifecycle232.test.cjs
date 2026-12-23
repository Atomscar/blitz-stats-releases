'use strict';
/* QC 23 Dec 2026 08:31 CET: жизненный цикл Capabilities неполон —
 * снимка Capabilities и RegisteredApplications нет, устаревшие
 * значения за невладеемые типы при установке не удаляются, ссылка
 * RegisteredApplications перезаписывается без проверки, откат
 * свежей установки решает удаление только по команде протокола.
 * Ремонт: снимок до перезаписи, удаление устаревших значений
 * поименно, ссылка только поверх пустой/нашей, откат восстанавливает
 * снимок целиком (все три регистрации), а не решает по протоколу. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const read = (p) => fs.readFileSync(p, 'utf8');
const installer = read(path.join(ROOT, 'installer.nsi'));

const SNAP_VARS = [
  'PrevCapsAppName',
  'PrevCapsAppDesc',
  'PrevCapsReplay',
  'PrevCapsLicense',
  'PrevCapsUrl',
  'PrevRegisteredApp',
];

function assertRepair(src, label) {
  for (const v of SNAP_VARS) {
    assert.match(src, new RegExp(`Var ${v}\\b`), `${label}: нет переменной снимка ${v}`);
    assert.match(
      src,
      new RegExp(`ReadRegStr \\$${v} HKLM`),
      `${label}: снимок ${v} не читается из HKLM`,
    );
  }
  // Снимок делается в секции ДО записи Capabilities.
  const snapAt = src.indexOf('ReadRegStr $PrevCapsAppName');
  const writeAt = src.indexOf('Capabilities" "ApplicationName" "$' + '{APPNAME}"');
  assert.ok(snapAt >= 0 && writeAt > snapAt, `${label}: снимок не до записи Capabilities`);
  // Макрос восстановления снимка целиком.
  const macro = src.match(/!macro RestorePrevCapabilities[\s\S]*?!macroend/);
  assert.ok(macro, `${label}: нет макроса RestorePrevCapabilities`);
  for (const v of SNAP_VARS) {
    assert.ok(macro[0].includes(`$${v}`), `${label}: восстановление не называет ${v}`);
  }
  assert.match(
    macro[0],
    /DeleteRegKey HKLM "Software\\BlitzStats\\Capabilities"/,
    `${label}: пустой снимок не снимает ключ Capabilities`,
  );
  // Восстановление во всех трёх путях отката: переезд, свежая
  // установка и возврат backup поверх той же папки.
  assert.equal(
    (src.match(/!insertmacro RestorePrevCapabilities/g) || []).length,
    3,
    `${label}: восстановление снимка не во всех трёх откатах`,
  );
  // Прежнее решение отката только по протоколу убрано поименно.
  assert.ok(!src.includes('rw_rollback_caps'), `${label}: остался откат только по протоколу`);
  // Устаревшие значения за невладеемые типы удаляются поименно:
  // каждое удаление только при значении-нашем ProgId.
  for (const [sub, name, progid] of [
    ['FileAssociations', '.wotbreplay', 'BlitzStats.Replay'],
    ['FileAssociations', '.blitz-license', 'BlitzStats.License'],
    ['URLAssociations', 'blitz-stats', 'BlitzStats.Protocol'],
  ]) {
    assert.ok(
      src.includes(
        `DeleteRegValue HKLM "Software\\\\BlitzStats\\\\Capabilities\\\\${sub}" "${name}"`,
      ) ||
        src.includes(`DeleteRegValue HKLM "Software\\BlitzStats\\Capabilities\\${sub}" "${name}"`),
      `${label}: нет удаления устаревшего ${name}`,
    );
    assert.ok(src.includes(`== "${progid}"`), `${label}: удаление ${name} без сверки ProgId`);
    // Удаление поименно дважды: устаревшее при установке и пустой
    // снимок при откате; снятие одного краснеет.
    const del = `DeleteRegValue HKLM "Software\\BlitzStats\\Capabilities\\${sub}" "${name}"`;
    assert.equal(src.split(del).length - 1, 2, `${label}: удалений ${name} не два`);
  }
  // Ссылка RegisteredApplications пишется только поверх пустой/нашей.
  assert.match(
    src,
    /\$PrevRegisteredApp == ""[\s\S]{0,200}RegisteredApplications/,
    `${label}: ссылка RegisteredApplications без проверки прежнего значения`,
  );
}

test('QC 08:31: снимок, владение и откат Capabilities поименно', () => {
  assertRepair(installer, 'настольное дерево');
  const mirror = test.mirrorRoot(ROOT);
  if (mirror) assertRepair(read(path.join(mirror, 'installer.nsi')), 'зеркало');
});

// Симуляция канона: установка заявляет только владеемые типы,
// устаревшие значения невладеемых удаляются; откат восстанавливает
// снимок целиком независимо от владения протоколом.
function installCaps(prev, owns) {
  const next = { ...prev };
  const claims = {
    replay: 'BlitzStats.Replay',
    license: 'BlitzStats.License',
    url: 'BlitzStats.Protocol',
  };
  for (const k of Object.keys(claims)) {
    if (owns[k]) next[k] = claims[k];
    else if (next[k] === claims[k]) delete next[k];
  }
  if (!owns.replay && !owns.license && !owns.url) return {};
  next.name = 'Blitz Stats';
  if (!prev.link || prev.link === 'Software\\BlitzStats\\Capabilities') {
    next.link = 'Software\\BlitzStats\\Capabilities';
  }
  return next;
}
function rollbackCaps(snapshot) {
  return { ...snapshot };
}

test('QC 08:31: известные значения владения и отката', () => {
  const full = {
    name: 'Blitz Stats',
    replay: 'BlitzStats.Replay',
    license: 'BlitzStats.License',
    url: 'BlitzStats.Protocol',
    link: 'Software\\BlitzStats\\Capabilities',
  };
  // Владеет только лицензией: чужие replay/url не заявляются.
  assert.deepEqual(installCaps(full, { license: true }), {
    name: 'Blitz Stats',
    license: 'BlitzStats.License',
    link: 'Software\\BlitzStats\\Capabilities',
  });
  // Не владеет ничем: ключ и ссылка не заявляют чужие типы.
  assert.deepEqual(installCaps(full, {}), {});
  // Чужая ссылка RegisteredApplications не перезаписывается.
  assert.equal(
    installCaps({ link: 'Software\\Other\\Capabilities' }, { replay: true }).link,
    'Software\\Other\\Capabilities',
  );
  // Откат: протокол чужой, а Capabilities писались за свои файлы —
  // снимок (пустой) снимает заявление удалённой копии.
  assert.deepEqual(rollbackCaps({}), {});
  // Откат: команда протокола пуста, а Capabilities принадлежали
  // другой копии за файловые ассоциации — снимок их сохраняет.
  assert.deepEqual(rollbackCaps(full), full);
  // Seeded: прежний откат только по протоколу в обоих случаях врёт.
  const oldRollback = (protocolCmd, caps) =>
    protocolCmd === '' || protocolCmd.includes('INSTDIR') ? {} : caps;
  assert.notDeepEqual(oldRollback('E:\\Other\\Blitz Stats.exe', full), {});
  assert.notDeepEqual(oldRollback('', full), full);
});
