// Blitz Stats — генератор маскировки из tanks.pb (свой код, 2.2.7).
// tanks.pb — публичный файл определений танков (та же версия, из которой
// уже сгенерирован tank-specs.js: game 11.22.0.1379). Формат — protobuf
// wire: поле 1 верхнего уровня = map<uint32, TankDefinition>.
// Поля TankDefinition: class = 17, camouflage_still = 27, camouflage_moving
// = 28, camouflage_on_fire = 29 (float, wire type 5); turrets = 20,
// в TurretDefinition guns = 9, в GunDefinition camouflage_loss = 11.
// Топовая башня — max (tier, view), топовое орудие — max tier (та же логика,
// что в gen_specs.py для tank-specs.js).
//
// ЭФФЕКТИВНАЯ маскировка (как показывает эталон): сырые значения из файлов
// игры умножаются на коэффициенты стандартных бонусов игры:
//   coeffStill  = 1 + classBonus + 0.21  (камуфляж + макс. навык экипажа 7×3%)
//   coeffMoving = 1 + classBonus
//   classBonus: ПТ 0.04, ТТ 0.03, СТ/ЛТ 0.02
//   still    = raw_still  * coeffStill  * 100
//   moving   = ЛТ ? still : raw_moving * coeffMoving * 100
//              (у ЛТ в движении — тот же коэффициент, что неподвижно)
//   shooting = still * gun.camouflage_loss   (при выстреле, неподвижно)
// Формула проверена по эталону на 4 танках × 5 значений (все сходятся до
// 2-го знака: T95E2 27.80/17.24/7.23/4.48/9.42, T34 8.56/3.50/1.54/0.63/0.89,
// IS 17.24/7.21/3.27/1.37/3.60, T28 39.88/19.86/11.96/5.96/19.10).
// Декодер protobuf wire — минимальный, написан с нуля; чужой код не
// копировался. Числа — факты из файлов игры Wargaming.
// Использование: node gen-camo.js [tanks.pb] [camo.json]
const fs = require('node:fs');
const path = require('node:path');

function varint(buf, i) {
  let r = 0,
    s = 0;
  while (true) {
    // BF7: обрезанный protobuf — ошибка, а не тихий мусор/зависание.
    if (i >= buf.length) throw new Error('truncated protobuf: varint за концом буфера');
    const b = buf[i];
    i += 1;
    r |= (b & 0x7f) << s;
    if (!(b & 0x80)) return [r, i];
    s += 7;
    if (s > 63) throw new Error('varint too long');
  }
}

function fields(buf) {
  const out = [];
  let i = 0;
  while (i < buf.length) {
    const [tag, ni] = varint(buf, i);
    i = ni;
    const fn = tag >> 3,
      wt = tag & 7;
    if (wt === 0) {
      const [v, nj] = varint(buf, i);
      i = nj;
      out.push([fn, wt, v]);
    } else if (wt === 5) {
      if (i + 4 > buf.length) throw new Error('truncated protobuf: float за концом буфера');
      out.push([fn, wt, buf.readFloatLE(i)]);
      i += 4;
    } else if (wt === 1) {
      if (i + 8 > buf.length) throw new Error('truncated protobuf: double за концом буфера');
      out.push([fn, wt, buf.readDoubleLE(i)]);
      i += 8;
    } else if (wt === 2) {
      const [ln, nj] = varint(buf, i);
      i = nj;
      if (ln < 0 || i + ln > buf.length) {
        throw new Error(
          'truncated protobuf: length-delimited поле ' +
            fn +
            ' объявляет ' +
            ln +
            ' байт, доступно ' +
            (buf.length - i),
        );
      }
      out.push([fn, wt, buf.subarray(i, i + ln)]);
      i += ln;
    } else throw new Error('unsupported wire type ' + wt + ' at ' + i);
  }
  return out;
}

function get1(fs, fn, dflt) {
  // HS17: protobuf singular field — последнее значение побеждает.
  for (let i = fs.length - 1; i >= 0; i--) if (fs[i][0] === fn) return fs[i][2];
  return dflt === undefined ? null : dflt;
}
function getAll(fs, fn) {
  return fs.filter(([f]) => f === fn).map(([, , v]) => v);
}

