// Детектор P3 контроля качества 23 Dec 2026 04:34 CET: остаточное
// состояние ИИ и диагностики прежнего аккаунта — кэш объяснения
// диагностики, метка последнего запроса ИИ, срок паузы шлюза ИИ и флаг
// пропущенного обновления — гаснет на всех путях смены владельца:
// явная очистка, выход из Wargaming, смена ключа и выбор другого
// аккаунта (канон pm228). Вместе с полями хранилища гаснут живые
// переменные памяти: время последнего запроса ИИ, срок паузы шлюза и
// последняя ошибка шлюза. На сайте тот же класс: срок паузы шлюза в
// каноне ACCOUNT_SCOPED_FIELDS_WEB и живая переменная в
// clearAccountScopedWeb; остальных трёх полей на сайте нет поименно.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const SRC = path.join(__dirname, '..');
const WEB =
  [
    path.join(SRC, '..', '..', 'blitz-stats-web'),
    path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
  ].find((d) => fs.existsSync(path.join(d, 'web-blitz.js'))) ||
  path.join(SRC, '..', '..', 'blitz-stats-web');
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const seg = (from, to) => {
  const a = main.indexOf(from);
  const b = main.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, 'сегмент не найден: ' + from);
  return main.slice(a, b);
};
const paths = () => [
  ['clear-account', seg("ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'")],
  ['wgLogout', seg('async function wgLogout()', 'function wgAuthState()')],
  ['keyChanged', seg('keyChanged = true;', 'if (typeof s.gpuSafeMode')],
];
// пять полей находок поименно с пустыми значениями канона: пятое —
// срок паузы локального ИИ (контроль 06:05 CET), та же семья пауз.
const FOUR = [
  "setStoreField('diagExplainCache', {})",
  "setStoreField('aiLastAt', null)",
  "setStoreField('aiGatewayRetryUntil', 0)",
  "setStoreField('aiLocalFallbackUntil', 0)",
  "setStoreField('lastRefreshSkipped', false)",
];
const MEMORY = ['aiLastRequestAt = 0', 'aiGatewayRetryUntil = 0', "aiGatewayLastError = ''"];

test('П23AI232 четыре поля и память ИИ/диагностики гаснут на трёх явных путях', () => {
  for (const [name, s] of paths()) {
    for (const needle of [...FOUR, ...MEMORY]) {
      assert.ok(s.includes(needle), name + ': остаток переживает смену владельца — ' + needle);
      // seeded: удаление очистки краснит проверку поименно
      assert.strictEqual(
        s.replace(needle, '').includes(needle) &&
          [...FOUR, ...MEMORY].every((x) => s.replace(needle, '').includes(x)),
        false,
        name + ' seeded ' + needle,
      );
    }
  }
});

test('П23AI232 канон pm228 несёт четыре поля, смена владельца гасит seeded', () => {
  const Pm = require(path.join(SRC, 'pm228.js'));
  assert.deepStrictEqual(Pm.ACCOUNT_SCOPED_FIELDS.diagExplainCache, {});
  assert.strictEqual(Pm.ACCOUNT_SCOPED_FIELDS.aiLastAt, null);
  assert.strictEqual(Pm.ACCOUNT_SCOPED_FIELDS.aiGatewayRetryUntil, 0);
  assert.strictEqual(Pm.ACCOUNT_SCOPED_FIELDS.aiLocalFallbackUntil, 0);
  assert.strictEqual(Pm.ACCOUNT_SCOPED_FIELDS.lastRefreshSkipped, false);
  const now = Date.now();
  const seeded = () => ({
    account: { account_id: 111, region: 'eu' },
    accountScopedOwnerId: 111,
    accountScopedOwnerRegion: 'eu',
    diagExplainCache: { sig: { text: 'объяснение прежнего' } },
    aiLastAt: new Date(now - 1000).toISOString(),
    aiGatewayRetryUntil: now + 3600000,
    aiLocalFallbackUntil: now + 1800000,
    lastRefreshSkipped: true,
  });
  // тот же владелец состояние не теряет
  const own = seeded();
  Pm.resetAccountScoped(own, 111, 'eu');
  assert.strictEqual(own.lastRefreshSkipped, true);
  assert.ok(own.aiGatewayRetryUntil > now);
  assert.ok(own.aiLocalFallbackUntil > now);
  // смена владельца гасит все четыре поименно
  const st = seeded();
  const res = Pm.resetAccountScoped(st, 222, 'eu');
  for (const f of [
    'diagExplainCache',
    'aiLastAt',
    'aiGatewayRetryUntil',
    'aiLocalFallbackUntil',
    'lastRefreshSkipped',
  ]) {
    assert.ok(res.cleared.includes(f), 'смена владельца не чистит ' + f);
  }
  assert.deepStrictEqual(st.diagExplainCache, {});
  assert.strictEqual(st.aiLastAt, null);
  assert.strictEqual(st.aiGatewayRetryUntil, 0);
  assert.strictEqual(st.aiLocalFallbackUntil, 0);
  assert.strictEqual(st.lastRefreshSkipped, false);
});

test('П23AI232 сайт: пауза шлюза в каноне и памяти, остальных полей нет', (t) => {
  if (!fs.existsSync(path.join(WEB, 'web-blitz.js'))) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const web = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  const a = web.indexOf('ACCOUNT_SCOPED_FIELDS_WEB');
  const b = web.indexOf('function clearAccountScopedWeb', a + 1);
  assert.ok(a >= 0 && b > a, 'web канон не найден');
  const canon = web.slice(a, b);
  assert.ok(canon.includes('aiGatewayRetryUntil: 0'), 'web канон без aiGatewayRetryUntil: 0');
  assert.strictEqual(
    canon.replace('aiGatewayRetryUntil: 0', '').includes('aiGatewayRetryUntil: 0'),
    false,
    'web seeded aiGatewayRetryUntil',
  );
  const clear = web.slice(b, web.indexOf('function quarantineUnmarkedScopedWeb', b + 1));
  assert.ok(clear.includes('aiGatewayRetryUntil = 0'), 'web clear гасит живую паузу шлюза');
  // метка троттла Pollinations — аналог aiLastAt на сайте, та же семья:
  // в каноне поименно, seeded-снятие краснеет.
  assert.ok(canon.includes('aiPollinationsLastAt: 0'), 'web канон без aiPollinationsLastAt: 0');
  assert.strictEqual(
    canon.replace('aiPollinationsLastAt: 0', '').includes('aiPollinationsLastAt: 0'),
    false,
    'web seeded aiPollinationsLastAt',
  );
  // остальных полей находки на сайте нет поименно — класс закрыт отсутствием
  for (const f of ['diagExplainCache', 'lastRefreshSkipped', 'aiLocalFallbackUntil']) {
    assert.ok(!web.includes(f), 'web неожиданно несёт ' + f + ' вне канона');
  }
});
