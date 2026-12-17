// canvas-confetti v1.9.3 built on 2024-04-30T22:19:17.794Z
!((window, module) => {
  // source content
  /* globals Map, ConfettiCore */
  (function main(global, module, isWorker, workerSize) {
    var canUseWorker = !!(
      global.Worker &&
      global.Blob &&
      global.Promise &&
      global.OffscreenCanvas &&
      global.OffscreenCanvasRenderingContext2D &&
      global.HTMLCanvasElement &&
      global.HTMLCanvasElement.prototype.transferControlToOffscreen &&
      global.URL &&
      global.URL.createObjectURL
    );
    var canUsePaths = typeof Path2D === 'function' && typeof DOMMatrix === 'function';
    var canDrawBitmap = (() => {
      // ПCU-230: getContext('2d') === null / бросок конструктора при
      // загрузке не убивают весь модуль — bitmap-путь честно выключен.
      try {
        if (!global.OffscreenCanvas) {
          return false;
        }
        var canvas = new OffscreenCanvas(1, 1);
        var ctx = canvas.getContext('2d');
        if (!ctx || typeof canvas.transferToImageBitmap !== 'function') return false;
        ctx.fillRect(0, 0, 1, 1);
        var bitmap = canvas.transferToImageBitmap();
        ctx.createPattern(bitmap, 'no-repeat');
        return true;
      } catch (_e) {
        return false;
      }
    })();
    function noop() {}
    // create a promise if it exists, otherwise, just
    // call the function directly
    function promise(func) {
      var ModulePromise = module.exports.Promise;
      var Prom = ModulePromise !== void 0 ? ModulePromise : global.Promise;
      if (typeof Prom === 'function') {
        return new Prom(func);
      }
      func(noop, noop);
      return null;
    }
    var bitmapMapper = ((skipTransform, map) => {
      // see https://github.com/catdad/canvas-confetti/issues/209 creating canvases is actually pretty expensive, so we should create a 1:1 map for bitmap:canvas, so that we can animate
      // the confetti in a performant manner, but also not store them forever so that we don't have a memory leak
      return {
        transform: (bitmap) => {
          if (skipTransform) {
            return bitmap;
          }
          if (map.has(bitmap)) {
            return map.get(bitmap);
          }
          var canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          var ctx = canvas.getContext('2d');
          ctx.drawImage(bitmap, 0, 0);
          map.set(bitmap, canvas);
          return canvas;
        },
        clear: () => {
          map.clear();
        },
      };
    })(canDrawBitmap, new Map());
    var raf = (() => {
      var TIME = Math.floor(1000 / 60);
      var frame, cancel;
      var frames = {};
      var lastFrameTime = 0;
      if (
        typeof requestAnimationFrame === 'function' &&
        typeof cancelAnimationFrame === 'function'
      ) {
        frame = (cb) => {
          var id = Math.random();
          frames[id] = requestAnimationFrame(function onFrame(time) {
            if (lastFrameTime === time || lastFrameTime + TIME - 1 < time) {
              lastFrameTime = time;
              delete frames[id];
              cb();
            } else {
              frames[id] = requestAnimationFrame(onFrame);
            }
          });
          return id;
        };
        cancel = (id) => {
          if (frames[id]) {
            cancelAnimationFrame(frames[id]);
            delete frames[id]; // ПDH1439IQ09: отменённый кадр не висит в карте
          }
        };
      } else {
        frame = (cb) => setTimeout(cb, TIME);
        cancel = (timer) => clearTimeout(timer);
      }
      return { frame: frame, cancel: cancel };
    })();
    var getWorker = (() => {
      var worker,
        workerUrl = null,
        workerDisposed = false, // ПDH1439IQ09: Blob URL освобождается в dispose
        workerGeneration = 0; // ПDH0949-YD11: поколение — pageshow сбрасывает флаг, но не воскрешает worker пушки
      var prom,
        resolves = {};
      function decorate(worker) {
        // DH1204D16-ZCK04: крах воркера разрешает ожидающие залпы
        // (done убирает canvas и resize-слушатель), prom не отравлен,
        // следующий залп создаёт свежий воркер (метка __zckDead).
        var onWorkerErrorZCK = () => {
          worker.__zckDead = true;
          var pendingZCK = Object.values(resolves);
          resolves = {};
          pendingZCK.forEach((fn) => {
            try {
              fn();
            } catch (_e) {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
            }
          });
          try {
            worker.terminate();
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
        };
        worker.addEventListener('error', onWorkerErrorZCK); // DH1204D16-ZCK04
        worker.addEventListener('messageerror', onWorkerErrorZCK); // DH1204D16-ZCK04 sweep: несериализуемый ответ — тот же класс
        function execute(options, callback) {
          worker.postMessage({ options: options || {}, callback: callback });
        }
        worker.init = function initWorker(canvas) {
          var offscreen = canvas.transferControlToOffscreen();
          worker.postMessage({ canvas: offscreen }, [offscreen]);
        };
        worker.fire = function fireWorker(options, size, done) {
          if (prom) {
            try {
              execute(options, null);
            } catch (_e) {
              // FW-230: бросок повторного залпа не отравляет идущую анимацию
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
            }
            return prom;
          }
          var id = Math.random().toString(36).slice(2);
          var failedSync = false;
          prom = promise((resolve) => {
            var settled = false;
            function workerDone(msg) {
              if (settled || msg.data.callback !== id) {
                return;
              }
              settled = true;
              delete resolves[id];
              worker.removeEventListener('message', workerDone);
              prom = null;
              bitmapMapper.clear();
              done();
              resolve();
            }
            resolves[id] = workerDone.bind(null, { data: { callback: id } });
            try {
              worker.addEventListener('message', workerDone);
              execute(options, id);
            } catch (_e) {
              // FW-230: postMessage бросил (не клонируемые опции) — canvas убирается через done(), promise разрешается, prom не остаётся отравленным для следующего залпа.
              failedSync = true;
              delete resolves[id];
              try {
                worker.removeEventListener('message', workerDone);
              } catch (_e2) {
                if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
              }
              bitmapMapper.clear();
              try {
                done();
              } catch (_e3) {
                if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e3);
              }
              resolve();
            }
          });
          var result = prom;
          if (failedSync) {
            prom = null;
          }
          return result;
        };
        worker.reset = function resetWorker() {
          try {
            worker.postMessage({ reset: true });
          } catch (_e) {
            // FW-230: мёртвый worker не мешает разрешить ожидающие promise
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
          for (var id in resolves) {
            resolves[id]();
            delete resolves[id];
          }
        };
      }
      // ПDH1439IQ09: явное освобождение worker/Blob URL (+pagehide); по таймеру не терминируем
      // (canvas передан transferControlToOffscreen один раз) — после dispose залп локальный.
      function disposeWorker() {
        workerDisposed = true;
        workerGeneration++; // ПDH0949-YD11
        // ПDH0949-YD11: ожидающие залпы разрешаются, а не висят с canvas в DOM.
        var pendingResolves = Object.values(resolves);
        resolves = {};
        pendingResolves.forEach((fn) => {
          try {
            fn();
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
        });
        prom = null;
        if (worker) {
          try {
            worker.terminate();
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
          worker = null;
        }
        if (workerUrl) {
          try {
            URL.revokeObjectURL(workerUrl);
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
          workerUrl = null;
        }
      }
      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('pagehide', disposeWorker);
        // ПDH0949-YD11: bfcache-восстановление — dispose не навсегда,
        // следующий залп создаёт свежий worker (пушка сбрасывает мёртвый).
        window.addEventListener('pageshow', () => {
          workerDisposed = false;
        });
      }
      var getWorkerFn = () => {
        if (workerDisposed) return null;
        if (worker?.__zckDead) {
          worker = null;
          if (workerUrl) {
            try {
              URL.revokeObjectURL(workerUrl);
            } catch (_e) {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
            }
            workerUrl = null;
          }
        } // DH1204D16-ZCK04 мёртвый воркер не возвращается пушке
        if (worker) return worker;
        if (!isWorker && canUseWorker) {
          var code = [
            // Распил 2.3.0: ядро встраивается исходником фабрики —
            // сериализованный main в воркере иначе без ConfettiCore.
            'var ConfettiCore = { create: ' + ConfettiCore.create.toString() + ' };',
            'var CONFETTI, SIZE = {}, module = {};',
            '(' + main.toString() + ')(this, module, true, SIZE);',
            'onmessage = function(msg) {',
            '  if (msg.data.options) {',
            '    (CONFETTI ? CONFETTI(msg.data.options) : Promise.resolve()).then(function () {',
            '      if (msg.data.callback) {',
            '        postMessage({ callback: msg.data.callback });',
            '      }',
            '    }).catch(function () {',
            '      if (msg.data.callback) {',
            '        postMessage({ callback: msg.data.callback });',
            '      }',
            '    });',
            '  } else if (msg.data.reset) {',
            '    CONFETTI && CONFETTI.reset();',
            '  } else if (msg.data.resize) {',
            '    SIZE.width = msg.data.resize.width;',
            '    SIZE.height = msg.data.resize.height;',
            '  } else if (msg.data.canvas) {',
            '    SIZE.width = msg.data.canvas.width;',
            '    SIZE.height = msg.data.canvas.height;',
            '    CONFETTI = module.exports.create(msg.data.canvas);',
            '  }',
            '}',
          ].join('\n');
          try {
            worker = new Worker((workerUrl = URL.createObjectURL(new Blob([code]))));
          } catch (e) {
            if (workerUrl) URL.revokeObjectURL(workerUrl); // ПDH1939D16-ZHQ03 бросок конструктора Worker не течёт blob URL: следующая попытка не перезаписывает живой адрес
            workerUrl = null;
            worker = null;
            // eslint-disable-next-line no-console
            typeof console !== 'undefined' && typeof console.warn === 'function'
              ? console.warn('🎊 Could not load worker', e)
              : null;
            return null;
          }
          decorate(worker);
        }
        return worker;
      };
      getWorkerFn.dispose = disposeWorker;
      getWorkerFn.isDisposed = () => workerDisposed; // ПDH0949-YD11
      getWorkerFn.generation = () => workerGeneration; // ПDH0949-YD11
      return getWorkerFn;
    })();
    // Распил 2.3.0: defaults/опции/физика/animate/формы — ядро confetti-core.js (грузится
    // перед этим файлом); здесь прежние имена алиасами. ПCU-230: нет ядра — заглушка.
    if (typeof ConfettiCore === 'undefined' || typeof ConfettiCore?.create !== 'function') {
      var stubFire = () => promise((resolve) => resolve());
      stubFire.reset = noop;
      stubFire.dispose = noop; // ПDH1439IQ09: паритет API заглушки
      module.exports = stubFire;
      module.exports.reset = noop;
      module.exports.dispose = noop;
      module.exports.create = () => stubFire;
      var emptyShape = { type: 'path', path: '', matrix: [1, 0, 0, 1, 0, 0] };
      module.exports.shapeFromPath = () => emptyShape;
      module.exports.shapeFromText = () => 'square';
      return;
    }
    var core = ConfettiCore.create({
      canUsePaths: canUsePaths,
      bitmapMapper: bitmapMapper,
      raf: raf,
      promise: promise,
      noop: noop,
      isWorker: isWorker,
      workerSize: workerSize,
    });
    var defaults = core.defaults;
    var isOk = core.isOk;
    var prop = core.prop;
    var randomInt = core.randomInt;
    var colorsToRgb = core.colorsToRgb;
    var finiteOpt = core.finiteOpt;
    var dense64 = core.dense64;
    var getOrigin = core.getOrigin;
    var setCanvasWindowSize = core.setCanvasWindowSize;
    var setCanvasRectSize = core.setCanvasRectSize;
    var getCanvas = core.getCanvas;
    var randomPhysics = core.randomPhysics;
    var animate = core.animate;
    var shapeFromPath = core.shapeFromPath;
    var shapeFromText = core.shapeFromText;
    function confettiCannon(canvas, globalOpts) {
      var isLibCanvas = !canvas;
      var allowResize = !!prop(globalOpts || {}, 'resize');
      var hasResizeEventRegistered = false;
      var globalDisableForReducedMotion = true;
      try {
        if (globalOpts && isOk(globalOpts.disableForReducedMotion))
          globalDisableForReducedMotion = !!globalOpts.disableForReducedMotion;
      } catch (_e) {
        globalDisableForReducedMotion = true;
      }
      var shouldUseWorker = canUseWorker && !!prop(globalOpts || {}, 'useWorker');
      // FW-230: worker создаётся лениво на первом залпе, а не при
      // create()/reset() никогда не стрелявшей пушки.
      var worker = null;
      var workerGen = -1; // ПDH0949-YD11 поколение worker пушки
      var resizer = isLibCanvas ? setCanvasWindowSize : setCanvasRectSize;
      var initialized = canvas ? !!canvas.__confetti_initialized : false;
      var animationObj;
      function fireLocal(options, size, done) {
        // ПАW4-230: капы и санитизация — пустые colors/shapes дают дефолты, particleCount <= 2000, ticks конечен (Infinity/NaN — дефолт), остальные числа клампятся в конечные
        // диапазоны.
        var particleCount = Math.floor(
          finiteOpt(prop(options, 'particleCount', Number), defaults.particleCount, 0, 2000),
        );
        var angle = finiteOpt(prop(options, 'angle', Number), defaults.angle, -360, 720);
        var spread = finiteOpt(prop(options, 'spread', Number), defaults.spread, 0, 360);
        var startVelocity = finiteOpt(
          prop(options, 'startVelocity', Number),
          defaults.startVelocity,
          0,
          200,
        );
        var decay = finiteOpt(prop(options, 'decay', Number), defaults.decay, 0, 1);
        var gravity = finiteOpt(prop(options, 'gravity', Number), defaults.gravity, -10, 10);
        var drift = finiteOpt(prop(options, 'drift', Number), defaults.drift, -10, 10);
        // FW-230: через prop — бросающий getter colors даёт дефолты,
        // а не убивает уже идущую анимацию через catch в fire().
        var rawColors = prop(options, 'colors');
        // ПBU-230/ПEZ3-230: кап + плотность — sparse colors (одни дыры)
        // дают дефолты, а не частицы без цвета.
        var denseColors = dense64(rawColors);
        var colors = colorsToRgb(denseColors.length ? denseColors : defaults.colors);
        var ticks = Math.floor(finiteOpt(prop(options, 'ticks', Number), defaults.ticks, 1, 1000));
        var rawShapes = prop(options, 'shapes');
        var denseShapes = dense64(rawShapes);
        var shapes = (denseShapes.length ? denseShapes : defaults.shapes).map((sh) => {
          try {
            if (sh === 'square' || sh === 'circle' || sh === 'star') return sh;
            if (!sh || typeof sh !== 'object') return 'square';
            if (sh.type === 'path')
              // DH1734-LW11: матрица path — строго 6 конечных чисел, как
              // bitmap (HD22-230); битая матрица — квадрат, не пустой залп.
              return typeof sh.path === 'string' &&
                Array.isArray(sh.matrix) &&
                sh.matrix.length === 6 &&
                sh.matrix.every((v) => Number.isFinite(v))
                ? sh
                : 'square';
            // HD22-230: bitmap без bitmap/матрицы — квадрат, не пустой кадр.
            if (sh.type === 'bitmap')
              return sh.bitmap &&
                sh.bitmap.width > 0 &&
                sh.bitmap.height > 0 &&
                Number.isFinite(sh.bitmap.width) &&
                Number.isFinite(sh.bitmap.height) &&
                Array.isArray(sh.matrix) &&
                sh.matrix.length === 6 &&
                sh.matrix.every((v) => Number.isFinite(v))
                ? sh
                : 'square';
            return 'square';
          } catch (_e) {
            return 'square'; // FW-230: бросающий getter type — квадрат
          }
        });
        var scalar = finiteOpt(prop(options, 'scalar', Number), defaults.scalar, 0.1, 10);
        var flat = !!prop(options, 'flat');
        var origin = getOrigin(options);
        var temp = particleCount;
        var fettis = [];
        var startX = canvas.width * origin.x;
        var startY = canvas.height * origin.y;
        while (temp--) {
          fettis.push(
            randomPhysics({
              x: startX,
              y: startY,
              angle: angle,
              spread: spread,
              startVelocity: startVelocity,
              color: colors[temp % colors.length],
              shape: shapes[randomInt(0, shapes.length)],
              ticks: ticks,
              decay: decay,
              gravity: gravity,
              drift: drift,
              scalar: scalar,
              flat: flat,
            }),
          );
        }
        // if we have a previous canvas already animating,
        // add to it
        if (animationObj) {
          return animationObj.addFettis(fettis);
        }
        animationObj = animate(canvas, fettis, resizer, size, done);
        return animationObj.promise;
      }
      function fire(options) {
        // ПEZ3-230: валидация ДО canvas в DOM — Symbol/бросающий getter
        // числовой опции не оставляет canvas и не бросает из fire().
        try {
          var numericOpts = [
            'particleCount',
            'angle',
            'spread',
            'startVelocity',
            'decay',
            'gravity',
            'drift',
            'ticks',
            'scalar',
            'zIndex',
          ];
          for (var ni = 0; ni < numericOpts.length; ni++) {
            if (options && typeof options[numericOpts[ni]] === 'symbol') {
              return promise((resolve) => resolve());
            }
          }
          // FW-230: бросающие getter'ы colors/shapes/origin — залп
          // отклоняется до canvas, идущая анимация не трогается.
          if (options) {
            void options.colors;
            void options.shapes;
            // HD23-230: origin не отклоняем — getOrigin даёт дефолты.
          }
        } catch (_e) {
          return promise((resolve) => resolve());
        }
        // GZ03-230: явный false у вызывающего — opt-out; отсутствие —
        // глобальная настройка (по умолчанию true).
        var disableForReducedMotion = globalDisableForReducedMotion;
        try {
          if (options && isOk(options.disableForReducedMotion))
            disableForReducedMotion = !!options.disableForReducedMotion;
        } catch (_e) {
          disableForReducedMotion = true;
        }
        var zIndex = finiteOpt(prop(options, 'zIndex', Number), defaults.zIndex, -1000, 100000);
        // ПРЕНД-C9: reduced-motion проверяется на каждый fire, а не кэшируется при создании пушки — смена ОС-настройки подхватывается. ПBU-230: бросающий matchMedia — не краш залпа.
        var reducedMotion = false;
        try {
          // GZ04-230: matchMedia недоступен/бросает — fail-closed.
          reducedMotion =
            disableForReducedMotion &&
            (typeof matchMedia !== 'function' || !!matchMedia('(prefers-reduced-motion)').matches);
        } catch (_e) {
          reducedMotion = disableForReducedMotion;
        }
        if (reducedMotion) {
          return promise((resolve) => {
            resolve();
          });
        }
        // GZ08-230: ноль частиц — без canvas, rAF и resize-слушателя.
        var requestedCount = Math.floor(
          finiteOpt(prop(options, 'particleCount', Number), defaults.particleCount, 0, 2000),
        );
        if (requestedCount <= 0) {
          return promise((resolve) => {
            resolve();
          });
        }
        var hadAnimation = !!animationObj;
        var createdCanvas = false;
        var size = { width: 0, height: 0 };
        try {
          // ПDH0949-YD11: пушка не держит терминированный pagehide worker —
          // сброс ссылки и переданного ему canvas, залп идёт свежим путём.
          if (
            worker &&
            ((getWorker.isDisposed && getWorker.isDisposed()) ||
              (getWorker.generation && getWorker.generation() !== workerGen))
          ) {
            worker = null;
            workerGen = -1;
            initialized = false;
            animationObj = undefined;
            if (isLibCanvas) canvas = null;
          }
          if (shouldUseWorker && !worker) {
            worker = getWorker();
            if (worker && getWorker.generation) workerGen = getWorker.generation();
            if (!worker) shouldUseWorker = false;
          }
          if (isLibCanvas && animationObj) {
            // use existing canvas from in-progress animation
            canvas = animationObj.canvas;
          } else if (isLibCanvas && !canvas) {
            // create and initialize a new canvas
            canvas = getCanvas(zIndex);
            document.body.appendChild(canvas);
            createdCanvas = true;
          }
          if ((allowResize && !initialized) || !canvas.width || !canvas.height) {
            // HD24-230: нулевой размер чиним даже при resize:false.
            resizer(canvas);
          }
          // HD25-230: повторный залп применяет свой zIndex к живому canvas.
          if (isLibCanvas && canvas.style) canvas.style.zIndex = zIndex;
          size = {
            width: canvas.width,
            height: canvas.height,
          };
          if (worker && !initialized) {
            worker.init(canvas);
          }
          initialized = true;
          if (worker) {
            canvas.__confetti_initialized = true;
          }
        } catch (_e) {
          // FW-230: сбой создания/init canvas не оставляет canvas в DOM
          // и не трогает уже идущую анимацию.
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          if (createdCanvas && canvas && !hadAnimation) {
            try {
              if (document.body.contains(canvas)) document.body.removeChild(canvas);
            } catch (_e2) {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
            }
            canvas = null;
            initialized = false;
          }
          return promise((resolve) => resolve());
        }
        function onResize() {
          if (worker) {
            // TODO this really shouldn't be immediate, because it is expensive
            var obj = {
              getBoundingClientRect: () => {
                if (!isLibCanvas) {
                  return canvas.getBoundingClientRect();
                }
              },
            };
            resizer(obj);
            worker.postMessage({
              resize: {
                width: obj.width,
                height: obj.height,
              },
            });
            return;
          }
          // don't actually query the size here, since this
          // can execute frequently and rapidly
          size.width = size.height = null;
        }
        function done() {
          animationObj = null;
          if (allowResize) {
            hasResizeEventRegistered = false;
            global.removeEventListener('resize', onResize);
          }
          if (isLibCanvas && canvas) {
            try {
              if (document.body.contains(canvas)) document.body.removeChild(canvas);
            } catch (_e) {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
            }
            canvas = null;
            initialized = false;
          }
        }
        if (allowResize && !hasResizeEventRegistered) {
          hasResizeEventRegistered = true;
          global.addEventListener('resize', onResize, false);
        }
        try {
          if (worker) {
            return worker.fire(options, size, done);
          }
          return fireLocal(options, size, done);
        } catch (_e) {
          // ПEZ3-230: сбой залпа убирает canvas из DOM, promise есть.
          // FW-230: но не canvas уже идущей анимации прошлого залпа.
          if (!hadAnimation) done();
          return promise((resolve) => resolve());
        }
      }
      fire.dispose = () => {
        // ПDH1439IQ09: worker/Blob URL освобождены, следующий залп локальный
        if (worker) {
          try {
            worker.reset();
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
          worker = null;
        }
        if (getWorker.dispose) getWorker.dispose();
        shouldUseWorker = false;
        if (animationObj) animationObj.reset();
        // DH1734-LW01 (остаток IQ09): зануляется только lib-canvas;
        // пользовательский canvas сохраняется, пушка стреляет снова.
        if (isLibCanvas) {
          if (canvas) {
            try {
              if (document.body.contains(canvas)) document.body.removeChild(canvas);
            } catch (_e) {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
            }
          }
          canvas = null;
        }
        initialized = false;
      };
      fire.reset = () => {
        if (worker) {
          try {
            worker.reset();
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
        }
        if (animationObj) {
          animationObj.reset();
        }
      };
      return fire;
    }
    // Make default export lazy to defer worker creation until called.
    var defaultFire;
    function getDefaultFire() {
      if (!defaultFire) {
        defaultFire = confettiCannon(null, { useWorker: true, resize: true });
      }
      return defaultFire;
    }
    module.exports = function () {
      return getDefaultFire().apply(this, arguments);
    };
    // FW-230: reset до первого залпа ничего не создаёт.
    module.exports.reset = () => {
      if (defaultFire) defaultFire.reset();
    };
    module.exports.dispose = () => {
      if (defaultFire && defaultFire.dispose) defaultFire.dispose();
    }; // ПDH1439IQ09: до первого залпа ничего не создаёт
    module.exports.create = confettiCannon;
    module.exports.shapeFromPath = shapeFromPath;
    module.exports.shapeFromText = shapeFromText;
  })(
    (function () {
      if (typeof window !== 'undefined') return window;
      if (typeof self !== 'undefined') return self;
      return this || {};
    })(),
    module,
    false,
  );
  // end source content
  window.confetti = module.exports;
})(window, {});
