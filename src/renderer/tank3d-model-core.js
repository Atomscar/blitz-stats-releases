// tank3d-model-core.js — 2.3.0, распил renderer/tank3d-model.js
// (685 строк) ради ratchet ≤600: типы/safeNum/цвета, геометрия
// (призмы, скошенный ящик, цилиндры) и buildModel вынесены дословно,
// без изменения поведения. UMD как у родителя: в браузере грузится
// ПЕРЕД tank3d-model.js (root.Tank3DModelCore), в Node родитель
// требует его сам и реэкспортирует прежний API Tank3DModel (===).
((root, factory) => {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.Tank3DModelCore = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // ПРЕНД-C9: SPG нет — в Blitz САУ не существует, модель не выдумывается.
  var TYPES = { heavyTank: 1, mediumTank: 1, lightTank: 1, 'AT-SPG': 1 };
  // ПEZ1-230: null/''/[]/boolean/бросающий valueOf — NaN (неизвестный), не 0/1.
  function safeNum(v) {
    // II24-230: только число или десятичная строка — '0x8' не уровень 8.
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim()))
      // LF28
      return Number(v.trim());
    return NaN;
  }
  var COLORS = {
    hull: [96, 106, 82],
    turret: [122, 132, 104],
    casemate: [102, 112, 88],
    track: [46, 50, 48],
    trackSide: [62, 66, 60],
    wheel: [84, 92, 74],
    hub: [52, 56, 50],
    gun: [58, 62, 58],
    dark: [40, 44, 42],
  };
  // Оси: x — ширина, y — высота вверх, z — длина, нос +z.
  function face(faces, pts, col) {
    // ПCU-230: цвет копируется на грань — мутация одной модели не
    // перекрашивает будущие через общий COLORS.
    faces.push({
      pts: pts.map((q) => (Array.isArray(q) ? q.slice() : q)),
      col: Array.isArray(col) ? col.slice() : col,
    }); // LF27: точки не алиасятся между гранями
  }
  // Призма: профиль в плоскости z-y (точки [z,y] по контуру),
  // выдавлена по x от x0 до x1. Корпус, рубка, гусеницы, крылья.
  function prismZY(faces, profile, x0, x1, col) {
    var n = profile.length;
    var a = profile.map((p) => [x0, p[1], p[0]]);
    var b = profile.map((p) => [x1, p[1], p[0]]);
    face(faces, a.slice().reverse(), col);
    face(faces, b, col);
    for (var i = 0; i < n; i++) {
      var j = (i + 1) % n;
      face(faces, [a[i], a[j], b[j], b[i]], col);
    }
  }
  // Скошенный ящик: нижний и верхний прямоугольники (центр, размеры,
  // сдвиг по z) — башня с наклонными бортами и скошенным лбом.
  function taperedBox(faces, c, bot, top, col) {
    // bot/top: [ширина, длина, сдвигZ]; c: [x, yНиз, z], h в bot[3]
    var h = bot[3];
    var v = [];
    [
      [bot, c[1]],
      [top, c[1] + h],
    ].forEach((pair) => {
      var s = pair[0];
      var y = pair[1];
      var hw = s[0] / 2;
      var hl = s[1] / 2;
      var cz = c[2] + (s[2] || 0);
      v.push(
        [c[0] - hw, y, cz + hl],
        [c[0] + hw, y, cz + hl],
        [c[0] + hw, y, cz - hl],
        [c[0] - hw, y, cz - hl],
      );
    });
    face(faces, [v[0], v[1], v[2], v[3]], col); // низ
    face(faces, [v[7], v[6], v[5], v[4]], col); // верх
    face(faces, [v[0], v[4], v[5], v[1]], col); // лоб +z
    face(faces, [v[3], v[2], v[6], v[7]], col); // корма
    face(faces, [v[1], v[5], v[6], v[2]], col); // правый борт
    face(faces, [v[0], v[3], v[7], v[4]], col); // левый борт
  }
  // Цилиндр между точками p0->p1 радиуса r (ствол, маска, люки).
  function cylinder(faces, p0, p1, r, col, seg) {
    var n = seg || 10;
    var axis = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    var len = Math.hypot(axis[0], axis[1], axis[2]) || 1;
    axis = axis.map((v) => v / len);
    var ref = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    var u = [
      axis[1] * ref[2] - axis[2] * ref[1],
      axis[2] * ref[0] - axis[0] * ref[2],
      axis[0] * ref[1] - axis[1] * ref[0],
    ];
    var ul = Math.hypot(u[0], u[1], u[2]) || 1;
    u = u.map((v) => v / ul);
    var w = [
      axis[1] * u[2] - axis[2] * u[1],
      axis[2] * u[0] - axis[0] * u[2],
      axis[0] * u[1] - axis[1] * u[0],
    ];
    var ring = (p) => {
      var pts = [];
      for (var i = 0; i < n; i++) {
        var t = (i / n) * Math.PI * 2;
        var co = Math.cos(t) * r;
        var si = Math.sin(t) * r;
        pts.push([
          p[0] + u[0] * co + w[0] * si,
          p[1] + u[1] * co + w[1] * si,
          p[2] + u[2] * co + w[2] * si,
        ]);
      }
      return pts;
    };
    var a = ring(p0);
    var b = ring(p1);
    for (var i = 0; i < n; i++) {
      var j = (i + 1) % n;
      face(faces, [a[i], a[j], b[j], b[i]], col);
    }
    face(faces, a.slice().reverse(), col);
    face(faces, b, col);
  }
  // type: класс танка; tier: уровень; opts: {damage, name} — прокси
  // калибра и особые силуэты (низкая рубка SU-122-44). Возврат:
  // {faces, meta:{type,tier,barrelFrom,barrelTo,wheels}} или null.
  function buildModel(type, tier, opts) {
    // II23-230: тип — только строка; ['heavyTank'] не класс танка.
    if (typeof type !== 'string') return null;
    // П23BZ-GY06: та же канонизация класса, что фильтр (EY01): trim +
    // регистр ('HeavyTank'/'at-spg' — heavyTank/AT-SPG).
    var legacyZBT = { heavy: 'heavyTank', medium: 'mediumTank', light: 'lightTank' }[
      type.trim().toLowerCase()
    ]; /* DH1126D16-ZBT03 legacy-классы как в фильтре техники */
    var t =
      legacyZBT ||
      Object.keys(TYPES).find((k) => k.toLowerCase() === type.trim().toLowerCase()) ||
      type.trim();
    if (!Object.hasOwn(TYPES, t)) return null; // ПАW5-230: 'constructor'/'__proto__' — не класс танка
    var o = opts && typeof opts === 'object' ? opts : {};
    // ПРЕНД-C9: tier честный — вне 1..11 (MAX_TIER, Update 2.0) геометрия
    // клампится, но meta помечает tierClamped, а не молча врёт уровень.
    // ПBU-230: boolean — не уровень (Number(true)=1 врал в meta).
    /* DH2046D16-ZIO04 форма уровня как в фильтре: '8e0'/'+8' — не уровень */
    var tierRaw =
      typeof tier === 'number'
        ? tier
        : typeof tier === 'string' && /^-?\d+(\.\d+)?$/.test(tier.trim())
          ? Number(tier.trim())
          : NaN;
    var tierKnown = Number.isFinite(tierRaw);
    // DH1709-LK07: дробный уровень не округляется вверх в выдуманный
    // (8.5 — не 9) и не называется клампом: геометрия по floor, факт
    // дробности — отдельный tierRounded, кламп — только выход за 1..11.
    // ПCU-230: tier=-5 честно клампится к 1 с флагом, не врёт «8».
    var tierInt = tierKnown ? Math.floor(tierRaw) : 8;
    var tr = Math.max(1, Math.min(11, tierInt)); // XI — настоящий уровень, не кламп к X
    var k = 0.88 + tr * 0.025; // ур.1 -> 0.905, ур.10 -> 1.13, ур.11 -> 1.155
    var isHT = t === 'heavyTank';
    var isLT = t === 'lightTank';
    var isTD = t === 'AT-SPG';
    var name = '';
    try {
      name = typeof o.name === 'string' ? o.name : '';
    } catch (_e) {
      name = ''; // ПBU-230: бросающий getter имени — безымянная модель
    }
    var lowTD = isTD && /(?:^|[^0-9a-zа-яё])(?:su|су)-122-44(?![0-9a-zа-яё])/i.test(name); // LF26
    // FW-230: бросающий getter damage — калибр по умолчанию, не throw.
    var dmgRaw;
    try {
      dmgRaw = o.damage;
    } catch (_e) {
      dmgRaw = null;
    }
    var dmg = safeNum(dmgRaw);
    var cal =
      Number.isFinite(dmg) && dmg > 0 ? Math.max(0.78, Math.min(1.4, Math.sqrt(dmg / 320))) : 1;
    var hullL = (isHT ? 3.5 : isTD ? 3.45 : isLT ? 3.0 : 3.25) * k;
    var hullW = (isHT ? 1.85 : isLT ? 1.55 : 1.72) * k;
    var trackH = 0.62 * k;
    var trackW = 0.4 * k;
    var faces = [];
    var wheels = 0;
    // Гусеницы: скошенные концы, бортовая плита, катки с втулками.
    [-1, 1].forEach((side) => {
      var xc = side * (hullW / 2 + trackW / 2 - 0.06 * k);
      var prof = [
        [-hullL / 2 + 0.34 * k, 0.04],
        [hullL / 2 - 0.34 * k, 0.04],
        [hullL / 2, trackH * 0.52],
        [hullL / 2 - 0.3 * k, trackH],
        [-hullL / 2 + 0.3 * k, trackH],
        [-hullL / 2, trackH * 0.52],
      ];
      prismZY(faces, prof, xc - trackW / 2, xc + trackW / 2, COLORS.track);
      // Бортовая плита чуть светлее — гусеница читается объёмом.
      var xo = xc + side * (trackW / 2 + 0.012);
      prismZY(
        faces,
        prof.map((p) => [p[0] * 0.96, 0.1 + p[1] * 0.8]),
        Math.min(xc, xo),
        Math.max(xc, xo),
        COLORS.trackSide,
      );
      var nW = isLT ? 5 : 6;
      for (var i = 0; i < nW; i++) {
        var z = -hullL / 2 + 0.52 * k + (i * (hullL - 1.04 * k)) / (nW - 1);
        var r = (isHT ? 0.235 : 0.215) * k;
        var xw = xc + side * (trackW / 2 + 0.02);
        cylinder(
          faces,
          [xw - side * 0.05, r + 0.05, z],
          [xw + side * 0.03, r + 0.05, z],
          r,
          COLORS.wheel,
          12,
        );
        cylinder(
          faces,
          [xw + side * 0.03, r + 0.05, z],
          [xw + side * 0.07, r + 0.05, z],
          r * 0.42,
          COLORS.hub,
          10,
        );
        wheels++;
      }
      // Крыло над гусеницей.
      prismZY(
        faces,
        [
          [-hullL / 2 - 0.04, trackH + 0.1 * k],
          [hullL / 2 + 0.04, trackH + 0.1 * k],
          [hullL / 2 + 0.04, trackH + 0.17 * k],
          [-hullL / 2 - 0.04, trackH + 0.17 * k],
        ],
        xc - trackW / 2 - 0.02,
        xc + trackW / 2 + 0.02,
        COLORS.hull,
      );
    });
    // Корпус: нижняя часть + скошенный верхний лист (гласис).
    var hullBaseY = trackH * 0.55;
    var hullTopY = trackH + (isHT ? 0.52 : 0.46) * k;
    prismZY(
      faces,
      [
        [-hullL / 2 + 0.12 * k, hullBaseY],
        [hullL / 2 - 0.1 * k, hullBaseY],
        [hullL / 2 - 0.42 * k, hullTopY],
        [-hullL / 2 + 0.2 * k, hullTopY],
        [-hullL / 2, hullBaseY + 0.24 * k],
      ],
      -hullW / 2,
      hullW / 2,
      COLORS.hull,
    );
    var barrelFrom = null;
    var barrelTo = null;
    function gun(x, y, zMantlet, len, r, lift) {
      // Маска: ствол начинается ВНУТРИ маски, зазора нет по построению.
      cylinder(
        faces,
        [x, y, zMantlet - 0.16 * k],
        [x, y + (lift || 0) * 0.16, zMantlet + 0.14 * k],
        r * 2.1,
        COLORS.turret,
        10,
      );
      var z0 = zMantlet - 0.05;
      var z1 = zMantlet + len;
      var y1 = y + (lift || 0) * len;
      cylinder(faces, [x, y, z0], [x, y1, z1], r, COLORS.gun, 10);
      // Эжектор (утолщение) и дульный тормоз у среза.
      var ze = zMantlet + len * 0.62;
      cylinder(
        faces,
        [x, y + (lift || 0) * len * 0.62, ze],
        [x, y + (lift || 0) * len * 0.74, zMantlet + len * 0.74],
        r * 1.45,
        COLORS.gun,
        10,
      );
      cylinder(
        faces,
        [x, y + (lift || 0) * len * 0.9, zMantlet + len * 0.9],
        [x, y1, z1],
        r * 1.55,
        COLORS.dark,
        10,
      );
      barrelFrom = [x, y, z0];
      barrelTo = [x, y1, z1];
    }
    if (isTD) {
      // Рубка ПТ-САУ: скошенный лоб, крыша ниже башни.
      var caseH = (lowTD ? 0.42 : 0.58) * k;
      var caseFrontZ = hullL * (lowTD ? 0.3 : 0.26);
      var caseRearZ = -hullL * 0.4;
      prismZY(
        faces,
        [
          [caseRearZ, hullTopY - 0.04],
          [caseFrontZ + 0.34 * k, hullTopY - 0.04],
          [caseFrontZ - 0.28 * k, hullTopY + caseH],
          [caseRearZ + 0.1 * k, hullTopY + caseH],
        ],
        -hullW * 0.44,
        hullW * 0.44,
        COLORS.casemate,
      );
      // Люк на крыше рубки.
      cylinder(
        faces,
        [-hullW * 0.18, hullTopY + caseH, -hullL * 0.18],
        [-hullW * 0.18, hullTopY + caseH + 0.07 * k, -hullL * 0.18],
        0.17 * k,
        COLORS.turret,
        10,
      );
      var gy = hullTopY + caseH * (lowTD ? 0.52 : 0.58);
      var gz = caseFrontZ + 0.1 * k;
      gun(0, gy, gz, (lowTD ? 1.95 : 1.85) * k * cal, 0.072 * k * cal, 0.015);
    } else {
      // Башня: наклонные борта, скошенный лоб, кормовая ниша, люки.
      var turW = (isHT ? 1.3 : isLT ? 0.98 : 1.14) * k;
      var turL = (isHT ? 1.62 : isLT ? 1.28 : 1.45) * k;
      var turH = (isHT ? 0.64 : 0.57) * k;
      var turZ = -hullL * 0.04;
      taperedBox(
        faces,
        [0, hullTopY - 0.03, turZ],
        [turW, turL, 0, turH],
        [turW * 0.78, turL * 0.8, -turL * 0.07],
        COLORS.turret,
      );
      // Кормовая ниша башни.
      taperedBox(
        faces,
        [0, hullTopY + turH * 0.28, turZ - turL * 0.58],
        [turW * 0.72, turL * 0.3, 0, turH * 0.55],
        [turW * 0.62, turL * 0.24, -0.04],
        COLORS.turret,
      );
      var roofY = hullTopY - 0.03 + turH;
      cylinder(
        faces,
        [-turW * 0.2, roofY, turZ - turL * 0.08],
        [-turW * 0.2, roofY + 0.09 * k, turZ - turL * 0.08],
        0.19 * k,
        COLORS.hull,
        12,
      );
      cylinder(
        faces,
        [turW * 0.22, roofY, turZ + turL * 0.05],
        [turW * 0.22, roofY + 0.05 * k, turZ + turL * 0.05],
        0.14 * k,
        COLORS.hull,
        10,
      );
      var gy2 = hullTopY + turH * 0.58;
      var gz2 = turZ + turL * 0.42;
      gun(
        0,
        gy2,
        gz2,
        (isHT ? 1.85 : isLT ? 1.7 : 1.9) * k * cal,
        (isHT ? 0.078 : 0.064) * k * cal,
        0.01,
      );
    }
    return {
      faces: faces,
      meta: {
        type: t,
        // GU19-230: неизвестный уровень отличим от настоящего 8.
        tier: tierKnown ? tr : null,
        tierKnown: tierKnown,
        tierClamped: tierKnown && (tierInt < 1 || tierInt > 11),
        tierRounded: tierKnown && tierRaw !== tierInt, // DH1709-LK07
        wheels: wheels,
        barrelFrom: barrelFrom,
        barrelTo: barrelTo,
        hullL: hullL,
        hullW: hullW,
      },
    };
  }
  // II25-230: экспорты заморожены, как у соседних модулей.
  return Object.freeze({
    buildModel: buildModel,
    TYPES: Object.freeze(Object.keys(TYPES)),
  });
});
