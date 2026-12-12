// Blitz Stats — процедурная 3D-модель танка (2.2.7, баг 4).
// Настоящий 3D-рендер на <canvas>: программный растеризатор без
// зависимостей (моделей Wargaming в приложении нет, внешние ссылки
// запрещены). Геометрия строится из ТТХ: тип танка (ТТ/СТ/ЛТ/ПТ —
// башня или рубка, пропорции корпуса) и уровень (масштаб). Драгом —
// полный оборот 360° по горизонтали, ±60° по вертикали.
// Честная подпись в модалке: «Схематичная 3D-модель — построена по ТТХ».
// UMD: window.Tank3DModel в браузере, module.exports в Node (тесты).
((root, factory) => {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.Tank3DModel = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // Палитра: оливковый корпус, тёмные гусеницы, тёмное орудие.
  var COLORS = {
    hull: [92, 102, 80],
    turret: [104, 114, 90],
    casemate: [98, 108, 86],
    track: [52, 56, 52],
    gun: [44, 48, 46],
    hatch: [120, 130, 104],
  };

  // type: 'heavyTank' | 'mediumTank' | 'lightTank' | 'AT-SPG' (и др.).
  // Возврат: { boxes: [{ c:[x,y,z], s:[w,h,d], col:[r,g,b] }] }.
  // Оси: x — ширина, y — высота (вверх), z — длина (нос +z).
  function buildModel(type, tier) {
    var t = String(type || '');
    var tr = Math.max(1, Math.min(10, Number(tier) || 8));
    var k = 0.85 + tr * 0.03; // уровень 1 → 0.88, уровень 10 → 1.15
    var isTD = t === 'AT-SPG';
    var isLT = t === 'lightTank';
    var isHT = t === 'heavyTank';
    var hullL = (isHT ? 3.4 : isTD ? 3.3 : isLT ? 2.9 : 3.1) * k;
    var hullW = (isHT ? 1.9 : isLT ? 1.6 : 1.75) * k;
    var hullH = (isHT ? 0.85 : 0.75) * k;
    var boxes = [];
    var trackH = 0.55 * k;
    var trackW = 0.42 * k;
    // Гусеницы (левая/правая).
    boxes.push({
      c: [-(hullW / 2 + trackW / 2 - 0.05), trackH / 2, 0],
      s: [trackW, trackH, hullL],
      col: COLORS.track,
    });
    boxes.push({
      c: [hullW / 2 + trackW / 2 - 0.05, trackH / 2, 0],
      s: [trackW, trackH, hullL],
      col: COLORS.track,
    });
    // Корпус.
    boxes.push({
      c: [0, trackH + hullH / 2 - 0.05, 0],
      s: [hullW, hullH, hullL],
      col: COLORS.hull,
    });
    var topY = trackH + hullH - 0.05;
    if (isTD) {
      // ПТ: неподвижная рубка + длинное орудие.
      var caseL = hullL * 0.55;
      var caseH = 0.62 * k;
      boxes.push({
        c: [0, topY + caseH / 2, -hullL * 0.12],
        s: [hullW * 0.86, caseH, caseL],
        col: COLORS.casemate,
      });
      boxes.push({
        c: [0, topY + caseH * 0.55, hullL / 2 + 0.85 * k],
        s: [0.16 * k, 0.16 * k, 1.7 * k],
        col: COLORS.gun,
      });
    } else {
      // Башня + орудие + люк.
      var turW = (isHT ? 1.25 : isLT ? 0.95 : 1.1) * k;
      var turL = (isHT ? 1.5 : isLT ? 1.2 : 1.35) * k;
      var turH = (isHT ? 0.62 : 0.55) * k;
      boxes.push({
        c: [0, topY + turH / 2, -hullL * 0.05],
        s: [turW, turH, turL],
        col: COLORS.turret,
      });
      boxes.push({
        c: [0, topY + turH + 0.04, -hullL * 0.05],
        s: [0.42 * k, 0.08 * k, 0.42 * k],
        col: COLORS.hatch,
      });
      boxes.push({
        c: [0, topY + turH * 0.6, turL / 2 + hullL * 0.12 + 0.7 * k],
        s: [0.14 * k, 0.14 * k, 1.5 * k],
        col: COLORS.gun,
      });
    }
    return { boxes: boxes };
  }

  var FACES = [
    { idx: [0, 1, 2, 3], n: [0, 0, 1] }, // перед (+z)
    { idx: [4, 5, 6, 7], n: [0, 0, -1] }, // зад
    { idx: [0, 4, 5, 1], n: [0, 1, 0] }, // верх
    { idx: [3, 2, 6, 7], n: [0, -1, 0] }, // низ
    { idx: [1, 5, 6, 2], n: [1, 0, 0] }, // правый бок
    { idx: [0, 3, 7, 4], n: [-1, 0, 0] }, // левый бок
  ];

  function rotPoint(p, cosY, sinY, cosX, sinX) {
    var x = p[0],
      y = p[1],
      z = p[2];
    var x1 = x * cosY + z * sinY;
    var z1 = -x * sinY + z * cosY;
    var y2 = y * cosX - z1 * sinX;
    var z2 = y * sinX + z1 * cosX;
    return [x1, y2, z2];
  }

  function shade(col, b) {
    var f = Math.max(0.35, Math.min(1.15, b));
    return (
      'rgb(' +
      Math.round(col[0] * f) +
      ',' +
      Math.round(col[1] * f) +
      ',' +
      Math.round(col[2] * f) +
      ')'
    );
  }

  // canvas — <canvas>, model — из buildModel, rotX/rotY — градусы.
  // Возвращает число нарисованных полигонов (0 — модель пуста).
  // Камера — со стороны носа танка (+z): передние грани (n[2] > 0)
  // видимы, ближнее — больший z. Базовый разворот −25° — сразу вид
  // 3/4, а не плоский «в лоб».
  function drawModel(canvas, model, rotX, rotY) {
    if (!canvas || !model || !model.boxes || !model.boxes.length) return 0;
    var ctx = canvas.getContext ? canvas.getContext('2d') : null;
    if (!ctx) return 0;
    var W = canvas.width || 640;
    var H = canvas.height || 340;
    var radY = (((rotY || 0) - 25) * Math.PI) / 180;
    var radX = ((rotX || 0) * Math.PI) / 180;
    var cosY = Math.cos(radY),
      sinY = Math.sin(radY);
    var cosX = Math.cos(radX),
      sinX = Math.sin(radX);
    var light = [-0.4, 0.75, 0.5]; // свет сверху спереди слева
    var ll = Math.sqrt(light[0] * light[0] + light[1] * light[1] + light[2] * light[2]);
    light = [light[0] / ll, light[1] / ll, light[2] / ll];
    var f = 4.2; // фокус слабой перспективы
    var scale = Math.min(W, H) / 3.1;
    var cx = W / 2;
    var cy = H * 0.56;
    ctx.clearRect(0, 0, W, H);
    // Тень под танком (низ модели — y=0, экранная y=cy).
    try {
      ctx.beginPath();
      ctx.ellipse(cx, cy + H * 0.03, W * 0.3, H * 0.05, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fill();
    } catch (e) {
      /* ellipse недоступен в старых контекстах */
    }
    var faces = [];
    model.boxes.forEach((box) => {
      var c = box.c,
        s = box.s;
      var hx = s[0] / 2,
        hy = s[1] / 2,
        hz = s[2] / 2;
      var v = [
        [c[0] - hx, c[1] - hy, c[2] + hz],
        [c[0] + hx, c[1] - hy, c[2] + hz],
        [c[0] + hx, c[1] + hy, c[2] + hz],
        [c[0] - hx, c[1] + hy, c[2] + hz],
        [c[0] - hx, c[1] - hy, c[2] - hz],
        [c[0] + hx, c[1] - hy, c[2] - hz],
        [c[0] + hx, c[1] + hy, c[2] - hz],
        [c[0] - hx, c[1] + hy, c[2] - hz],
      ].map((p) => rotPoint(p, cosY, sinY, cosX, sinX));
      FACES.forEach((fc) => {
        var pts = fc.idx.map((i) => v[i]);
        var n = rotPoint(fc.n, cosY, sinY, cosX, sinX);
        // Задние грани (нормаль от камеры) не рисуем.
        if (n[2] <= 0.02) return;
        var zAvg = (pts[0][2] + pts[1][2] + pts[2][2] + pts[3][2]) / 4;
        var bright = 0.55 + 0.45 * Math.max(0, n[0] * light[0] + n[1] * light[1] + n[2] * light[2]);
        faces.push({ pts: pts, z: zAvg, col: box.col, bright: bright });
      });
    });
    // Painter's: дальние грани первыми (камера на +z: дальнее — меньший z).
    faces.sort((a, b) => a.z - b.z);
    faces.forEach((fc) => {
      var proj = fc.pts.map((p) => {
        var s2 = f / (f - p[2] + 2.2);
        return [cx + p[0] * scale * s2, cy - p[1] * scale * s2];
      });
      ctx.beginPath();
      ctx.moveTo(proj[0][0], proj[0][1]);
      ctx.lineTo(proj[1][0], proj[1][1]);
      ctx.lineTo(proj[2][0], proj[2][1]);
      ctx.lineTo(proj[3][0], proj[3][1]);
      ctx.closePath();
      ctx.fillStyle = shade(fc.col, fc.bright);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1;
      ctx.stroke();
    });
    return faces.length;
  }

  return { buildModel: buildModel, drawModel: drawModel };
});