// TankClass: 0 light, 1 medium, 2 heavy, 3 TD (см. tank_definitions.proto).
function classBonus(cls) {
  if (cls === 3) return 0.04; // ПТ
  if (cls === 2) return 0.03; // ТТ
  return 0.02; // СТ/ЛТ
}
const CREW_CAMO_MAX = 7 * 0.03; // навык «Маскировка» экипажа, макс. уровень

function effectiveCamo(t) {
  const b = classBonus(t.cls);
  const coeffStill = 1 + b + CREW_CAMO_MAX;
  const coeffMoving = 1 + b;
  const still = t.still * coeffStill * 100;
  // ЛТ: в движении — тот же коэффициент, что и неподвижно (still),
  // поэтому moving = still, а не raw_moving * coeffMoving.
  const moving = t.cls === 0 ? still : t.moving * coeffMoving * 100;
  const shooting = t.gunLoss == null ? null : still * t.gunLoss;
  const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);
  // ПЛ1-230: в сырых данных 3 танка нарушают порядок
  // неподвижно>=движение>=выстрел (StuG III G/Nightmare: движение
  // почти ноль, выстрел выше; Biter: движение выше неподвижно).
  // Показываемая тройка монотонна: движение не выше неподвижно,
  // выстрел не выше движения (кап, а не перестановка значений).
  const movingCapped = Math.min(moving, still);
  const shootingCapped = shooting == null ? null : Math.min(shooting, movingCapped);
  return [r2(still), r2(movingCapped), r2(shootingCapped)];
}

function parseTank(buf) {
  const fs = fields(buf);
  const turrets = getAll(fs, 20).map((tb) => {
    const tfs = fields(tb);
    return {
      view: get1(tfs, 3),
      tier: get1(tfs, 7, 0),
      guns: getAll(tfs, 9).map((gb) => {
        const gfs = fields(gb);
        return { tier: get1(gfs, 9, 0), loss: get1(gfs, 11) };
      }),
    };
  });
  let gunLoss = null;
  if (turrets.length) {
    const tur = turrets.reduce((a, b) =>
      b.tier > a.tier || (b.tier === a.tier && (b.view || 0) > (a.view || 0)) ? b : a,
    );
    if (tur.guns.length) {
      const gun = tur.guns.reduce((a, b) => (b.tier > a.tier ? b : a));
      gunLoss = gun.loss;
    }
  }
  return {
    id: get1(fs, 1),
    // proto3: enum 0 (LIGHT) не сериализуется — отсутствующее поле 17
    // означает ЛТ, а не «средний»! Дефолт 0, иначе ЛТ считаются СТ.
    cls: get1(fs, 17, 0),
    still: get1(fs, 27),
    moving: get1(fs, 28),
    onFire: get1(fs, 29),
    gunLoss,
  };
}

const inPath =
  process.argv[2] || path.join(__dirname, '..', 'assets', 'offline', 'data', 'tanks.pb');
const outPath =
  process.argv[3] || path.join(__dirname, '..', 'assets', 'offline', 'data', 'camo.json');
// HS16: out == in уничтожает исходный tanks.pb — отказ до чтения/записи.
{
  const samePath = path.resolve(inPath) === path.resolve(outPath);
  let sameFile = false;
  try {
    const a = fs.statSync(inPath);
    const b = fs.statSync(outPath);
    sameFile = a.dev === b.dev && a.ino === b.ino;
  } catch {
    // Out ещё нет — сравниваем только пути.
    sameFile = false;
  }
  if (samePath || sameFile) {
    console.error('gen-camo: выходной файл совпадает с входным (' + inPath + ') — отказ');
    process.exit(1);
  }
}
const data = fs.readFileSync(inPath);
if (!data.length) {
  console.error('gen-camo: входной файл пуст: ' + inPath);
  process.exit(1);
}
const out = {};
let total = 0,
  noCamo = 0,
  noGun = 0;
