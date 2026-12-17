// Blitz Stats 2.3.0 — единый источник картинок танков.
// Факт владельца на ПК 13 Dec 2026 15:05 CET по тестовому попапу после
// боя: «или хотя бы картинки как в виджете при сессии» — в попапе была
// грубая схематичная процедурная 3D-модель (canvas, tank3d-model.js),
// а в виджете сессии, «Технике» и таблице сессии — настоящая локальная
// картинка танка assets/offline/tanks/big/<id>.webp (742 файла в
// комплекте, сеть не нужна). Теперь ОДИН resolver на всех: виджет
// сессии, попап после боя и техника получают путь картинки только
// отсюда (index.html tankImg/tankImgErr и toast.html — тонкие
// делегаты), трёх копий логики больше нет.
// Качественная 3D — только если реально есть локальный ассет модели и
// она явно включена (popupTankVisual opts.quality3d + opts.modelSrc);
// процедурный схематичный растеризатор качественной 3D не считается и
// в попап не возвращается. Нет картинки — честный fallback: плашка-
// эмблема с подписью танка (kind 'fallback', label), не битая картинка
// и не грубая модель. Внешних URL resolver не отдаёт: https-адреса из
// энциклопедии/кэша при известном id заменяются локальным файлом, без
// id — fallback (CSP img-src 'self' всё равно режет https).
// UMD: window.TankImage230 в браузере, module.exports в Node (proof).
((root, factory) => {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.TankImage230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // Нейтральная плашка «нет картинки» (та же, что была в index.html:
  // без силуэта танка — силуэт убран решением владельца раньше).
  var PLACEHOLDER =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="40" viewBox="0 0 64 40"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b3a4d"/><stop offset="1" stop-color="#1b2634"/></linearGradient></defs><rect width="64" height="40" rx="6" fill="url(#g)"/><text x="32" y="26" font-family="sans-serif" font-size="16" font-weight="bold" fill="#7d90a5" text-anchor="middle">?</text></svg>',
    );
  var DESKTOP_BASE = '../assets/offline/tanks/big/';
  var WEB_BASE = 'assets/tanks/big/';
  var FALLBACK_CAPTION = 'картинки танка нет';
  // Фронт AH: XI-танки Update 2.0 (id и официальных картинок до выхода
  // нет) — собственные плашки assets/.../tanks/xi/<slug>.svg с честной
  // подписью, чужие ассеты не копируются. С реальным id приоритет у
  // big/<id>.webp; плашка — только без id или когда файла id нет.
  var XI_CAPTION = 'своя плашка Blitz Stats; официальная картинка — после выхода Update 2.0';
  var XI_SLUGS = {
    'as-xx 40 t': 'as-xx-40t',
    'as-xx40t': 'as-xx-40t',
    'object 432u': 'object-432u',
    object432u: 'object-432u',
    'объект 432у': 'object-432u',
    объект432у: 'object-432u',
    hirschkäfer: 'hirschkafer',
    taschenratte: 'taschenratte',
    'ho-ri 4': 'ho-ri-4',
    'ho-ri4': 'ho-ri-4',
    'xm69 hacker': 'xm69-hacker',
    'kr-1': 'kr-1',
    'кр-1': 'kr-1',
    'bz-79': 'bz-79',
    'black rock': 'black-rock',
    'ho-ri iv': 'ho-ri-4', // П29PF29-PF08 римская форма
    hirschkafer: 'hirschkafer', // П29PF29-PF08 ASCII без умлаута
  };
  function xiPlate(name, base, id) {
    // П29PF29-PF08: склеенные варианты (BlackRock/XM69Hacker/AS-XX 40t)
    // — тот же ключ без пробелов/дефисов и с ä→a, что каноническое имя.
    var key = String(name || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();
    var slug = Object.prototype.hasOwnProperty.call(XI_SLUGS, key) ? XI_SLUGS[key] : null; // DH1746D16-ZGA01 словарь только по собственному ключу
    if (!slug) {
      var compact = key.replace(/ä/g, 'a').replace(/[\s_-]+/g, '');
      for (var k in XI_SLUGS) {
        if (
          Object.prototype.hasOwnProperty.call(XI_SLUGS, k) &&
          k.replace(/ä/g, 'a').replace(/[\s_-]+/g, '') === compact
        ) {
          // DH1746D16-ZGA01
          slug = XI_SLUGS[k];
          break;
        }
      }
    }
    if (!slug || typeof slug !== 'string') return null; // DH1746D16-ZGA01
    return Object.freeze({
      kind: 'image',
      src: cleanBase(base).replace(/big\/$/, 'xi/') + slug + '.svg',
      tankId: id || null,
      name: name,
      label: name,
      caption: XI_CAPTION,
    });
  }
  function noteSwallowed(err) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(err);
  }
  // Снимок поля одним чтением: бросающий getter чужого объекта не
  // роняет рендер виджета/попапа.
  function safeGet(obj, key) {
    try {
      return obj && typeof obj === 'object' ? obj[key] : undefined;
    } catch (err) {
      noteSwallowed(err);
      return undefined;
    }
  }
  // id в путь офлайн-картинки — только положительное целое в границах
  // safe integer: '../../secret' и 1e21 путём файла не становятся.
  function validTankId(v) {
    var n =
      NaN; /* DH2206D16-ZJK01 канон id как TankSpecs.get: '+49'/'49.0'/'0x31'/'4.9e1' — тот же танк */
    if (typeof v === 'number') n = v;
    else if (typeof v === 'bigint') n = v > 0n && v <= 9007199254740991n ? Number(v) : NaN;
    else if (typeof v === 'string') {
      var t = v.trim();
      if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
        var bx = BigInt(t.replace(/^[+]/, ''));
        n = bx <= 9007199254740991n ? Number(bx) : NaN;
      } else if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) {
        var bd = BigInt(t.replace(/^[+]/, '').replace(/\.0+$/, ''));
        n = bd <= 9007199254740991n ? Number(bd) : NaN;
      } else if (
        /^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) &&
        t.replace(/\D/g, '').length <= 15
      )
        n = Number(t);
    }
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  function tankIdOf(input) {
    var ids = [
      validTankId(safeGet(input, 'tankId')),
      validTankId(safeGet(input, 'tank_id')),
      validTankId(safeGet(input, 'id')),
    ].filter((x) => x != null);
    var uniq = [...new Set(ids)];
    return { id: uniq.length === 1 ? uniq[0] : null, conflict: uniq.length > 1 };
  } // DH1419D16-ZDW01 конфликт форм id — карантин, не первый танк
  function cleanBase(base) {
    return base === WEB_BASE ? WEB_BASE : DESKTOP_BASE;
  }
  function offlineTankIcon(id, base) {
    var n = validTankId(id);
    return n == null ? PLACEHOLDER : cleanBase(base) + n + '.webp';
  }
  function cleanName(v) {
    if (typeof v !== 'string') return '';
    // П27FQ-XI09: подпись без bidi/невидимок (класс JD05 period-tanks:
    // U+202E переворачивал визуальный порядок) и обрезка по кодовым
    // точкам, а не кодовым единицам — суррогатная пара не рвётся,
    // одинокие суррогаты входа выбрасываются.
    var cleaned = v
      .replace(
        // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi вырезаются намеренно
        /[\u0000-\u001f\u007f-\u009f]/g,
        ' ',
      )
      .replace(
        /[\u00ad\u061c\u061d\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\ufeff]|[\u180b-\u180f]|[\ufe00-\ufe0f]/g,
        '',
      )
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
    return Array.from(cleaned).slice(0, 80).join('').trim();
  }
  // Только локальные ассеты, растровые data URI и https без
  // кавычек/пробелов (та же проверка, что была safeImgSrc в index.html;
  // data:image/svg+xml — исполняемый SVG, не картинка).
  function safeImgSrc(u, allowModelAsset) {
    // DH0854-CU02: пустой адрес — '' («картинки нет»), не плашка «?»:
    // data-fb медали без image не должен показывать танковый «?».
    if (u == null || (typeof u === 'string' && !u.trim())) return '';
    if (typeof u !== 'string') return ''; // П28MO28-MO03: запрещённый адрес любого вида — '' для fallback
    var v = u.trim();
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы в адресе картинки запрещены
    if (/["'<>\\\s\u0000-\u001f\u007f]/.test(v)) return ''; // П28MO28-MO03
    // П28NG28DH-NG07: схема/MIME/base64 регистронезависимы, а сам
    // base64 обязан быть синтаксически целым (данные + не более двух
    // '=' в конце, длина кратна 4 при паддинге): '====' картинкой не
    // считается и первый fallback медали не занимает.
    var dataUri = /^data:image\/(?:png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(v);
    if (dataUri) {
      var payload = dataUri[1];
      var pad = payload.length - payload.replace(/=+$/, '').length;
      if (pad === 0 ? payload.length % 4 !== 1 : payload.length % 4 === 0) return v;
      return '';
    }
    var local = /^(?:\.\.\/)?assets\/(.+)$/.exec(v);
    if (local) {
      // П28NG28DH-NG04: query/fragment (?v=2 кэш-бастинг, #frag) —
      // не часть пути: расширение и сегменты проверяются по пути до
      // них, как https с query принимается целиком.
      var localPath = local[1].split(/[?#]/)[0];
      var segs = localPath.split('/');
      // П25CG-PB04: локальный путь картинкой объявляется только с
      // картинным расширением — страница/модель/текст не картинка танка
      // (модель 3D проверяется отдельно в popupTankVisual).
      var isImageAsset =
        /\.(?:png|jpe?g|webp|gif|svg|avif|bmp|ico)$/i.test(localPath) ||
        (allowModelAsset === true && /\.(?:glb|gltf)$/i.test(localPath));
      if (
        isImageAsset &&
        segs.every((s) => s && s !== '.' && s !== '..' && /^[A-Za-z0-9._-]+$/.test(s))
      )
        return v;
      return ''; // П28MO28-MO03: битый локальный путь не блокирует fallback медали
    }
    // DH1619-KH03: тот же allowlist хостов, что web EB11, не любой https.
    if (
      /^https:\/\/(api\.worldoftanks\.eu|static\.wikia\.nocookie\.net|api\.blitzkit\.app)\//i.test(
        v,
      ) /* DH2206D16-ZJK07 схема/хост регистронезависимы */
    )
      return v;
    // П27IB-YS02 + П28MO28-MO03: запрещённый адрес любого вида
    // (http(s)-хост вне allowlist, javascript:, file:, прочий мусор) —
    // '' как web: вызывающий пробует следующий fallback медали, а
    // плашка — только финальный fallback вызывающего, не здесь.
    return '';
  }
  // П28NG28DH-NG02/NG03: состояние списка известных id — 'absent'
  // (списка нет: не передан, пуст или без единого валидного id —
  // файл пробуется, решает onerror), 'has', 'miss'. Кэша по
  // идентичности объекта нет: мутация того же Set/Map/массива
  // видна сразу; Map читается по ключам, не парами. Прямой has —
  // быстрый путь вызывающего (числовой Set), скан только при
  // промахе прямого ключа (строки с нулями '049').
  function knownState(knownIds, id) {
    if (!knownIds) return 'absent';
    try {
      var values = null;
      if (typeof knownIds.has === 'function') {
        if (knownIds.has(id) || knownIds.has(String(id))) return 'has';
        values = typeof knownIds.keys === 'function' ? knownIds.keys() : knownIds;
      } else if (Array.isArray(knownIds)) {
        values = knownIds;
      } else {
        return 'absent'; // неподдерживаемый вид — как без списка
      }
      var anyValid = false;
      for (var v of values) {
        var n = validTankId(v);
        if (n == null) continue;
        anyValid = true;
        if (n === id) return 'has';
      }
      return anyValid ? 'miss' : 'absent';
    } catch (err) {
      noteSwallowed(err);
      return 'miss';
    }
  }
  function knownHas(knownIds, id) {
    return knownState(knownIds, id) !== 'miss';
  }
  // Главный resolver. input: {tankId|tank_id|id, image, imageLarge,
  // name}. opts: {base, knownIds}. Возвращает замороженный
  // {kind:'image'|'fallback', src, tankId, name, label}: src для
  // fallback — PLACEHOLDER, label — подпись танка для плашки-эмблемы.
  function resolveTankImage(input, opts) {
    var base = cleanBase(safeGet(opts, 'base'));
    var knownIds = safeGet(opts, 'knownIds');
    var idInfo = tankIdOf(input); // DH1419D16-ZDW01 битая форма не прячет валидную, конфликт — карантин ниже
    var id = idInfo.id;
    var name = cleanName(safeGet(input, 'name'));
    var label = name || 'Танк не определён';
    var fallback = Object.freeze({
      kind: 'fallback',
      src: PLACEHOLDER,
      tankId: id,
      name: name,
      label: label,
      caption: FALLBACK_CAPTION,
    });
    if (idInfo.conflict) return fallback; // DH1419D16-ZDW01
    var plate = xiPlate(name, base, id);
    // П26EL-VC07: XI-танк с id, но без файла big в известном списке
    // (или без списка, включая пустой — П28NG28DH-NG03) —
    // собственная плашка, а не отсутствующий файл; когда файл
    // появится и id войдёт в knownIds, big победит.
    if (plate && id && knownState(knownIds, id) !== 'has') return plate;
    // П23BR-GG05: при известном id картинка всегда файл этого танка —
    // любой локальный ассет (small чужого, логотип) не доверяется.
    if (id) return imageResult(id, name, label, base, knownIds, plate || fallback);
    // П25BN-NR06: без id своя плашка XI важнее любой картинки (https,
    // локальный big-файл чужого танка и прочие пути без id).
    if (plate) return plate;
    // П27HQ-YK03 (класс NR06): сюда попадаем только без id (с id —
    // imageResult выше), а без id любой локальный ассет (small
    // чужого танка, логотип, big) и https не доверяются: картинкой
    // танка остаётся только своя XI-плашка или честный fallback.
    if (id) return imageResult(id, name, label, base, knownIds, plate || fallback);
    return plate || fallback;
  }
  function imageResult(id, name, label, base, knownIds, fallback) {
    // Известный список файлов передан и танка в нём нет (новый танк,
    // картинки в комплекте ещё нет) — сразу честный fallback.
    if (!knownHas(knownIds, id)) return fallback;
    return Object.freeze({
      kind: 'image',
      src: base + id + '.webp',
      tankId: id,
      name: name,
      label: label,
      caption: '',
    });
  }
  // Цепочка при ошибке загрузки <img> (бывший tankImgErr): локальный
  // файл по id -> плашка. Стадия хранится вызывающим в dataset.fbk.
  function nextFallbackSrc(state, base) {
    var tid = validTankId(safeGet(state, 'tankId'));
    var stageRaw = safeGet(state, 'stage');
    var stage =
      typeof stageRaw === 'number' && Number.isInteger(stageRaw)
        ? String(stageRaw)
        : typeof stageRaw === 'string' && /^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(stageRaw.trim())
          ? String(Number(stageRaw.trim()))
          : stageRaw; /* DH2206D16-ZJK04 стадия '+1'/'1.0' — та же стадия 1, цепочка терминальна */
    var src = safeGet(state, 'src');
    // П26EL-VC07: ошибка файла XI-танка ведёт в его собственную
    // плашку по имени, а не в нейтральный «?».
    var plate = xiPlate(cleanName(safeGet(state, 'name')), base, tid);
    // П28NG28DH-NG01: стадия '2' (XI-плашка) и сама плашка/нейтральная
    // плашка в src терминальны — big после плашки не пробуется снова,
    // цепочка big -> плашка -> «?» не зацикливается пинг-понгом.
    if (
      stage === '2' ||
      src === PLACEHOLDER ||
      (plate && typeof src === 'string' && src.indexOf('/tanks/xi/') !== -1)
    )
      return Object.freeze({ src: PLACEHOLDER, stage: '2' });
    if (plate) return Object.freeze({ src: plate.src, stage: '2' });
    if (
      tid &&
      stage !== '1' &&
      !(
        typeof src === 'string' &&
        src.indexOf('assets/') !== -1 &&
        src.indexOf('/tanks/big/' + tid + '.webp') !== -1 // DH1709-LK06: только свой big, чужой ведёт к своему файлу
      )
    )
      return Object.freeze({ src: cleanBase(base) + tid + '.webp', stage: '1' });
    return Object.freeze({ src: PLACEHOLDER, stage: '2' });
  }
  // Что показать в попапе после боя. Качественная 3D — только при
  // явном включении И локальном ассете модели (assets/... без ..);
  // таких ассетов в проекте сейчас нет, поэтому попап честно
  // показывает картинку танка как в виджете сессии, а при её
  // отсутствии — fallback-плашку с подписью. Схематичная процедурная
  // модель сюда не возвращается ни при каких флагах.
  function popupTankVisual(input, opts) {
    if (tankIdOf(input).conflict)
      return resolveTankImage(
        input,
        opts,
      ); /* DH2206D16-ZJK03 конфликт id — карантин и для качественной 3D */
    var quality3d = safeGet(opts, 'quality3d') === true;
    var modelSrc = safeGet(opts, 'modelSrc');
    if (quality3d && typeof modelSrc === 'string') {
      var safe = safeImgSrc(modelSrc, true); // П25CG-PB04: ассет модели — не картинка, свой allowlist
      // П25CE-OU04: качественная 3D — только ассет модели по
      // расширению (glb/gltf); картинка, страница и текст локальным
      // путём видом model3d не объявляются.
      var isLocalAsset =
        !!safe &&
        safe !== PLACEHOLDER &&
        /^(?:\.\.\/)?assets\//.test(safe) &&
        !/^https:/i.test(safe) &&
        /\.(?:glb|gltf)(?:[?#].*)?$/i.test(safe);
      if (isLocalAsset) {
        var img = resolveTankImage(input, opts);
        return Object.freeze({
          kind: 'model3d',
          src: safe,
          tankId: img.tankId,
          name: img.name,
          label: img.label,
          caption: '',
        });
      }
    }
    // П27IB-YS03: попап списка известных id не передаёт. XI-танк с id
    // пробует свой big/<id>.webp: файл уже в комплекте — настоящий
    // рендер, файла нет — onerror попапа уходит в XI-плашку по имени
    // (nextFallbackSrc), цепочка терминальна. Со списком известных id
    // решает resolveTankImage: нет id в списке — сразу плашка.
    var knownIds = safeGet(opts, 'knownIds');
    var idInfo = tankIdOf(input); // DH1419D16-ZDW01 битая форма не прячет валидную, конфликт — карантин ниже
    var id = idInfo.id;
    var name = cleanName(safeGet(input, 'name'));
    // П28NG28DH-NG03: пустой/без валидных id список — как без списка.
    if (knownState(knownIds, id) === 'absent' && id && xiPlate(name, safeGet(opts, 'base'), id)) {
      return Object.freeze({
        kind: 'image',
        src: cleanBase(safeGet(opts, 'base')) + id + '.webp',
        tankId: id,
        name: name,
        label: name,
        caption: '',
      });
    }
    return resolveTankImage(input, opts);
  }
  return Object.freeze({
    PLACEHOLDER: PLACEHOLDER,
    DESKTOP_BASE: DESKTOP_BASE,
    WEB_BASE: WEB_BASE,
    FALLBACK_CAPTION: FALLBACK_CAPTION,
    XI_CAPTION: XI_CAPTION,
    validTankId: validTankId,
    offlineTankIcon: offlineTankIcon,
    safeImgSrc: safeImgSrc,
    resolveTankImage: resolveTankImage,
    nextFallbackSrc: nextFallbackSrc,
    popupTankVisual: popupTankVisual,
  });
});
