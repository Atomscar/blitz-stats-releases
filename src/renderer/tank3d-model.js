// Blitz Stats — процедурная 3D-модель танка (ПИДЕАЛ 2.2.8).
// Программный растеризатор на <canvas> без зависимостей: моделей
// Wargaming в приложении нет, внешние ссылки запрещены. Геометрия —
// не «стопка коробок»: скошенный корпус и башня/рубка (призмы),
// гусеницы со скошенными концами, опорные катки с втулками, крылья,
// маска орудия и ствол, СОЕДИНЁННЫЙ с маской (раньше ствол висел в
// воздухе с зазором — жалоба на SU-122-44), дульный тормоз и эжектор.
// Пропорции — по классу (ТТ/СТ/ЛТ/ПТ; САУ в Blitz нет), уровню и урону орудия
// (прокси калибра: толще урон — толще и длиннее ствол), если переданы.
// Неизвестный класс — null: вызывающий честно показывает иконку танка,
// а не выдуманную модель. Подпись в UI: «схематичная 3D-модель».
// UMD: window.Tank3DModel в браузере, module.exports в Node (тесты).
((root, factory) => {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.Tank3DModel = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // ПРЕНД-C9: SPG нет — в Blitz САУ не существует, модель не выдумывается.
  var TYPES = { heavyTank: 1, mediumTank: 1, lightTank: 1, 'AT-SPG': 1 };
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

  // ---- примитивы: грани {pts:[[x,y,z]...], col:[r,g,b]} ----
  // Оси: x — ширина, y — высота вверх, z — длина, нос +z.
  function face(faces, pts, col) {
    faces.push({ pts: pts, col: col });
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
    var t = String(type || '');
    if (!Object.hasOwn(TYPES, t)) return null; // ПАW5-230: 'constructor'/'__proto__' — не класс танка
    var o = opts && typeof opts === 'object' ? opts : {};
    // ПРЕНД-C9: tier честный — вне 1..10 геометрия клампится, но meta
    // показывает исходный уровень и флаг, а не молчаливые 10.
    var tierRaw = Number(tier);
    var tierKnown = Number.isFinite(tierRaw) && tierRaw > 0;
    // ПАW5-230: уровень целочисленный; 8.5 округляется и помечается clamped.
    var tierInt = tierKnown ? Math.round(tierRaw) : 8;
    var tr = Math.max(1, Math.min(10, tierInt));
    var k = 0.88 + tr * 0.025; // ур.1 -> 0.905, ур.10 -> 1.13
    var isHT = t === 'heavyTank';
    var isLT = t === 'lightTank';
    var isTD = t === 'AT-SPG';
    var name = String(o.name || '');
    var lowTD = isTD && /122-44|су-122/i.test(name); // низкая скошенная рубка
    var dmg = Number(o.damage);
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
        tier: tierKnown ? tierInt : tr,
        tierClamped: tierKnown && tierRaw !== tr,
        wheels: wheels,
        barrelFrom: barrelFrom,
        barrelTo: barrelTo,
        hullL: hullL,
        hullW: hullW,
      },
    };
  }

  function rotPoint(p, cosY, sinY, cosX, sinX) {
    var x1 = p[0] * cosY + p[2] * sinY;
    var z1 = -p[0] * sinY + p[2] * cosY;
    var y2 = p[1] * cosX - z1 * sinX;
    var z2 = p[1] * sinX + z1 * cosX;
    return [x1, y2, z2];
  }
  function shade(col, b) {
    var f = Number.isFinite(b) ? Math.max(0.32, Math.min(1.18, b)) : 1;
    // ПАW5-230: каналы клампятся в 0..255.
    var ch = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(255, Math.round(v * f))) : 0);
    return 'rgb(' + ch(col[0]) + ',' + ch(col[1]) + ',' + ch(col[2]) + ')';
  }

  function faceValid(fc) {
    // ПАW5-230: col ровно [r,g,b], точка ровно [x,y,z] — иначе NaN в кадре.
    return (
      fc &&
      Array.isArray(fc.pts) &&
      fc.pts.length >= 3 &&
      Array.isArray(fc.col) &&
      fc.col.length === 3 &&
      fc.col.every((v) => Number.isFinite(v)) &&
      fc.pts.every(
        (pt) => Array.isArray(pt) && pt.length === 3 && pt.every((v) => Number.isFinite(v)),
      )
    );
  }
  // ПРЕНД-C9: масштаб ФИКСИРОВАННЫЙ для модели+канваса — максимум
  // проекции по всем углам поворота, посчитанный один раз. Раньше
  // масштаб по bbox каждого кадра заставлял модель «дышать».
  function fitScale(model, faces, W, H, radX) {
    // ПАW5-230: ключ включает отпечаток геометрии — та же численность
    // граней при других координатах не даёт stale-масштаб.
    var hash = 0;
    faces.forEach((fc) => {
      fc.pts.forEach((pt) => {
        for (var i = 0; i < 3; i++) {
          hash = (Math.imul(hash, 31) + Math.round(pt[i] * 1000)) | 0;
        }
      });
    });
    var key = W + 'x' + H + ':' + radX.toFixed(3) + ':' + faces.length + ':' + hash;
    if (model._fit && model._fit.key === key) return model._fit;
    var cosX = Math.cos(radX);
    var sinX = Math.sin(radX);
    var maxBw = 0.001;
    var maxBh = 0.001;
    var minYAll = 1e9;
    for (var a = 0; a < 36; a++) {
      var radY = (a * 10 * Math.PI) / 180;
      var cosY = Math.cos(radY);
      var sinY = Math.sin(radY);
      var mnX = 1e9;
      var mxX = -1e9;
      var mnY = 1e9;
      var mxY = -1e9;
      faces.forEach((fc) => {
        fc.pts.forEach((pt) => {
          var q = rotPoint(pt, cosY, sinY, cosX, sinX);
          if (q[0] < mnX) mnX = q[0];
          if (q[0] > mxX) mxX = q[0];
          if (q[1] < mnY) mnY = q[1];
          if (q[1] > mxY) mxY = q[1];
        });
      });
      if (mxX - mnX > maxBw) maxBw = mxX - mnX;
      if (mxY - mnY > maxBh) maxBh = mxY - mnY;
      if (mnY < minYAll) minYAll = mnY;
    }
    var scale = Math.min((W * 0.94) / maxBw, (H * 0.88) / maxBh);
    model._fit = { key: key, scale: scale, bw: maxBw, minY: minYAll };
    return model._fit;
  }

  // rotY=0 — вид 3/4 спереди-сбоку, нос вправо; полный оборот 360°.
  // Масштаб фиксированный (fitScale): модель не обрезается ни на
  // одном угле и не «дышит» при вращении.
  function drawModel(canvas, model, rotX, rotY) {
    if (!canvas || !model || !Array.isArray(model.faces) || !model.faces.length) return 0; // ПАW5-230: faces не массив — 0, не бросок
    // ПAA6-230: rot=Infinity давал NaN-стены, засчитанные как
    // нарисованные; отрицательный canvas тоже рисовался.
    if (rotX != null && !(typeof rotX === 'number' && Number.isFinite(rotX))) return 0;
    if (rotY != null && !(typeof rotY === 'number' && Number.isFinite(rotY))) return 0;
    var W = canvas.width == null ? 640 : canvas.width;
    var H = canvas.height == null ? 340 : canvas.height;
    if (!(typeof W === 'number' && Number.isFinite(W) && W > 0 && W <= 10000)) return 0;
    if (!(typeof H === 'number' && Number.isFinite(H) && H > 0 && H <= 10000)) return 0;
    var ctx = null;
    try {
      ctx = canvas.getContext ? canvas.getContext('2d') : null;
    } catch (_e) {
      return 0; // ПАW5-230: бросающий getContext не роняет pointermove
    }
    if (!ctx) return 0;
    var radY = (((rotY || 0) + 58) * Math.PI) / 180;
    var radX = (((rotX || 0) + 4) * Math.PI) / 180;
    // ПРЕНД-C9: NaN/битая геометрия не рисуется и не считается нарисованной.
    var faces = model.faces.filter(faceValid).slice(0, 20000); // ПАW5-230: кап граней
    if (!faces.length) return 0;
    var cosY = Math.cos(radY);
    var sinY = Math.sin(radY);
    var cosX = Math.cos(radX);
    var sinX = Math.sin(radX);
    var light = [-0.35, 0.8, 0.55];
    var ll = Math.hypot(light[0], light[1], light[2]);
    light = light.map((v) => v / ll);

    var proj = [];
    var minX = 1e9;
    var maxX = -1e9;
    var minY = 1e9;
    var maxY = -1e9;
    faces.forEach((fc) => {
      var pts = fc.pts.map((p) => rotPoint(p, cosY, sinY, cosX, sinX));
      // Нормаль грани (Ньюэлл) — отсекаем задние грани.
      var nx = 0;
      var ny = 0;
      var nz = 0;
      for (var i = 0; i < pts.length; i++) {
        var a = pts[i];
        var b = pts[(i + 1) % pts.length];
        nx += (a[1] - b[1]) * (a[2] + b[2]);
        ny += (a[2] - b[2]) * (a[0] + b[0]);
        nz += (a[0] - b[0]) * (a[1] + b[1]);
      }
      var nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      if (nz <= 0.01) return;
      var zAvg = pts.reduce((s, p) => s + p[2], 0) / pts.length;
      var bright = 0.52 + 0.55 * Math.max(0, nx * light[0] + ny * light[1] + nz * light[2]);
      proj.push({ pts: pts, z: zAvg, col: fc.col, bright: bright });
      pts.forEach((p) => {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
      });
    });
    if (!proj.length) return 0;
    var fit = fitScale(model, faces, W, H, radX);
    var bw = fit.bw;
    var scale = fit.scale;
    var cx = W / 2 - ((minX + maxX) / 2) * scale;
    var cy = H * 0.54 + ((minY + maxY) / 2) * scale;
    ctx.clearRect(0, 0, W, H);
    // Мягкая тень под гусеницами.
    try {
      ctx.beginPath();
      ctx.ellipse(
        W / 2,
        cy - minY * scale + H * 0.015,
        bw * scale * 0.44,
        H * 0.045,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.fill();
    } catch {
      /* ellipse недоступен в старых контекстах — тень не критична */
    }
    proj.sort((a, b) => a.z - b.z);
    proj.forEach((fc) => {
      ctx.beginPath();
      fc.pts.forEach((p, i) => {
        var sx = cx + p[0] * scale;
        var sy = cy - p[1] * scale;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
      ctx.fillStyle = shade(fc.col, fc.bright);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();
    });
    return proj.length;
  }

  return { buildModel: buildModel, drawModel: drawModel, TYPES: Object.keys(TYPES) };
});