for (const [f, , v] of fields(data)) {
  if (f !== 1) continue;
  const kv = fields(v);
  const key = get1(kv, 1);
  const val = get1(kv, 2);
  if (key == null || !val) continue;
  total += 1;
  const t = parseTank(val);
  // BF6: битая запись — падение генератора, а не тихая запись в camo.json:
  // ключ карты обязан совпадать с id, класс — известный enum, значения
  // маскировки — конечные доли 0..1, дубликат ключа не перезаписывает.
  const bad = (why) => {
    throw new Error('gen-camo: танк key=' + key + ': ' + why);
  };
  if (!Number.isInteger(key) || key <= 0) bad('ключ не положительный целый');
  if (Object.hasOwn(out, key)) bad('дубликат ключа в map');
  if (t.id !== key) bad('id ' + t.id + ' != ключа карты');
  if (![0, 1, 2, 3].includes(t.cls)) bad('неизвестный класс ' + t.cls);
  for (const [name, v] of [
    ['still', t.still],
    ['moving', t.moving],
    ['onFire', t.onFire],
    ['gunLoss', t.gunLoss],
  ]) {
    if (v != null && !(Number.isFinite(v) && v >= 0 && v <= 1)) bad(name + '=' + v + ' вне 0..1');
  }
  if (t.still == null || t.moving == null || t.onFire == null) {
    noCamo += 1;
    continue;
  }
  if (t.gunLoss == null) noGun += 1;
  out[key] = effectiveCamo(t);
}
console.log('file:', path.basename(inPath), 'bytes:', data.length);
console.log(
  'tanks:',
  total,
  '| no camo fields:',
  noCamo,
  '| no gun loss:',
  noGun,
  '| entries:',
  Object.keys(out).length,
);
// Сверка с эталоном (blitzkit.app): [still, moving, shooting-while-still]
const refs = {
  12065: [27.8, 17.24, 7.23], // T95E2
  2849: [8.56, 3.5, 1.54], // T34
  513: [17.24, 7.21, 3.27], // IS
  8225: [39.88, 19.86, 11.96], // T28
};
let ok = 0,
  bad = 0;
for (const [id, exp] of Object.entries(refs)) {
  const got = out[id];
  const match = got?.every((v, i) => v != null && Math.abs(v - exp[i]) < 0.02) ?? false;
  if (match) ok += 1;
  else bad += 1;
  console.log(
    'ref',
    id,
    'expected',
    JSON.stringify(exp),
    'got',
    JSON.stringify(got),
    match ? 'OK' : 'MISMATCH',
  );
}
console.log('refs OK:', ok, 'MISMATCH:', bad);
// BF5: пустой результат или расхождение с эталоном — генератор падает
// и НЕ пишет camo.json (раньше писал {} с exit 0, маскировка пропадала
// у всех танков молча).
if (!total || !Object.keys(out).length) {
  console.error('gen-camo: ни одного танка с маскировкой не разобрано (total=' + total + ')');
  process.exit(1);
}
if (bad > 0) {
  console.error('gen-camo: эталонные танки не сошлись (MISMATCH=' + bad + ') — camo.json не пишем');
  process.exit(1);
}
console.log(
  'IS-7 (7169):',
  JSON.stringify(out[7169]),
  '| Progetto 65 (385):',
  JSON.stringify(out[385]),
);
// ПЛ1-230: валидатор порядка при генерации — нарушение = падение,
// а не тихая запись немонотонной тройки в camo.json.
for (const [id, v] of Object.entries(out)) {
  if (!(v[0] >= v[1] && v[1] >= v[2]))
    throw new Error('camo order violated for tank ' + id + ': ' + JSON.stringify(v));
}
// HS22: непредсказуемый tmp + 'wx' (O_EXCL).
const tmpOut =
  outPath + '.tmp-' + process.pid + '-' + require('node:crypto').randomBytes(6).toString('hex');
try {
  // DH2144-U: _meta с версией/датой справочника — свежесть маскировки
  // видна, а не угадывается; потребители читают camo по id танка.
  const withMeta = {
    _meta: {
      version: process.env.CAMO_GAME_VERSION || '11.22.0.1379',
      generatedAt: new Date().toISOString().slice(0, 10),
      source: 'файлы игры (tools/gen-camo.js), эффективные значения маскировки',
      tanks: Object.keys(out).length,
    },
    ...out,
  };
  fs.writeFileSync(tmpOut, JSON.stringify(withMeta, null, 1) + '\n', { flag: 'wx' });
  fs.renameSync(tmpOut, outPath);
} catch (e) {
  try {
    fs.unlinkSync(tmpOut);
  } catch (unlinkError) {
    console.error('[gen-camo] tmp cleanup:', unlinkError.message);
  }
  throw e;
}
console.log('wrote', outPath);
