// confetti-core.js — 2.3.0, распил renderer/confetti.js (1102 строки)
// ради ratchet ≤600: defaults/опции/цвета/физика/отрисовка/animate и
// формы path/text вынесены дословно, без изменения поведения, в
// фабрику create(env). UMD как у родителя: грузится ПЕРЕД confetti.js
// и ставит window.ConfettiCore; родитель передаёт env (canUsePaths,
// bitmapMapper, raf, promise, noop, isWorker, workerSize) и берёт
// прежние имена алиасами. Фабрика самодостаточна: родитель встраивает
// её исходник (create.toString()) в код воркера перед main, иначе
// сериализованный main в воркере не нашёл бы ядро.
!((window, module) => {
  function confettiCoreFactory(env) {
    // Фаза 21 (338): не-объект env — деградированное ядро, не сырой TypeError.
    var safeEnv = env && typeof env === 'object' ? env : {};
    var { canUsePaths, bitmapMapper, raf, promise, noop, isWorker, workerSize } = safeEnv;
    // GZ03-230: reduced-motion по умолчанию уважается (opt-out — явный false).
    var defaults = Object.assign(
      { particleCount: 50, angle: 90, spread: 45, startVelocity: 45, decay: 0.9, gravity: 1 },
      { drift: 0, ticks: 200, x: 0.5, y: 0.5, shapes: ['square', 'circle'], zIndex: 100 },
      { colors: ['#26ccff', '#a25afd', '#ff5e7e', '#88ff5a', '#fcff42', '#ffa62d', '#ff36ff'] },
      { disableForReducedMotion: true, scalar: 1 },
    );
    var convert = (val, transform) => (transform ? transform(val) : val);
    var isOk = (val) => !(val === null || val === undefined);
    function prop(options, name, transform) {
      try {
        return convert(options && isOk(options[name]) ? options[name] : defaults[name], transform);
      } catch (_e) {
        return convert(defaults[name], transform);
      }
    }
    function randomInt(min, max) {
      // LF21: целые из [min, max); пустой интервал — NaN, не min.
      var lo = Math.ceil(min);
      var hi = Math.ceil(max);
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return NaN;
      return lo + Math.floor(Math.random() * (hi - lo));
    }
    var toDecimal = (str) => parseInt(str, 16);
    // Фаза 21 (338): не-массив цветов — пустой список, не сырой TypeError.
    var colorsToRgb = (colors) => (Array.isArray(colors) ? colors.map(hexToRgb) : []);
    function hexToRgb(str) {
      var val;
      try {
        // LF19: rgb()/rgba() — настоящий цвет, не hex-мусор из букв.
        var rgb = /^\s*rgba?\(\s*(\d{1,3})(%?)\s*,\s*(\d{1,3})(%?)\s*,\s*(\d{1,3})(%?)/i.exec(
          String(str),
        );
        if (rgb) {
          var ch = (n, pct) => Math.max(0, Math.min(255, Math.round(pct ? (n / 100) * 255 : n)));
          return { r: ch(+rgb[1], rgb[2]), g: ch(+rgb[3], rgb[4]), b: ch(+rgb[5], rgb[6]) };
        }
        val = String(str).replace(/[^0-9a-f]/gi, '');
      } catch (_e) {
        return { r: 38, g: 204, b: 255 }; // FW-230: бросающий toString цвета — дефолт
      }
      // ПАW4-230: неполный/битый hex ('#12') — дефолтный цвет, не rgba(NaN).
      if (val.length === 3) {
        val = val[0] + val[0] + val[1] + val[1] + val[2] + val[2];
      } else if (val.length > 6) {
        val = val.substring(0, 6);
      } else if (val.length !== 6) {
        return { r: 38, g: 204, b: 255 };
      }
      return {
        r: toDecimal(val.slice(0, 2)),
        g: toDecimal(val.slice(2, 4)),
        b: toDecimal(val.slice(4, 6)),
      };
    }
    // ПАW4-230: числовые опции клампятся в конечные диапазоны —
    // NaN/Infinity не попадают в координаты канваса.
    function finiteOpt(val, def, min, max) {
      // LF20: null/''/[]/boolean — отсутствие значения (дефолт), не 0/1.
      var n =
        typeof val === 'number' ? val : typeof val === 'string' && val.trim() ? Number(val) : NaN;
      if (!Number.isFinite(n)) return def;
      return Math.max(min, Math.min(max, n));
    }
    function dense64(arr) {
      var out = [];
      if (Array.isArray(arr))
        // GZ01-230: скан sparse-массива ограничен — длина 1e9 не вешает UI.
        for (var i = 0; i < arr.length && i < 512 && out.length < 64; i++) {
          try {
            if (i in arr && isOk(arr[i])) out.push(arr[i]);
          } catch (_e) {
            // FW-230: бросающий getter элемента — элемент пропущен
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
        }
      return out;
    }
    function getOrigin(options) {
      var origin = prop(options, 'origin', Object);
      // HD23-230: бросающий getter координаты — дефолт, залп живёт.
      var coord = (name, def) => {
        try {
          return finiteOpt(origin && origin[name], def, -0.5, 1.5);
        } catch (_e) {
          return def;
        }
      };
      return { x: coord('x', defaults.x), y: coord('y', defaults.y) };
    }
    function setCanvasWindowSize(canvas) {
      canvas.width = document.documentElement.clientWidth;
      canvas.height = document.documentElement.clientHeight;
    }
    function setCanvasRectSize(canvas) {
      var rect = canvas.getBoundingClientRect();
      canvas.width = rect.width;
      canvas.height = rect.height;
    }
    function getCanvas(zIndex) {
      var canvas = document.createElement('canvas');
      // GZ09-230: декоративный canvas не виден скринридеру.
      if (typeof canvas.setAttribute === 'function') canvas.setAttribute('aria-hidden', 'true');
      canvas.style.position = 'fixed';
      canvas.style.top = '0px';
      canvas.style.left = '0px';
      canvas.style.pointerEvents = 'none';
      canvas.style.zIndex = zIndex;
      return canvas;
    }
    function ellipse(
      context,
      x,
      y,
      radiusX,
      radiusY,
      rotation,
      startAngle,
      endAngle,
      antiClockwise,
    ) {
      context.save();
      context.translate(x, y);
      context.rotate(rotation);
      context.scale(radiusX, radiusY);
      context.arc(0, 0, 1, startAngle, endAngle, antiClockwise);
      context.restore();
    }
    function randomPhysics(opts) {
      var radAngle = opts.angle * (Math.PI / 180);
      var radSpread = opts.spread * (Math.PI / 180);
      return {
        x: opts.x,
        y: opts.y,
        wobble: Math.random() * 10,
        wobbleSpeed: Math.min(0.11, Math.random() * 0.1 + 0.05),
        velocity: opts.startVelocity * 0.5 + Math.random() * opts.startVelocity,
        angle2D: -radAngle + (0.5 * radSpread - Math.random() * radSpread),
        tiltAngle: (Math.random() * (0.75 - 0.25) + 0.25) * Math.PI,
        color: opts.color,
        shape: opts.shape,
        tick: 0,
        totalTicks: opts.ticks,
        decay: opts.decay,
        drift: opts.drift,
        random: Math.random() + 2,
        tiltSin: 0,
        tiltCos: 0,
        wobbleX: 0,
        wobbleY: 0,
        gravity: opts.gravity * 3,
        ovalScalar: 0.6,
        scalar: opts.scalar,
        flat: opts.flat,
      };
    }
    function updateFetti(context, fetti) {
      fetti.x += Math.cos(fetti.angle2D) * fetti.velocity + fetti.drift;
      fetti.y += Math.sin(fetti.angle2D) * fetti.velocity + fetti.gravity;
      fetti.velocity *= fetti.decay;
      if (fetti.flat) {
        fetti.wobble = 0;
        fetti.wobbleX = fetti.x + 10 * fetti.scalar;
        fetti.wobbleY = fetti.y + 10 * fetti.scalar;
        fetti.tiltSin = 0;
        fetti.tiltCos = 0;
        fetti.random = 1;
      } else {
        fetti.wobble += fetti.wobbleSpeed;
        fetti.wobbleX = fetti.x + 10 * fetti.scalar * Math.cos(fetti.wobble);
        fetti.wobbleY = fetti.y + 10 * fetti.scalar * Math.sin(fetti.wobble);
        fetti.tiltAngle += 0.1;
        fetti.tiltSin = Math.sin(fetti.tiltAngle);
        fetti.tiltCos = Math.cos(fetti.tiltAngle);
        fetti.random = Math.random() + 2;
      }
      var progress = fetti.tick++ / fetti.totalTicks;
      var x1 = fetti.x + fetti.random * fetti.tiltCos;
      var y1 = fetti.y + fetti.random * fetti.tiltSin;
      var x2 = fetti.wobbleX + fetti.random * fetti.tiltCos;
      var y2 = fetti.wobbleY + fetti.random * fetti.tiltSin;
      context.fillStyle =
        'rgba(' +
        fetti.color.r +
        ', ' +
        fetti.color.g +
        ', ' +
        fetti.color.b +
        ', ' +
        (1 - progress) +
        ')';
      context.beginPath();
      if (
        canUsePaths &&
        fetti.shape.type === 'path' &&
        typeof fetti.shape.path === 'string' &&
        Array.isArray(fetti.shape.matrix)
      ) {
        // GZ06-230: базовый Path2D кэшируется, трансформация частицы —
        // через контекст, а не 3 новых Path2D на частицу на кадр.
        context.save();
        context.translate(fetti.x, fetti.y);
        context.rotate((Math.PI / 10) * fetti.wobble);
        context.scale(Math.abs(x2 - x1) * 0.1, Math.abs(y2 - y1) * 0.1);
        context.fill(cachedPath2D(fetti.shape.path, fetti.shape.matrix));
        context.restore();
      } else if (fetti.shape.type === 'bitmap') {
        var rotation = (Math.PI / 10) * fetti.wobble;
        var scaleX = Math.abs(x2 - x1) * 0.1;
        var scaleY = Math.abs(y2 - y1) * 0.1;
        var width = fetti.shape.bitmap.width * fetti.scalar;
        var height = fetti.shape.bitmap.height * fetti.scalar;
        var matrix = new DOMMatrix([
          Math.cos(rotation) * scaleX,
          Math.sin(rotation) * scaleX,
          -Math.sin(rotation) * scaleY,
          Math.cos(rotation) * scaleY,
          fetti.x,
          fetti.y,
        ]);
        // apply the transform matrix from the confetti shape
        matrix.multiplySelf(new DOMMatrix(fetti.shape.matrix));
        var pattern = context.createPattern(
          bitmapMapper.transform(fetti.shape.bitmap),
          'no-repeat',
        );
        pattern.setTransform(matrix);
        context.globalAlpha = 1 - progress;
        context.fillStyle = pattern;
        context.fillRect(fetti.x - width / 2, fetti.y - height / 2, width, height);
        context.globalAlpha = 1;
      } else if (fetti.shape === 'circle') {
        context.ellipse
          ? context.ellipse(
              fetti.x,
              fetti.y,
              Math.abs(x2 - x1) * fetti.ovalScalar,
              Math.abs(y2 - y1) * fetti.ovalScalar,
              (Math.PI / 10) * fetti.wobble,
              0,
              2 * Math.PI,
            )
          : ellipse(
              context,
              fetti.x,
              fetti.y,
              Math.abs(x2 - x1) * fetti.ovalScalar,
              Math.abs(y2 - y1) * fetti.ovalScalar,
              (Math.PI / 10) * fetti.wobble,
              0,
              2 * Math.PI,
            );
      } else if (fetti.shape === 'star') {
        var rot = (Math.PI / 2) * 3;
        var innerRadius = 4 * fetti.scalar;
        var outerRadius = 8 * fetti.scalar;
        var x = fetti.x;
        var y = fetti.y;
        var spikes = 5;
        var step = Math.PI / spikes;
        while (spikes--) {
          x = fetti.x + Math.cos(rot) * outerRadius;
          y = fetti.y + Math.sin(rot) * outerRadius;
          context.lineTo(x, y);
          rot += step;
          x = fetti.x + Math.cos(rot) * innerRadius;
          y = fetti.y + Math.sin(rot) * innerRadius;
          context.lineTo(x, y);
          rot += step;
        }
      } else {
        context.moveTo(Math.floor(fetti.x), Math.floor(fetti.y));
        context.lineTo(Math.floor(fetti.wobbleX), Math.floor(y1));
        context.lineTo(Math.floor(x2), Math.floor(y2));
        context.lineTo(Math.floor(x1), Math.floor(fetti.wobbleY));
      }
      context.closePath();
      context.fill();
      return fetti.tick < fetti.totalTicks;
    }
    function animate(canvas, fettis, resizer, size, done) {
      var animatingFettis = fettis.slice(0, 4000); // MAXR2-W12 суммарный кап частиц
      var context = null;
      try {
        context = canvas.getContext('2d');
      } catch (_e) {
        context = null;
      }
      var animationFrame;
      var destroy;
      // GZ07-230: ctx=null — честный reject, не «успех» без рисования;
      // canvas при этом убирается через done().
      if (!context) {
        try {
          done();
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
        return {
          addFettis: () =>
            promise((resolve, reject) => reject(new Error('confetti: no 2d context'))),
          canvas: canvas,
          promise: promise((resolve, reject) => reject(new Error('confetti: no 2d context'))),
          reset: noop,
        };
      }
      var finished = false; // LF24: addFettis после done перезапускает анимацию
      var doneCalled = false;
      var resolveProm = null;
      var updateFn = null;
      var onDoneFn = null;
      var prom = promise((resolve) => {
        resolveProm = resolve;
        function onDone() {
          if (doneCalled) return;
          doneCalled = true;
          finished = true;
          animationFrame = destroy = null;
          try {
            context.clearRect(0, 0, size.width, size.height);
          } catch (_e) {
            /* канвас уже убран — завершение всё равно обязано случиться */ if (
              globalThis.__blitzNoteSwallowed
            )
              globalThis.__blitzNoteSwallowed(_e);
          }
          try {
            bitmapMapper.clear();
          } catch (_e) {
            // LF23: clear не вешает promise/done
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
          // GZ02-230: бросок done() (body.contains) не вешает promise.
          try {
            done();
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
          if (resolveProm) resolveProm();
        }
        function update() {
          // ПАW4-230: бросок в кадре не оставляет канвас в DOM и
          // неразрешённый promise — анимация честно завершается.
          try {
            if (
              isWorker &&
              !(size.width === workerSize.width && size.height === workerSize.height)
            ) {
              size.width = canvas.width = workerSize.width;
              size.height = canvas.height = workerSize.height;
            }
            if (!size.width || !size.height) {
              // HD24-230: нулевая ширина при живой высоте — тоже resize.
              resizer(canvas);
              size.width = canvas.width;
              size.height = canvas.height;
            }
            context.clearRect(0, 0, size.width, size.height);
            animatingFettis = animatingFettis.filter((fetti) => {
              try {
                return updateFetti(context, fetti);
              } catch (_e) {
                return false; // битая частица dropped, остальные живут
              }
            });
          } catch (_e) {
            onDone();
            return;
          }
          if (animatingFettis.length) {
            animationFrame = raf.frame(update);
          } else {
            onDone();
          }
        }
        updateFn = update;
        onDoneFn = onDone;
        animationFrame = raf.frame(update);
        destroy = onDone;
      });
      return {
        addFettis: (fettis) => {
          animatingFettis = animatingFettis.concat(fettis).slice(0, 4000); // MAXR2-W12
          if (finished && updateFn) {
            finished = false;
            doneCalled = false;
            prom = promise((resolve) => {
              resolveProm = resolve;
            });
            destroy = onDoneFn;
            animationFrame = raf.frame(updateFn);
          }
          return prom;
        },
        canvas: canvas,
        promise: prom,
        reset: () => {
          if (animationFrame) {
            raf.cancel(animationFrame);
          }
          if (destroy) {
            destroy();
          }
        },
      };
    }
    var path2dCache = new Map();
    function cachedPath2D(pathString, pathMatrix) {
      var key = pathString + '|' + pathMatrix.join(',');
      var hit = path2dCache.get(key);
      if (hit) return hit;
      var t1 = new Path2D();
      t1.addPath(new Path2D(pathString), new DOMMatrix(pathMatrix));
      if (path2dCache.size >= 32) path2dCache.clear();
      path2dCache.set(key, t1);
      return t1;
    }
    // HD20-230: матрица формы — 6 конечных чисел в разумном диапазоне.
    function saneMatrix(matrix) {
      var identity = [1, 0, 0, 1, 0, 0];
      if (!Array.isArray(matrix)) return identity;
      return identity.map((def, i) =>
        typeof matrix[i] === 'number' ? finiteOpt(matrix[i], def, -1e6, 1e6) : def,
      );
    }
    function shapeFromPath(pathData) {
      if (!canUsePaths) {
        throw new Error('path confetti are not supported in this browser');
      }
      var path, matrix;
      // ПCU-230: null/мусор — пустая форма с единичной матрицей,
      // не raw TypeError и не отрицательный масштаб.
      if (typeof pathData === 'string') {
        path = pathData;
      } else if (pathData && typeof pathData === 'object') {
        path = typeof pathData.path === 'string' ? pathData.path : '';
        matrix = Array.isArray(pathData.matrix) ? saneMatrix(pathData.matrix) : null;
      } else {
        return { type: 'path', path: '', matrix: [1, 0, 0, 1, 0, 0] };
      }
      if (!path.trim()) return { type: 'path', path: path, matrix: matrix || [1, 0, 0, 1, 0, 0] };
      // LF25: готовая матрица — скан не нужен, Path2D/document не трогаем.
      if (matrix) return { type: 'path', path: path, matrix: matrix };
      if (typeof Path2D !== 'function' || typeof document === 'undefined')
        return { type: 'path', path: path, matrix: [1, 0, 0, 1, 0, 0] };
      var path2d = new Path2D(path);
      var tempCanvas = document.createElement('canvas');
      var tempCtx = tempCanvas.getContext('2d');
      if (!tempCtx || typeof tempCtx.isPointInPath !== 'function')
        return { type: 'path', path: path, matrix: matrix || [1, 0, 0, 1, 0, 0] };
      if (!matrix) {
        // attempt to figure out the width of the path, up to 1000x1000
        var maxSize = 1000;
        var minX = maxSize;
        var minY = maxSize;
        var maxX = 0;
        var maxY = 0;
        var width, height;
        // do some line skipping... this is faster than checking
        // every pixel and will be mostly still correct
        // GZ05-230: шаг 10 — не больше 10 000 isPointInPath синхронно.
        for (var x = 0; x < maxSize; x += 10) {
          for (var y = 0; y < maxSize; y += 10) {
            if (tempCtx.isPointInPath(path2d, x, y, 'nonzero')) {
              minX = Math.min(minX, x);
              minY = Math.min(minY, y);
              maxX = Math.max(maxX, x);
              maxY = Math.max(maxY, y);
            }
          }
        }
        width = maxX - minX;
        height = maxY - minY;
        // ПCU-230: пустой/вырожденный path — единичная матрица,
        // не negative-scale из width<0.
        if (!(width > 0) || !(height > 0)) {
          return { type: 'path', path: path, matrix: [1, 0, 0, 1, 0, 0] };
        }
        var maxDesiredSize = 10;
        var scale = Math.min(maxDesiredSize / width, maxDesiredSize / height);
        matrix = [
          scale,
          0,
          0,
          scale,
          -Math.round(width / 2 + minX) * scale,
          -Math.round(height / 2 + minY) * scale,
        ];
      }
      return {
        type: 'path',
        path: path,
        matrix: matrix,
      };
    }
    function shapeFromText(textData) {
      var text,
        scalar = 1,
        color = '#000000',
        // see https://nolanlawson.com/2022/04/08/the-struggle-of-using-native-emoji-on-the-web/
        fontFamily =
          '"Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji", "EmojiOne Color", "Android Emoji", "Twemoji Mozilla", "system emoji", sans-serif';
      if (typeof textData === 'string') {
        text = textData;
      } else if (textData && typeof textData === 'object') {
        // GZ10-230: бросающий getter поля — fallback 'square', не throw.
        try {
          text = typeof textData.text === 'string' ? textData.text : '';
          scalar = 'scalar' in textData ? textData.scalar : scalar;
          fontFamily = 'fontFamily' in textData ? textData.fontFamily : fontFamily;
          color = 'color' in textData ? textData.color : color;
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          return 'square';
        }
      } else {
        text = ''; // ПEZ3-230: null/мусор — пустая форма, не throw
      }
      // ПEZ3-230: кап текста и scalar — bitmap не бывает шириной 1 000 004.
      text = [...String(text || '')].slice(0, 32).join('') || ' ';
      scalar = finiteOpt(scalar, 1, 0.1, 2);
      // FW-230: без OffscreenCanvas — честный fallback 'square',
      // не raw ReferenceError вызывающему.
      if (typeof OffscreenCanvas !== 'function') return 'square';
      try {
        // all other confetti are 10 pixels,
        // so this pixel size is the de-facto 100% scale confetti
        var fontSize = 10 * scalar;
        var font = '' + fontSize + 'px ' + fontFamily;
        var canvas = new OffscreenCanvas(fontSize, fontSize);
        var ctx = canvas.getContext('2d');
        ctx.font = font;
        var size = ctx.measureText(text);
        var width = Math.ceil(size.actualBoundingBoxRight + size.actualBoundingBoxLeft);
        var height = Math.ceil(size.actualBoundingBoxAscent + size.actualBoundingBoxDescent);
        var padding = 2;
        var x = size.actualBoundingBoxLeft + padding;
        var y = size.actualBoundingBoxAscent + padding;
        width += padding + padding;
        height += padding + padding;
        // HD21-230: широкий текст не режется молча до 512 — либо
        // честный bitmap до 4096, либо fallback 'square'.
        if (!Number.isFinite(width) || !Number.isFinite(height)) return 'square';
        if (width > 4096 || height > 1024) return 'square';
        width = Math.max(1, width);
        height = Math.max(1, height);
        canvas = new OffscreenCanvas(width, height);
        ctx = canvas.getContext('2d');
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.fillText(text, x, y);
        var scale = 1 / scalar;
        if (!Number.isFinite(width) || !Number.isFinite(height)) return 'square';
        return {
          type: 'bitmap',
          // TODO these probably need to be transfered for workers
          bitmap: canvas.transferToImageBitmap(),
          matrix: [scale, 0, 0, scale, (-width * scale) / 2, (-height * scale) / 2],
        };
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        return 'square';
      }
    }
    // LF22: наружу снимок defaults; prop() читает внутренний объект.
    var defaultsOut = Object.assign({}, defaults);
    defaultsOut.shapes = defaults.shapes.slice();
    defaultsOut.colors = defaults.colors.slice();
    return Object.assign(
      { defaults: defaultsOut, isOk, prop, randomInt, colorsToRgb, finiteOpt, dense64 },
      { getOrigin, setCanvasWindowSize, setCanvasRectSize, getCanvas, randomPhysics },
      { animate, shapeFromPath, shapeFromText },
    );
  }
  module.exports = { create: confettiCoreFactory };
  window.ConfettiCore = module.exports;
})(
  typeof window !== 'undefined' ? window : globalThis, // LF18: Node без window
  typeof module !== 'undefined' && module.exports ? module : {},
);
