// П23WB234 (QC 00:09): эффект каждой кнопки экрана входа стережётся
// поименно; новая кнопка шаблона без именной пробы краснеет.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
const welcome = html.slice(
  html.indexOf('function renderWelcome()'),
  html.indexOf('function bindWelcome()'),
);
const bind = html.slice(
  html.indexOf('function bindWelcome()'),
  html.indexOf('function bindWelcome()') + 30000,
);
// Именные пробы эффекта: id -> обязательные фрагменты привязки.
const PROBES = {
  btnWhatsNewWelcome: ['wnOpen=true'],
  btnSettingsWelcome: ['setOpen=true'],
  btnWidgetWelcome: ['setWidgetMode(true)'],
  btnUpdDismiss: ['updateDismissedVersion'],
  btnInstallUpd: ['downloadUpdate()'],
  btnWgLogin: ['wgLogin(region)'],
  btnSaveKeyLogin: ['checkApiKey(v)'],
  btnCheckKeyLogin: ['checkApiKey(v)'],
  // Триал: вкладка лицензии и фокус в поле почты поименно.
  btnTrialWelcome: ["setTab='license'", "getElementById('inTrialEmail')", 'trialEmail.focus()'],
  btnResumeAccount: ['resume('],
  btnSearchNick: ['searchPlayers(q, region)'],
  // Загрузка по ID: регион выбора, строгая группировка, честный отказ.
  btnById: ["getElementById('inRegion').value", 'pick(Number(id)', 'два числа не склеиваются'],
  btnSearchClan: ['clanMembers('],
};
test('П23WB234 кнопки входа: список шаблона = список именных проб, эффект каждой на месте', () => {
  const ids = [...welcome.matchAll(/<button[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(
    [...new Set(ids)].sort(),
    Object.keys(PROBES).sort(),
    'кнопка без именной пробы или проба без кнопки',
  );
  for (const [id, fragments] of Object.entries(PROBES)) {
    assert.ok(bind.includes(`getElementById('${id}')`), `${id}: привязка в bindWelcome`);
    for (const f of fragments) assert.ok(bind.includes(f), `${id}: эффект «${f}»`);
  }
});
