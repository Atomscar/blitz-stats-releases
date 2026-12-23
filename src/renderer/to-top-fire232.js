'use strict';
// to-top-fire232.js — кнопка «Наверх» с живым огнём главного окна.
// Вынесено из inline (biome-формат, семантика та же) renderer/index.html 23 Dec 2026 (кластер Г):
// ratchet inlineBytes пробит (1640731 > 1638951), потолок только вниз.
// Грузится обычным script-тегом сразу после основного inline-скрипта:
// порядок и лексические глобалы (IS_WIDGET, scrollBehavior,
// noteSwallowedError) те же, что были у хвоста inline.
// Floating «Наверх» button (2.1.9): appears after scrolling down the main
// window; hidden in the widget (body.widget). One-time binding — render()
// rebuilds #app, but #btnTop lives outside it.
(() => {
  const b = document.getElementById('btnToTop');
  if (!b) return;
  const onScroll = () => {
    b.classList.toggle('show', window.scrollY > 600);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  b.onclick = () => {
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
    const app = document.getElementById('app');
    if (app) app.focus();
  }; // П25CX-QU06: фокус к началу, кнопка прячется не из-под фокуса
  // 2.2.7: живой огонь — canvas slice-warp (ФИНАЛ, без SVG-фильтра):
  // картинка рисуется горизонтальными полосками 5px; каждая полоска
  // сдвигается по X синусом от времени и высоты — амплитуда больше
  // сверху, где языки пламени, и меньше у кнопки. Плюс мерцание
  // яркости (CSS toTopFlicker на canvas) и взлетающие искры-частицы.
  // При наведении пламя усиливается: больше амплитуда сдвига и чаще
  // искры (мерцание ускоряется CSS :hover). Один requestAnimationFrame,
  // рисуем только пока кнопка видна; при prefers-reduced-motion —
  // статичная картинка без цикла.
  try {
    const cv = document.getElementById('toTopFire');
    const ctx = cv ? cv.getContext('2d') : null; // П23BU-GM09: без контекста цикл не запускаем
    if (cv && ctx) {
      const W = cv.width,
        H = cv.height;
      const img =
        new Image(); /* ПDH0244D16-TY02 огонь грузится лениво только когда кнопка реально показана, не в виджете и не при старте */
      let fireRetryAt230 = 0;
      const loadFire = () => {
        if (IS_WIDGET || img.src || Date.now() < fireRetryAt230) return;
        img.decoding = 'async';
        img.src = '../assets/scrolltop-fire.png';
        img.decode?.().catch((_e) => {
          noteSwallowedError(_e);
        });
      };
      img.onerror = () => {
        fireRetryAt230 = Date.now() + 30000;
        img.removeAttribute('src');
      }; // ПDH1939D16-ZHQ06 битая картинка огня не блокирует загрузку навсегда: guard снимается, повтор при следующем показе не чаще раза в 30 с
      const maybeLoadFire = () => {
        if (window.scrollY > 600) loadFire();
      };
      window.addEventListener('scroll', maybeLoadFire, { passive: true });
      b.addEventListener('mouseenter', loadFire);
      b.addEventListener('focus', loadFire);
      maybeLoadFire();
      const CX = W / 2,
        CY = H / 2,
        R = W / 4,
        SLICE = 5,
        TOP = CY - R,
        IMG_H = 2 * R;
      let sparks = [],
        hover = false,
        lastSpawn = 0,
        lastSparkT = 0;
      b.addEventListener('mouseenter', () => {
        hover = true;
      });
      b.addEventListener('mouseleave', () => {
        hover = false;
      });
      const drawWarp = (t) => {
        if (!img.naturalWidth) return;
        // языки пламени — в верхней половине картинки: амплитуда сдвига
        // убывает от верха (TOP) к низу картинки (TOP+IMG_H).
        const amp0 = hover ? 7 : 4;
        ctx.save();
        ctx.beginPath();
        ctx.arc(CX, CY, R, 0, 6.2832);
        ctx.clip();
        for (let y = TOP; y < TOP + IMG_H; y += SLICE) {
          const f = (TOP + IMG_H - y) / IMG_H; // 1 сверху -> 0 снизу
          const dx =
            (amp0 * f + 0.6) * Math.sin(t * 0.0022 + y * 0.045) +
            amp0 * 0.45 * f * Math.sin(t * 0.0037 + y * 0.09 + 1.3);
          const sy = ((y - TOP) / IMG_H) * img.naturalHeight,
            sh = (SLICE / IMG_H) * img.naturalHeight;
          ctx.drawImage(img, 0, sy, img.naturalWidth, sh, CX - R + dx, y, 2 * R, SLICE);
        }
        ctx.restore();
      };
      const spawnSpark = () => {
        const n = hover ? 3 : 1;
        for (let i = 0; i < n; i++)
          sparks.push({
            x: CX + (Math.random() - 0.5) * R * 1.1,
            y: CY + R * 0.7 - Math.random() * 8,
            vy: -(0.5 + Math.random() * 0.9),
            vx: (Math.random() - 0.5) * 0.4,
            r: 1 + Math.random() * 2,
            life: 1,
            decay: 0.01 + Math.random() * 0.014,
            g: 120 + Math.round(Math.random() * 60),
          });
      };
      const drawSparks = (t) => {
        const dtK = Math.max(0, Math.min(3, lastSparkT ? (t - lastSparkT) / 16.667 : 1));
        lastSparkT = t;
        sparks = sparks.filter((pt) => pt.life > 0 && pt.y > -4);
        for (const pt of sparks) {
          pt.x += pt.vx * dtK;
          pt.y += pt.vy * dtK;
          pt.vy -= 0.005 * dtK;
          pt.life -= pt.decay * dtK;
          const a = Math.max(0, pt.life);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.r, 0, 6.2832);
          ctx.fillStyle = 'rgba(255,' + pt.g + ',40,' + a.toFixed(2) + ')';
          ctx.fill();
        }
      };
      // П25CY-QY04: битая картинка не бросает InvalidStateError (комментарий не глотает хвост — П25CX parse-гейт).
      const drawStatic = () => {
        if (!img.naturalWidth) return;
        ctx.clearRect(0, 0, W, H);
        ctx.save();
        ctx.beginPath();
        ctx.arc(CX, CY, R, 0, 6.2832);
        ctx.clip();
        ctx.drawImage(img, CX - R, TOP, 2 * R, IMG_H);
        ctx.restore();
      };
      const fireMq = window.matchMedia('(prefers-reduced-motion: reduce)');
      // ПBKL1-230: цикл огня живёт только пока кнопка видна, окно не
      // скрыто и это не виджет поверх игры. Локальный requestAnimationFrame
      // — гейт: tick перепланирует себя через него, и при закрытом гейте
      // кадр не ставится вовсе (60fps wake навсегда больше нет).
      let fireRaf = 0,
        fireRunning = false;
      const fireOn = () =>
        !fireMq.matches &&
        !IS_WIDGET &&
        !document.hidden &&
        (!document.hasFocus || document.hasFocus()) &&
        b.classList.contains('show'); // П23BJ-FI02: без фокуса (игра поверх) огонь не рисуется
      const requestAnimationFrame = (cb) => {
        if (!fireOn()) {
          fireRunning = false;
          fireRaf = 0;
          return 0;
        }
        fireRaf = window.requestAnimationFrame(cb);
        return fireRaf;
      };
      const tick = (t) => {
        requestAnimationFrame(tick);
        if (fireMq.matches) {
          if (img.complete && img.naturalWidth) drawStatic();
          return;
        }
        if (!b.classList.contains('show')) {
          if (sparks.length || tick.drew) {
            sparks = [];
            ctx.clearRect(0, 0, W, H);
            tick.drew = false;
          }
          return;
        }
        ctx.clearRect(0, 0, W, H);
        if (img.complete && img.naturalWidth) {
          drawWarp(t);
          tick.drew = true;
        }
        if (t - lastSpawn > 90) {
          lastSpawn = t;
          spawnSpark();
        }
        drawSparks(t);
      };
      const fireSync = () => {
        if (fireOn()) {
          if (!fireRunning) {
            fireRunning = true;
            fireRaf = window.requestAnimationFrame(tick);
          }
        } else {
          if (fireRaf) cancelAnimationFrame(fireRaf);
          fireRaf = 0;
          fireRunning = false;
          sparks = [];
          lastSparkT = 0;
          ctx.clearRect(0, 0, W, H);
          if (fireMq.matches) {
            if (img.complete && img.naturalWidth) drawStatic();
            else {
              if (b.classList.contains('show')) loadFire();
              img.onload = () => {
                if (fireMq.matches && img.naturalWidth) drawStatic();
              };
            }
          }
        }
      };
      window.addEventListener('scroll', fireSync, { passive: true });
      document.addEventListener('visibilitychange', fireSync);
      window.addEventListener('blur', fireSync);
      window.addEventListener('focus', fireSync);
      if (fireMq.addEventListener) fireMq.addEventListener('change', fireSync);
      if (fireMq.matches) {
        if (img.complete && img.naturalWidth) drawStatic();
        else
          img.onload = () => {
            if (img.naturalWidth) drawStatic();
          };
      } // П25CY-QY04
      fireSync();
    }
  } catch (e) {
    noteSwallowedError(e); /* огонь — украшение, никогда не роняет кнопку */
  }
})();
