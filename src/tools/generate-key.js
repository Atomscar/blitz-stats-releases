// Генератор ключей активации Blitz Stats. Запуск: node tools/generate-key.js --email buyer@mail.com [--name "Имя"]
// Ключ: XXXX-XXXX-XXXX-XXXX, последний блок — контрольная сумма первых 12 символов.
// Выданные ключи пишутся в licenses.json (НЕ входит в сборку приложения).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DB_PATH = path.join(__dirname, '..', '..', 'licenses.json');

function checksum(first12) {
  const h = crypto
    .createHash('sha256')
    .update(first12 + '|BLITZ-STATS-KEY-V1')
    .digest();
  let out = '';
  for (let i = 0; i < 4; i++) out += ALPHABET[h[i] % ALPHABET.length];
  return out;
}
function generateKey() {
  let first12 = '';
  for (let i = 0; i < 12; i++) first12 += ALPHABET[crypto.randomInt(ALPHABET.length)];
  const full = first12 + checksum(first12);
  return (
    full.slice(0, 4) + '-' + full.slice(4, 8) + '-' + full.slice(8, 12) + '-' + full.slice(12, 16)
  );
}
function loadDb() {
  let raw;
  try {
    raw = fs.readFileSync(DB_PATH, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { keys: [] };
    throw new Error('licenses.json не читается (' + e.message + ') — база НЕ перезаписана');
  }
  let db;
  try {
    db = JSON.parse(raw);
  } catch (e) {
    // Битая БД — стоп: пустой {keys:[]} + saveDb стёр бы все выданные ключи.
    throw new Error(
      'licenses.json повреждён (' + e.message + ') — база НЕ перезаписана, чините вручную',
    );
  }
  if (!db || !Array.isArray(db.keys)) {
    throw new Error('licenses.json: нет массива keys — база НЕ перезаписана');
  }
  return db;
}
function saveDb(db) {
  // Атомарно (tmp + rename) и 0600: ключи покупателей не для всех читателей ФС.
  const tmp = DB_PATH + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, DB_PATH);
  try {
    fs.chmodSync(DB_PATH, 0o600);
  } catch (e) {
    void e; // Windows: chmod может не поддерживаться, запись уже атомарна
  }
}

const args = process.argv.slice(2);
function arg(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
}

if (args.includes('--list')) {
  const db = loadDb();
  console.log(db.keys.length ? '' : 'Ключей пока нет.');
  // Полный ключ и machineId в stdout не печатаем (логи/скриншоты): только хвост.
  for (const k of db.keys)
    console.log(
      `****-****-****-${String(k.key).slice(-4)} | ${k.email} | ${k.status} | ${k.createdAt} | ПК: ${k.machineId ? 'привязан' : '—'}`,
    );
  process.exit(0);
}
if (args.includes('--revoke')) {
  const key = (arg('--revoke') || '').toUpperCase();
  const db = loadDb();
  const rec = db.keys.find((k) => k.key === key);
  if (!rec) {
    console.error('Ключ не найден в базе.');
    process.exit(1);
  }
  rec.status = 'revoked';
  saveDb(db);
  console.log('Ключ аннулирован: ' + key);
  // Поток 3, п.293: в канал вносится ТОЛЬКО SHA-256 хеш ключа, не сам ключ.
  const hash = crypto.createHash('sha256').update(key).digest('hex');
  console.log('SHA-256 хеш ключа: ' + hash);
  console.log(
    'ВАЖНО: добавьте ЭТОТ ХЕШ (не сам ключ!) в revokedKeys в канале обновлений (страница Blitz Stats Updates), чтобы приложение при следующей проверке обновлений отключило его.',
  );
  process.exit(0);
}

const email = arg('--email');
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error(
    'Укажите email покупателя: node tools/generate-key.js --email buyer@mail.com [--name "Имя"]',
  );
  process.exit(1);
}
const db = loadDb();
let key;
do {
  key = generateKey();
} while (db.keys.some((k) => k.key === key));
db.keys.push({
  key,
  email,
  name: arg('--name') || '',
  status: 'active',
  createdAt: new Date().toISOString(),
  machineId: null,
  activatedAt: null,
});
saveDb(db);
console.log('Ключ для ' + email + ': ' + key);
console.log(
  'Записано в licenses.json. Отправьте покупателю письмо по шаблону tools/email-template.txt, подставив ключ.',
);
