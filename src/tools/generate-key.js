// Генератор ключей активации Blitz Stats. Запуск: node tools/generate-key.js --email buyer@mail.com [--name "Имя"]
// HS14: ключ XXXX-XXXX-XXXX-XXXX-XXXX-XXXX: 20 случайных символов
// алфавита-32 = 100 бит энтропии, последняя группа — контрольная сумма
// первых 20. Легаси-ключи 4x4 в базе по-прежнему list/revoke-ятся.
// ВНИМАНИЕ: валидатор в приложении (key-layout.js/main.js) обязан
// принимать новый формат до выдачи ключей — см. отчёт фронта HS.
// Выданные ключи пишутся в blitz-license-signing/licenses.json вне дерева приложения.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RANDOM_CHARS = 20; // 20 * log2(32) = 100 бит >= 80
// ПBI7-230: база ключей — ВНЕ дерева приложения (секретный каталог,
// mode 600), а не в корне репозитория. Переопределение: BLITZ_LICENSES_DB.
const DB_PATH =
  process.env.BLITZ_LICENSES_DB ||
  path.join(__dirname, '..', '..', '..', 'blitz-license-signing', 'licenses.json');

function checksum(first) {
  const h = crypto
    .createHash('sha256')
    .update(first + '|BLITZ-STATS-KEY-V2')
    .digest();
  let out = '';
  for (let i = 0; i < 4; i++) out += ALPHABET[h[i] % ALPHABET.length];
  return out;
}
function generateKey() {
  let first = '';
  for (let i = 0; i < RANDOM_CHARS; i++) first += ALPHABET[crypto.randomInt(ALPHABET.length)];
  const full = first + checksum(first);
  return full.match(/.{4}/g).join('-');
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
  // HS22: непредсказуемый tmp + 'wx' (O_EXCL) — симлинк-жертва не сработает.
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const tmp = DB_PATH + '.tmp-' + process.pid + '-' + crypto.randomBytes(6).toString('hex');
  try {
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, DB_PATH);
  } catch (e) {
    try {
      fs.unlinkSync(tmp);
    } catch (cleanupError) {
      console.error('[cleanup] tmp мог не создаться:', cleanupError.message);
    }
    throw e;
  }
  try {
    fs.chmodSync(DB_PATH, 0o600);
  } catch (e) {
    void e; // Windows: chmod может не поддерживаться, запись уже атомарна
  }
}
// HS15: lock-файл O_EXCL ('wx') вокруг load-modify-save: параллельные
// запуски не теряют записи друг друга. Устаревший lock (>30 c) снимается.
function acquireLock() {
  const lockPath = DB_PATH + '.lock';
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const deadline = Date.now() + 10000;
  for (;;) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      return () => {
        try {
          fs.unlinkSync(lockPath);
        } catch (cleanupError) {
          console.error('[cleanup] уже снят:', cleanupError.message);
        }
      };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try {
        if (Date.now() - fs.statSync(lockPath).mtimeMs > 30000) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() > deadline)
        throw new Error('licenses.json занят другим процессом (lock ' + lockPath + ')');
      const until = Date.now() + 50;
      while (Date.now() < until) {
        /* короткое ожидание lock */
      }
    }
  }
}

const args = process.argv.slice(2);
function arg(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
}

function main() {
  // HS13: --revoke не теряется за --list: отзыв важнее списка.
  if (args.includes('--revoke')) {
    const key = (arg('--revoke') || '').toUpperCase();
    const release = acquireLock();
    try {
      const db = loadDb();
      const rec = db.keys.find((k) => k.key === key);
      if (!rec) {
        console.error('Ключ не найден в базе.');
        return 1;
      }
      rec.status = 'revoked';
      saveDb(db);
    } finally {
      release();
    }
    console.log('Ключ аннулирован: ' + key);
    // Поток 3, п.293: в канал вносится ТОЛЬКО SHA-256 хеш ключа, не сам ключ.
    const hash = crypto.createHash('sha256').update(key).digest('hex');
    console.log('SHA-256 хеш ключа: ' + hash);
    console.log(
      'ВАЖНО: добавьте ЭТОТ ХЕШ (не сам ключ!) в revokedKeys в канале обновлений (страница Blitz Stats Updates), чтобы приложение при следующей проверке обновлений отключило его. Перед публикацией проверьте форму списка: node tools/verify-release-channel.js --revoked revoked.json (П23RV234).',
    );
    return 0;
  }
  if (args.includes('--list')) {
    const db = loadDb();
    console.log(db.keys.length ? '' : 'Ключей пока нет.');
    // Полный ключ и machineId в stdout не печатаем (логи/скриншоты): только хвост.
    for (const k of db.keys)
      console.log(
        `****-****-****-${String(k.key).slice(-4)} | ${k.email} | ${k.status} | ${k.createdAt} | ПК: ${k.machineId ? 'привязан' : '—'}`,
      );
    return 0;
  }
  const email = arg('--email');
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error(
      'Укажите email покупателя: node tools/generate-key.js --email buyer@mail.com [--name "Имя"]',
    );
    return 1;
  }
  const release = acquireLock();
  let key;
  try {
    const db = loadDb();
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
  } finally {
    release();
  }
  console.log('Ключ для ' + email + ': ' + key);
  console.log(
    'Записано в licenses.json. Отправьте покупателю письмо по шаблону tools/email-template.txt, подставив ключ.',
  );
  return 0;
}

try {
  process.exit(main());
} catch (e) {
  console.error('ОШИБКА: ' + (e?.message ? e.message : e));
  process.exit(1);
}
