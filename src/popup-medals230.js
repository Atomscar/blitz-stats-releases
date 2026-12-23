// popup-medals230.js — распил popup-card.js под baseline 2.3.4
// (заморозка 23 Dec 2026): medalsGained дословно из popup-card.js,
// API родителя прежний (реэкспорт ===). Потолки не подняты.
const { countInt, safeGet } = require('./obs-card.js');
const { embeddedIpv4s, specialIpv6 } = require('./embedded-ipv4-230.js');
const { cleanName } = require('./popup-card-core.js');
// 2.2.8: медали именно за этот бой — прирост счётчиков account/achievements против прошлого списка. Нет прошлого снимка (первая загрузка) — пусто: все медали pre-
// existing, не «за бой». Знаки классности сюда не попадают: у них своя иконка и иерархия.
function medalsGained(prevList, curList) {
  if (!Array.isArray(prevList) || !prevList.length) return [];
  if (!Array.isArray(curList)) return [];
  // JP25-230: список >10000 медалей невозможен — честно пусто.
  if (prevList.length > 10000 || curList.length > 10000) return [];
  // IJ03d/IJ04e-230: id-объект — канонический JSON-ключ (разные объекты не сливаются в '[object Object]'); поля — снимок safeGet.
  const medalKey = (v) => {
    if (typeof v === 'string' && v.trim()) {
      const t = v.trim();
      const m = /^([+-]?\d+)(?:\.(?:0|00|0{4,}))?$/.exec(t);
      if (m) {
        try {
          return BigInt(m[1]).toString();
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
      return (
        {
          medalpoppel: 'medalpopel',
          medalleclerc: 'medalleclerc',
          medaltarczay: 'medaltarcay',
          avenger: 'punisher',
          sinailion: 'lionofsinai',
          sinai: 'lionofsinai',
          tankexpert0: 'expert0',
          tankexpert1: 'expert1',
          tankexpert2: 'expert2',
          tankexpert3: 'expert3',
          tankexpert4: 'expert4',
          tankexpert5: 'expert5',
          tankexpert6: 'expert6',
          tankexpert7: 'expert7',
          tankexpert8: 'expert8',
        }[t.toLowerCase()] ||
        ((k) =>
          ({
            воин: 'warrior',
            воина: 'warrior',
            воїн: 'warrior',
            warrior: 'warrior',
            warriors: 'warrior',
            снайпер: 'sniper',
            снайпера: 'sniper',
            sniper: 'sniper',
            'стальная стена': 'steel-wall',
            'стальной стены': 'steel-wall',
            'стальную стену': 'steel-wall',
            'стальной стеной': 'steel-wall',
            'сталева стіна': 'steel-wall',
            'steel wall': 'steel-wall',
            'основной калибр': 'high-caliber',
            'основного калибра': 'high-caliber',
            'основному калибру': 'high-caliber',
            'основным калибром': 'high-caliber',
            'основний калібр': 'high-caliber',
            'high caliber': 'high-caliber',
            мастер: 'mastery',
            майстер: 'mastery',
            mastery: 'mastery',
            поддержка: 'support',
            поддержки: 'support',
            поддержку: 'support',
            підтримка: 'support',
            support: 'support',
            'танкист-снайпер': 'tank-sniper',
            'танкиста-снайпера': 'tank-sniper',
            'танкіст-снайпер': 'tank-sniper',
            'tank sniper': 'tank-sniper',
          })[k] || k)(t.normalize('NFC').toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' '))
      );
    } /* DH0026D17-ZKY07 канон группы медали, как session-core230 */ /* DH2114D16-ZIU02 регистр id медали один канон, показ сохраняет имя записи */ // П29OP29-OP03 '01'===1; ПDH0306D16-UC01 алиасы каталога — один ключ, как celebrate
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    if (v && typeof v === 'object') {
      // AS10-230: канонический ключ рекурсивно — вложенные значения не срезаются replacer-массивом верхнего уровня, разные объектные id не склеиваются; цикл/глубина — честный null.
      const canon = (x, depth, seen) => {
        if (x == null || typeof x === 'number' || typeof x === 'boolean') return JSON.stringify(x);
        if (typeof x === 'string') return JSON.stringify(x);
        if (typeof x !== 'object' || depth > 8 || seen.has(x)) return undefined;
        seen.add(x);
        let out;
        if (Array.isArray(x)) {
          const parts = x.map((el) => canon(el, depth + 1, seen));
          out = parts.some((p) => p === undefined) ? undefined : '[' + parts.join(',') + ']';
        } else {
          const parts = Object.keys(x)
            .sort()
            .map((k) => {
              const val = canon(x[k], depth + 1, seen);
              return val === undefined ? undefined : JSON.stringify(k) + ':' + val;
            });
          out = parts.some((p) => p === undefined) ? undefined : '{' + parts.join(',') + '}';
        }
        seen.delete(x);
        return out;
      };
      try {
        const json = canon(v, 0, new Set());
        if (json && json !== '{}' && json !== '[]') return 'o:' + json;
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    return null;
  };
  const isMark = (id) =>
    id
      .toLowerCase()
      .replace(
        /[авегкмнорстухαεικνορτυχ]/g,
        (c) =>
          ({
            а: 'a',
            в: 'b',
            е: 'e',
            г: 'r',
            к: 'k',
            м: 'm',
            н: 'h',
            о: 'o',
            р: 'p',
            с: 'c',
            т: 't',
            у: 'y',
            х: 'x',
            α: 'a',
            ε: 'e',
            ι: 'i',
            κ: 'k',
            ν: 'v',
            ο: 'o',
            ρ: 'p',
            τ: 't',
            υ: 'u',
            χ: 'x',
          })[c],
      )
      .replace(/[^a-z0-9]/g, '')
      .indexOf('markofmastery') === 0; // П29OP29-OP04 гомоглиф знака не медаль
  const snapMedal = (a) =>
    a && typeof a === 'object'
      ? {
          id: safeGet(a, 'id'),
          count: safeGet(a, 'count'),
          name: safeGet(a, 'name'),
          imageBig: safeGet(a, 'imageBig'),
          image: safeGet(a, 'image'),
          fbImage: safeGet(a, 'fbImage'),
        }
      : null;
  // ПAP-230: null-прототип — медаль 'constructor' считается честно.
  const prev = Object.create(null);
  for (let i = 0; i < prevList.length; i++) {
    const a = snapMedal(safeGet(prevList, i));
    if (!a) continue;
    const id = medalKey(a.id);
    if (!id) continue;
    // П28KH28-KP07: знак классности в прошлом снимке — не медаль, как в
    // cur: снимок только со знаком медалей не содержит и прирост не
    // утверждает (гейт YH02 ниже видит пустой prev).
    if (isMark(id)) continue; // П29OP29-OP04
    const c = countInt(a.count);
    // ПBO5-230: дубли id — валидный счётчик побеждает битый в любом порядке; null-маркер только если валидного не было вовсе.
    if (c == null) {
      if (!(id in prev)) prev[id] = null;
    } else prev[id] = Math.max(prev[id] || 0, c);
  }
  // FB17: дубли id в cur — max счётчика, как в prev (первый не маскирует больший); имя/картинка — первые валидные из дублей.
  const curById = Object.create(null);
  const curOrder = [];
  for (let i = 0; i < curList.length; i++) {
    const a = snapMedal(safeGet(curList, i));
    if (!a) continue;
    const id = medalKey(a.id);
    if (!id) continue;
    // AS10-230: знак классности в любом регистре/разделителях — не медаль.
    if (isMark(id)) continue; // П29OP29-OP04
    const c = countInt(a.count);
    if (c == null) continue;
    if (!(id in curById)) {
      curById[id] = {
        count: c,
        name: a.name,
        imageBig: a.imageBig,
        image: a.image,
        fbImage: a.fbImage,
      };
      curOrder.push(id);
    } else {
      const agg = curById[id];
      if (c > agg.count) agg.count = c;
      if (typeof agg.name !== 'string' || !agg.name) agg.name = a.name;
      for (const k of ['imageBig', 'image', 'fbImage'])
        if (typeof agg[k] !== 'string' || !agg[k].trim()) agg[k] = a[k];
    }
  }
  // П27HK-YH02: прошлый снимок без единой читаемой записи (все id
  // битые) — неизвестен, а не пуст: прирост за бой не утверждаем.
  if (Object.keys(prev).length === 0) return [];
  const out = [];
  for (const id of curOrder) {
    const a = curById[id];
    const cur = a.count;
    let gained;
    if (!(id in prev)) {
      // Медали не было в прошлом снимке: за один бой честен только первый экземпляр (count=1). count=5 — снимок неполон, «+5 за бой» не выдумываем.
      if (cur !== 1) continue;
      gained = 1;
    } else {
      if (prev[id] == null) continue;
      if (cur < prev[id])
        return []; /* DH1946D16-ZHR04 откат счётчика медали — снимок противоречив целиком */
      gained = cur - prev[id];
      // +98 одной медали за бой — неполный прошлый снимок, не бой.
      if (gained <= 0 || gained > 10) continue;
    }
    // ПAP-230: картинка — только непустая строка; объект в image ронял тост, а не показывал медаль без иконки. CT16-230: картинка медали — только https/data-image.
    // EF28-230: traversal (..) и data:image/svg+xml (скрипт в SVG) — не картинка медали; data: только растровые типы.
    const image = [a.imageBig, a.image, a.fbImage].find((v) => {
      if (typeof v !== 'string') return false;
      const u = v.trim();
      // JP26-230: мегабайтный data URI тост не грузит.
      if (u.length > 100000) return false;
      // GI17: кавычка/уголки/пробел — инъекция в src, не URL.
      if (/(^|\/)\.\.(\/|$)/.test(u) || u.includes('\\') || /[\s"'<>`]/.test(u)) return false;
      // GL11-230: https с userinfo (пароль в URL) — не картинка медали.
      if (/^https:\/\//i.test(u)) {
        try {
          const parsed = new URL(u);
          if (parsed.username || parsed.password || !parsed.hostname) return false;
          // JP26-230: loopback/частная сеть — не картинка медали.
          const host = parsed.hostname
            .toLowerCase()
            .replace(/^\[|\]$/g, '')
            .replace(/\.$/, '');
          // DH1126-FM10: IPv4-mapped/compatible IPv6 (::ffff:127.0.0.1, ::ffff:7f00:1, ::127.0.0.1) — та же приватная четвёрка.
          const mapped =
            /^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/.exec(host) ||
            (() => {
              const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
              if (!hex) return null;
              const hi = parseInt(hex[1], 16);
              const lo = parseInt(hex[2], 16);
              return [null, `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`];
            })();
          const ip = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(mapped ? mapped[1] : host);
          const isPrivateOctets = (a, b) =>
            a === 0 ||
            a === 10 ||
            a === 127 ||
            (a === 169 && b === 254) ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) ||
            (a === 100 && b >= 64 && b <= 127);
          const privateIp =
            (ip && isPrivateOctets(+ip[1], +ip[2])) ||
            // П28MH28 (MH09): вложенный IPv4 во всех IPv6-формах.
            /^64:ff9b:1:/.test(host) ||
            specialIpv6(host) /* ПDH0009D17-ZKX01 специальные IPv6 — не публичная картинка  */ ||
            embeddedIpv4s(host).some((v4) => {
              const o = v4.split('.').map(Number);
              return isPrivateOctets(o[0], o[1]);
            });
          if (
            privateIp ||
            host === 'localhost' ||
            host.endsWith('.localhost') ||
            (!host.includes(':') && !host.includes('.')) /* DH2306D16-ZKE01 */ ||
            /\.(?:local|internal|lan|home\.arpa|intranet|corp|home|localdomain|onion)$/.test(
              host,
            ) /* DH2306D16-ZKE01 */ ||
            host === '::1' ||
            host === '::' ||
            /^fe[89ab]/.test(host) ||
            /^f[cd]/.test(host)
          )
            return false;
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          return false;
        }
      }
      return (
        /^https:\/\/[^\s]+$/i.test(u) ||
        /^data:image\/(png|jpe?g|gif|webp)[;,]/i.test(u) ||
        // Относительный путь ассета без схемы — свой файл, не javascript:.
        /^[\w][\w./-]*$/.test(u)
      );
    });
    out.push({
      id,
      name: cleanName(typeof a.name === 'string' ? a.name : '') || id,
      image: image ? image.trim() : null, // FB17
      gained,
    });
  }
  return out; // П28NY28-NY04 все медали за бой: молчаливое усечение до шести теряло медали, рендер попапа сам капит DOM и честно пишет «и ещё N»
}
module.exports = { medalsGained };
