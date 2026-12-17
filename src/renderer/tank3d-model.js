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
// Распил 2.3.0: геометрия и buildModel — tank3d-model-core.js
// (грузится перед этим файлом в браузере, в Node подключается
// require ниже), здесь растеризатор drawModel и прежний публичный
// API (реэкспорт ===).
// UMD: window.Tank3DModel в браузере, module.exports в Node (тесты).
((root, factory) => {
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./tank3d-model-core.js'));
  else root.Tank3DModel = factory(root.Tank3DModelCore);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  var buildModel = Core.buildModel;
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
  // FXR14-230: снимок грани одним доступом к pts/col (getter чужой
  // грани не дёргается по 3-4 раза на валидации+проекции).
  function snapshotFace(fc) {
    try {
      if (!fc || typeof fc !== 'object') return null;
      const ptsIn = fc.pts;
      const colIn = fc.col;
      // ПАW5-230: col ровно [r,g,b], точка ровно [x,y,z] — иначе NaN в кадре.
      // II29-230: точки и цвет КОПИРУЕМ одним чтением каждой координаты:
      // getter-мутация после валидации не рисует NaN-стену.
      if (!Array.isArray(ptsIn) || ptsIn.length < 3 || ptsIn.length > 128) return null;
      if (!Array.isArray(colIn) || colIn.length !== 3) return null;
      const col = [colIn[0], colIn[1], colIn[2]];
      if (!col.every((v) => Number.isFinite(v))) return null;
      const pts = [];
      for (let i = 0; i < ptsIn.length; i++) {
        const pt = ptsIn[i];
        if (!Array.isArray(pt) || pt.length !== 3) return null;
        const copy = [pt[0], pt[1], pt[2]];
        // ПBU-230: переполняющиеся координаты (1e308) — не геометрия модели.
        if (!copy.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6)) return null;
        pts.push(copy);
      }
      return { pts: pts, col: col };
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return null; // FW-230: бросающий getter грани — грань битая, не throw
    }
  }
  // ПРЕНД-C9: масштаб ФИКСИРОВАННЫЙ для модели+канваса — максимум
  // проекции по всем углам поворота, посчитанный один раз. Раньше
  // масштаб по bbox каждого кадра заставлял модель «дышать».
  function fitScale(model, faces, W, H, radX, rawFaces) {
    // ПАW5-230: ключ включает отпечаток геометрии — та же численность
    // граней при других координатах не даёт stale-масштаб.
    // DH-K3: тот же массив граней + размер + угол — кэш без хэша
    // всей геометрии на каждый кадр перетаскивания.
    // FXR13-230: бросающий getter _fit — кэша нет, считаем заново.
    var cachedFit = null;
    try {
      cachedFit = model._fit;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    var key = W + 'x' + H + ':' + radX.toFixed(3) + ':' + faces.length;
    // II28-230: отравленный кэш (_fit.scale=NaN) не доверяем. Тот же
    // массив граней — кэш сразу; новый массив — сверка отпечатка.
    if (
      cachedFit &&
      cachedFit.key === key &&
      cachedFit.hash === geometryHash() && // П24BE-MN06: отпечаток сверяется всегда, мутация геометрии того же массива не даёт stale-масштаб
      Number.isFinite(cachedFit.scale) &&
      cachedFit.scale > 0 &&
      Number.isFinite(cachedFit.bw) &&
      cachedFit.bw > 0 &&
      Number.isFinite(cachedFit.minY)
    )
      return cachedFit;
    var hash = geometryHash();
    function geometryHash() {
      var h = 0;
      faces.forEach((fc) => {
        fc.pts.forEach((pt) => {
          for (var i = 0; i < 3; i++) {
            h = (Math.imul(h, 31) + Math.round(pt[i] * 1000)) | 0;
          }
        });
      });
      return h;
    }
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
    var fit = {
      key: key,
      hash: hash,
      scale: scale,
      bw: maxBw,
      minY: minYAll,
      facesRef: rawFaces, // DH1604-JX10
      w: W,
      h: H,
      radX: radX,
    };
    // FXR12-230: замороженная модель — запись _fit молча падает,
    // возвращаем локальный fit, а не undefined.
    try {
      model._fit = fit;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    return fit;
  }
  // rotY=0 — вид 3/4 спереди-сбоку, нос вправо; полный оборот 360°.
  // Масштаб фиксированный (fitScale): модель не обрезается ни на
  // одном угле и не «дышит» при вращении.
  function drawModel(canvas, model, rotX, rotY) {
    /* DH1049D16-ZBG04 потеря контекста: честный стоп и перерисовка
       последнего кадра после contextrestored, а не пустая сцена. */
    try {
      if (canvas?.addEventListener && !canvas._ctxBound230) {
        if (!canvas._ctxLostBound230) {
          canvas.addEventListener('contextlost', (e) => {
            e.preventDefault();
            canvas._ctxLost230 = true;
            if (canvas.dataset) canvas.dataset.contextLost = '1';
          });
          canvas._ctxLostBound230 = true; /* DH1126D16-ZBT04 флаг после успеха регистрации */
        }
        if (!canvas._ctxRestoredBound230) {
          canvas.addEventListener('contextrestored', () => {
            canvas._ctxLost230 = false;
            if (canvas.dataset) delete canvas.dataset.contextLost;
            const last230 = canvas._lastDraw230;
            if (last230) drawModel(canvas, last230.model, last230.rotX, last230.rotY);
          });
          canvas._ctxRestoredBound230 = true; /* DH1126D16-ZBT04 */
        }
        canvas._ctxBound230 = true;
      }
      const frameZHQ = { model: model, rotX: rotX, rotY: rotY };
      if (canvas?._ctxLost230) {
        canvas._lastDraw230 = frameZHQ;
        return 0;
      } // ПDH1939D16-ZHQ01 актуальный кадр запоминается и при потерянном контексте: contextrestored рисует новый танк/поворот, а не старый
      if (canvas) canvas._lastDraw230 = frameZHQ;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    // II27/28-230: контекст получаем первым — любой отказ рисования
    // (rot=NaN, битая модель) стирает прошлый кадр, не оставляет stale.
    var W;
    var H;
    var ctx = null;
    try {
      W = !canvas || canvas.width == null ? 640 : canvas.width;
      H = !canvas || canvas.height == null ? 340 : canvas.height;
      if (
        canvas &&
        typeof W === 'number' &&
        Number.isFinite(W) &&
        W > 0 &&
        W <= 10000 &&
        typeof H === 'number' &&
        Number.isFinite(H) &&
        H > 0 &&
        H <= 10000
      )
        ctx = canvas.getContext ? canvas.getContext('2d') : null;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return 0; // ПАW5-230: бросающий getContext не роняет pointermove
    }
    var clearFrame = () => {
      try {
        if (ctx) ctx.clearRect(0, 0, W, H);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
      return 0;
    };
    if (!ctx) return 0;
    var rawFaces = null;
    try {
      rawFaces = model ? model.faces : null;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return clearFrame();
    }
    if (!model || !Array.isArray(rawFaces) || !rawFaces.length) return clearFrame();
    // ПAA6-230: rot=Infinity давал NaN-стены; ПCU-230: угол 1e308 — 0.
    // П23BR-GG01: накопленный поворот нормализуется по модулю 360 —
    // 360010° рисует модель, а не стирает кадр.
    var rotOk = (r) =>
      r == null || (typeof r === 'number' && Number.isFinite(r) && Math.abs(r) <= 10000000);
    if (!rotOk(rotX) || !rotOk(rotY)) return clearFrame();
    var normY = (((rotY || 0) % 360) + 360) % 360;
    var normX = (((((rotX || 0) + 180) % 360) + 360) % 360) - 180;
    var radY = ((normY + 58) * Math.PI) / 180;
    var radX = ((normX + 4) * Math.PI) / 180;
    // ПРЕНД-C9: NaN/битая геометрия не рисуется и не считается нарисованной.
    // FW-230: кап ДО фильтра — чужой массив на 50000 граней не
    // обходится целиком ради первых 20000.
    // ПАW5-230: кап граней; GU20-230: и суммарный кап точек — 400 граней
    // по 128 точек не должны давать 50k+ lineTo и тяжёлый fitScale.
    var faces = [];
    var totalPts = 0;
    for (var fi = 0; fi < Math.min(rawFaces.length, 20000); fi++) {
      var rawFace = null;
      try {
        rawFace = rawFaces[fi]; // II26-230: бросающий getter элемента
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        continue;
      }
      var snap = snapshotFace(rawFace);
      if (!snap) continue;
      if (totalPts + snap.pts.length > 32768) break;
      totalPts += snap.pts.length;
      faces.push(snap);
    }
    // ПBU-230: нечего рисовать — стереть прошлый кадр, а не оставлять stale.
    if (!faces.length) {
      try {
        ctx.clearRect(0, 0, W, H);
      } catch (_e) {
        /* контекст мёртв */ if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e);
      }
      return 0;
    }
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
    if (!proj.length) {
      try {
        ctx.clearRect(0, 0, W, H);
      } catch (_e) {
        /* контекст мёртв */ if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e);
      }
      return 0;
    }
    var fit = fitScale(model, faces, W, H, radX, rawFaces);
    if (!Number.isFinite(fit.scale) || !(fit.scale > 0)) return clearFrame(); // II28-230
    var bw = fit.bw;
    var scale = fit.scale;
    var cx = W / 2 - ((minX + maxX) / 2) * scale;
    var cy = H * 0.54 + ((minY + maxY) / 2) * scale;
    try {
      ctx.clearRect(0, 0, W, H);
    } catch (_e) {
      return 0; // ПCU-230: мёртвый контекст не роняет pointermove
    }
    // Мягкая тень под гусеницами.
    try {
      ctx.beginPath();
      // DH1604-JX02: тень целиком внутри канваса и при наклоне —
      // центр клампится по радиусу, низ не срезается краем сцены.
      var shadowRy = H * 0.045;
      var shadowY = Math.max(
        shadowRy + 2,
        Math.min(cy - minY * scale + H * 0.015, H - shadowRy - 2),
      );
      ctx.ellipse(W / 2, shadowY, bw * scale * 0.44, shadowRy, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.fill();
    } catch (e) {
      /* ellipse недоступен в старых контекстах — тень не критична */ if (
        globalThis.__blitzNoteSwallowed
      )
        globalThis.__blitzNoteSwallowed(e);
    }
    proj.sort((a, b) => a.z - b.z);
    var drawn = 0;
    proj.forEach((fc) => {
      // ПCU-230: бросающий ctx (beginPath и др.) не пробрасывается
      // наружу и не засчитывается нарисованной гранью.
      try {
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
        ctx.lineWidth = Math.max(1, W / 640); // DH1024-EQ07: штрих масштабируется под backing/DPR
        ctx.stroke();
        drawn++;
      } catch (_e) {
        /* грань пропущена */ if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e);
      }
    });
    return drawn;
  }
  // II25-230: экспорты заморожены, как у соседних модулей.
  return Object.freeze({
    buildModel: buildModel,
    drawModel: drawModel,
    TYPES: Core.TYPES,
  });
});
