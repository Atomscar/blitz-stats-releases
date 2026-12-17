// hotkeys-register.js — регистрация глобальных клавиш, вынесено из
// hotkeys.js (ratchet ≤600): фабрика с инъекцией зависимостей,
// API hotkeys.js не меняется.
// LB07: бросающий диагностический hook не роняет обработчики.
function noteSwallowed(e) {
  try {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  } catch (_hookErr) {
    return undefined;
  }
  return undefined;
}
function createHotkeyRegister(deps) {
  // LB06: отсутствующие/битые deps и не-строковые DEFAULT_* —
  // деградированное API с встроенными дефолтами, не TypeError.
  let d = {};
  try {
    d = deps && typeof deps === 'object' ? deps : {};
  } catch (e) {
    noteSwallowed(e);
  }
  const depFn = (name, fallback) => {
    try {
      return typeof d[name] === 'function' ? d[name] : fallback;
    } catch (e) {
      noteSwallowed(e);
      return fallback;
    }
  };
  const depStr = (name, fallback) => {
    try {
      return typeof d[name] === 'string' && d[name] ? d[name] : fallback;
    } catch (e) {
      noteSwallowed(e);
      return fallback;
    }
  };
  const normalizeAccelerator = depFn('normalizeAccelerator', (a) =>
    typeof a === 'string' ? a.trim() : '',
  );
  const validateAccelerator = depFn('validateAccelerator', () => ({
    ok: false,
    reason: 'invalid',
    message: 'Комбинация не поддерживается — выберите клавишу с Ctrl',
  }));
  const formatAccelerator = depFn('formatAccelerator', (a) => (typeof a === 'string' ? a : ''));
  // ПDH0759-WD03: физический ключ один с загрузкой/импортом (AltGr = Ctrl+Alt).
  const physicalAcceleratorKey = depFn('physicalAcceleratorKey', (a) =>
    normalizeAccelerator(String(a || '').replace(/(^|\+)AltGr(?=\+)/, '$1CommandOrControl+Alt')),
  );
  // ПDH0759-WD01: модуль помнит СВОИ живые регистрации по id на каждый
  // globalShortcut. Если вызывающий потерял owned/previous (повторное
  // снятие захвата обнуляло registered* в main), повторный apply не
  // объявляет свои клавиши чужим конфликтом, а смена комбинации не
  // оставляет старую регистрацию сиротой.
  const ownByShortcut = new WeakMap();
  // Антиповтор удержания живёт на globalShortcut, а не в замыкании
  // одного apply: повторное сохранение настроек той же комбинации
  // окно 200 мс не сбрасывает.
  const repeatByShortcut = new WeakMap();
  const repeatMapFor = (gs) => {
    if (!gs || (typeof gs !== 'object' && typeof gs !== 'function')) return new Map();
    let map = repeatByShortcut.get(gs);
    if (!map) {
      map = new Map();
      repeatByShortcut.set(gs, map);
    }
    return map;
  };
  const ownMapFor = (gs, create) => {
    if (!gs || (typeof gs !== 'object' && typeof gs !== 'function')) return null;
    let map = ownByShortcut.get(gs);
    if (!map && create) {
      map = new Map();
      ownByShortcut.set(gs, map);
    }
    return map || null;
  };
  // П28MJ28-MJ01: регистрация считается снятой только при подтверждении
  // isRegistered===false; бросок/отсутствие подтверждения — память своих
  // не стираем, иначе своя живая клавиша объявляется чужим конфликтом.
  const stillRegistered = (gs, acc) => {
    try {
      return !!gs && typeof gs.isRegistered === 'function' && gs.isRegistered(acc) === true;
    } catch (e) {
      noteSwallowed(e);
      return true;
    }
  };
  // П28NF28-NF05: бросающий length Proxy-массива — -1 (нечитаемый набор),
  // а не бросок и не пустой набор: пустой набор теперь значит «все выкл».
  const safeLen = (a) => {
    try {
      const n = a.length;
      return Number.isSafeInteger(n) && n >= 0 ? n : -1;
    } catch (e) {
      noteSwallowed(e);
      return -1;
    }
  };
  const DEFAULT_ACCELERATOR = depStr('DEFAULT_ACCELERATOR', 'CommandOrControl+Shift+B');
  const DEFAULT_VIEW_ACCELERATOR = depStr('DEFAULT_VIEW_ACCELERATOR', 'CommandOrControl+Shift+V');
  // (Параллельный фронт FN чинил тот же WD01 множеством своих
  // регистраций; сведено к одной памяти по id выше — подмножество
  // defs не снимает клавиши id вне набора, previous восстанавливается.)
  // defs: [{id, accelerator, action}] — action вызывается при нажатии.
  function registerHotkeys(globalShortcut, defs, opts) {
    // AU07: id '__proto__' обязан быть собственным свойством результата,
    const results = Object.create(null);
    // Мусорные формы не бросают: один def-объект — как список из одного,
    const list = Array.isArray(defs) ? defs : defs && typeof defs === 'object' ? [defs] : [];
    const listLen = safeLen(list);
    if (listLen < 0) return results; // П28NF28-NF05: нечитаемые defs не «все выкл»
    const o = opts && typeof opts === 'object' ? opts : {};
    // GI07/EF07: бросающий геттер opts/previousById — отсутствующее значение.
    const safeProp = (obj, key) => {
      try {
        return obj[key];
      } catch (e) {
        noteSwallowed(e);
        return undefined;
      }
    };
    const platform = safeProp(o, 'platform');
    // LB11: normalize/physKey кэшируются на вызов: owned×defs не
    // пересчитывают одну комбинацию тысячи раз (квадрат).
    const normCache = new Map();
    const normalizeCached = (v) => {
      if (typeof v !== 'string') return normalizeAccelerator(v);
      if (!normCache.has(v)) normCache.set(v, normalizeAccelerator(v));
      return normCache.get(v);
    };
    const ownedIn = safeProp(o, 'owned');
    const owned = [];
    // HP11-230: бросающий геттер элемента owned — пропуск, не аборт.
    const ownedList = Array.isArray(ownedIn)
      ? ownedIn
      : typeof ownedIn === 'string'
        ? [ownedIn]
        : [];
    // П28NF28-NF04: капа owned нет — хвост не теряется молча и не остаётся
    // сиротой; дедуп ниже по physKey, работа пропорциональна входу вызывающего.
    const ownedLen = Math.max(0, safeLen(ownedList));
    for (let i = 0; i < ownedLen; i++) {
      let v;
      try {
        v = ownedList[i];
      } catch (e) {
        noteSwallowed(e);
        continue;
      }
      // JY01-230: >128 не усекаем в чужую комбинацию.
      if (typeof v === 'string' && v.length > 128) continue;
      const n = normalizeCached(v);
      if (n && !owned.includes(n)) owned.push(n); // ПDH2254D16-ZJZ08 дубли owned снимаются один раз
    }
    const previousById = Object.create(null);
    const previousIn = safeProp(o, 'previousById');
    if (previousIn && typeof previousIn === 'object') {
      let prevKeys = [];
      try {
        prevKeys = Object.keys(previousIn);
      } catch (e) {
        noteSwallowed(e);
      }
      prevKeys.forEach((id) => {
        // П28NF28-NF04: без капа, хвост не теряется
        const rawPrev = safeProp(previousIn, id);
        if (typeof rawPrev === 'string' && rawPrev.length > 128) return; // JY01-230
        const acc = normalizeCached(rawPrev || '');
        if (acc) previousById[id] = acc;
      });
    }
    const remembered = ownMapFor(globalShortcut, true) || new Map();
    // ПDH0759-WD01 + П28NF28-NF03: набор defs — ПОЛНЫЙ желаемый набор
    // (единственный вызывающий в main передаёт defaultHotkeyDefs целиком):
    // запомненная регистрация id вне набора — выключенная клавиша, она
    // неявный owned и снимается ниже, а не остаётся сиротой при потерянном
    // owned. Прежняя оговорка «подмножество не трогает» отменена NF03.
    const presentIds = new Set();
    for (let i = 0; i < listLen; i++) {
      let d = null;
      try {
        d = list[i];
      } catch (e) {
        noteSwallowed(e);
        continue;
      }
      if (!d || typeof d !== 'object') continue;
      const rawId = safeProp(d, 'id');
      if (typeof rawId !== 'string' && typeof rawId !== 'number') continue;
      const id = String(rawId);
      presentIds.add(id);
      const own = remembered.get(id);
      if (!own) continue;
      if (!previousById[id]) previousById[id] = own;
      if (!owned.includes(own)) owned.push(own);
    }
    const absentIds = [];
    for (const [id, own] of remembered) {
      if (presentIds.has(id)) continue;
      absentIds.push(id);
      if (!owned.includes(own)) owned.push(own);
    }
    const retained = new Set(); // регистрации, которые должны остаться жить
    const seenHere = new Set();
    const seenIds = new Set();
    const duplicateIds = new Set();
    const claimedSuccess = new Map(); // acc -> id успешной регистрации
    const removedOwned = new Set(); // наши регистрации, снятые при попытке
    const pendingRollbacks = []; // {id, prev, baseMessage, action}

    function gsCall(method, acc, action) {
      try {
        const fn = globalShortcut?.[method];
        return typeof fn === 'function' ? fn.call(globalShortcut, acc, action) : undefined;
      } catch (_e) {
        noteSwallowed(_e);
        return undefined; // сбой globalShortcut — честный провал ниже, не бросок
      }
    }
    // HP10-230: только строго true — 'false' не false-green/conflict.
    const isReg = (acc) => gsCall('isRegistered', acc) === true;
    const unreg = (acc) => gsCall('unregister', acc);
    const reg = (acc, action) => gsCall('register', acc, action) === true;

    // DE-230: AltGr физически = Ctrl+Alt (AU06) — эквивалентность не
    const physCache = new Map();
    const physKey = (acc) => {
      if (!acc) return '';
      if (!physCache.has(acc)) physCache.set(acc, physicalAcceleratorKey(acc, platform));
      return physCache.get(acc);
    };
    // Антиповтор по физической комбинации сквозь повторные apply
    // и откат на прежнюю комбинацию.
    const wrapRepeat = (acc, fn) => {
      if (typeof fn !== 'function') return fn;
      const repeatKey = physKey(acc) || acc;
      const repeatMap = repeatMapFor(globalShortcut);
      if (!repeatMap.has(repeatKey)) {
        // DH1859D16-ZHB03: реестр ограничен — старейшие неактивные
        // комбинации вытесняются, окно 200 мс активной не сбрасывается.
        if (repeatMap.size >= 64) {
          const nowWallZHB = Date.now();
          for (const [oldKeyZHB, oldStateZHB] of repeatMap) {
            if (repeatMap.size < 64) break;
            if (!oldStateZHB || oldStateZHB.wall == null || nowWallZHB - oldStateZHB.wall > 1000)
              repeatMap.delete(oldKeyZHB);
          }
        }
        repeatMap.set(repeatKey, { mono: null, wall: null });
      }
      const repeatState = repeatMap.get(repeatKey);
      return () => {
        const nowMs =
          typeof performance !== 'undefined' && performance && typeof performance.now === 'function'
            ? performance.now()
            : Date.now();
        const wallMs = Date.now();
        const gap = repeatState.mono == null ? Infinity : nowMs - repeatState.mono;
        const wallGap = repeatState.wall == null ? Infinity : wallMs - repeatState.wall;
        repeatState.mono = nowMs;
        repeatState.wall = wallMs;
        if (gap >= 0 && gap < 200 && wallGap >= 0 && wallGap < 200) return undefined;
        try {
          return fn();
        } catch (e) {
          repeatState.mono = null;
          repeatState.wall = null;
          noteSwallowed(e);
          return undefined;
        } /* DH2126D16-ZIX07 бросок действия изолирован и виден диагностике, антиповтор не залипает */
      };
    };
    // LB11: owned сгруппированы по physKey один раз, не .filter/.some
    // по всему списку на каждый def.
    const ownedByPhys = new Map();
    const ownedPhys = new Set();
    for (const oAcc of owned) {
      const pk = physKey(oAcc);
      ownedPhys.add(pk);
      if (!ownedByPhys.has(pk)) ownedByPhys.set(pk, []);
      ownedByPhys.get(pk).push(oAcc);
    }
    const removedPhys = new Set();
    function failWithRollback(id, d, acc, reason, message) {
      const prev = previousById[id] || '';
      // Кандидат на откат — только наша прежняя регистрация (owned) или
      // EF06-230: откат не регистрирует зарезервированную прежнюю
      const candidate =
        prev &&
        validateAccelerator(prev, platform).ok &&
        (ownedPhys.has(physKey(prev)) || physKey(prev) === physKey(acc))
          ? prev
          : '';
      results[id] = {
        ok: false,
        reason,
        accelerator: acc,
        activeAccelerator: '',
        rolledBack: false,
        message,
      };
      if (candidate) {
        pendingRollbacks.push({
          id: id,
          prev: candidate,
          baseMessage: message,
          action: safeProp(d, 'action'),
        });
      }
    }

    // EF07-230: бросающий геттер def (id/accelerator/action) не абортит.
    // П28NF28-NF04: капа defs нет — результат на каждый id, хвост не молчит.
    for (let di = 0; di < listLen; di++) {
      let d = null;
      try {
        d = list[di]; // HP11-230: бросающий геттер элемента — пропуск
      } catch (e) {
        noteSwallowed(e);
        continue;
      }
      if (!d || typeof d !== 'object') continue;
      const rawId = safeProp(d, 'id');
      if (typeof rawId !== 'string' && typeof rawId !== 'number') continue;
      const id = String(rawId);
      if (!id || id.length > 128) continue; // JA33-230: cap длины id
      // Дубль id: второй def не регистрируется и не затирает первый
      if (seenIds.has(id)) {
        duplicateIds.add(id);
        continue;
      }
      seenIds.add(id);
      // JY01-230: валидируем сырой ввод: normalize усекает >512 и
      // длинная комбинация регистрировалась как другая, валидная.
      const rawAcc = safeProp(d, 'accelerator');
      const acc = normalizeCached(typeof rawAcc === 'string' ? rawAcc : '');
      // FM04-230: action читается ОДИН раз — бросающий/меняющийся геттер
      const rawAction = safeProp(d, 'action');
      // DH1006D16-ZAN01: автоповтор удержания globalShortcut не дёргает
      // toggle/вид/выход пачкой: скользящее окно 200 мс от последнего
      // вызова — повторы удержания (интервал Windows ~30-50 мс) продлевают
      // окно и схлопываются, отдельное нажатие после паузы проходит.
      const action = typeof rawAction === 'function' ? wrapRepeat(acc || id, rawAction) : rawAction;
      // Фаза31-ZLM01: в откат кладётся СЫРОЕ действие — обёртка
      // антиповтора ставится один раз ключом прежней комбинации;
      // обёрнутое действие второй обёрткой при той же физической
      // комбинации глотало каждое нажатие (общий repeatState).
      const defOnce = { action: rawAction };
      // AU08: def без action не занимает комбинацию — валидный второй
      if (typeof action !== 'function') {
        failWithRollback(
          id,
          defOnce,
          acc,
          'invalid-action',
          'Для горячей клавиши ' +
            (acc ? formatAccelerator(acc) : '(пустая)') +
            ' не задано действие — регистрация не выполнена',
        );
        continue;
      }
      // Две наши клавиши на одной комбинации — честный внутренний конфликт.
      // AU06: AltGr на Windows физически = Ctrl+Alt, поэтому ключ
      const conflictKey = physKey(acc);
      if (acc && seenHere.has(conflictKey)) {
        failWithRollback(
          id,
          defOnce,
          acc,
          'conflict-internal',
          'Комбинация ' +
            formatAccelerator(acc) +
            ' уже назначена другой горячей клавише Blitz Stats — выберите другую',
        );
        continue;
      }
      if (acc) seenHere.add(conflictKey);
      const v = validateAccelerator(typeof rawAcc === 'string' ? rawAcc : acc, platform);
      if (!v.ok) {
        failWithRollback(id, defOnce, acc, v.reason, v.message);
        continue;
      }
      // Свою регистрацию той же комбинации снимаем перед проверкой;
      // DE-230: эквивалент AltGr↔Ctrl+Alt снимаем ДО регистрации новой,
      (ownedByPhys.get(physKey(acc)) || []).forEach((o) => {
        unreg(o);
        // П28MJ28-MJ01: неудавшееся снятие не помечаем снятым — откат
        // ниже признает живую свою регистрацию активной, а не сиротой.
        if (!stillRegistered(globalShortcut, o)) {
          removedOwned.add(o);
          removedPhys.add(physKey(o));
        }
      });
      // DH1006D16-ZAN01: isRegistered до попытки — не приговор conflict
      // без попытки регистрации: пробуем register, честный conflict —
      // только при отказе при уже занятой комбинации.
      const wasRegisteredZAN = isReg(acc);
      const registered = reg(acc, action);
      if (registered && isReg(acc)) {
        retained.add(acc);
        claimedSuccess.set(acc, id);
        results[id] = { ok: true, accelerator: acc, activeAccelerator: acc };
      } else {
        // LB10: register()=true, но isRegistered()=false — false-green:
        // клавиша не работает, честный register-failed + снятие попытки.
        if (registered) unreg(acc);
        /* DH1304D16-ZDB08 register бросил/не вернул true, но успел зарегистрировать: сироту снимаем (чужая занятость wasRegistered не трогается) */ else if (
          !wasRegisteredZAN &&
          isReg(acc)
        )
          unreg(acc);
        if (!registered && wasRegisteredZAN) {
          failWithRollback(
            id,
            defOnce,
            acc,
            'conflict',
            'Комбинация ' + formatAccelerator(acc) + ' уже занята другим приложением',
          );
        } else {
          failWithRollback(
            id,
            defOnce,
            acc,
            'register-failed',
            'Не удалось зарегистрировать ' + formatAccelerator(acc) + ' (занята системой)',
          );
        }
      }
    }

    // Откат — только после всех defs: прежнюю комбинацию могла успешно
    const rollbackClaimed = new Set();
    pendingRollbacks.forEach((p) => {
      const res = results[p.id];
      if (!res || res.ok) return;
      const prev = p.prev;
      const claimedByOther = [...claimedSuccess.entries()].some(
        ([acc2, id2]) => physKey(acc2) === physKey(prev) && id2 !== p.id,
      ); // claimedSuccess мал (успешные defs), квадрат был owned×defs
      const takenBy = claimedByOther
        ? 'теперь назначена другой горячей клавише Blitz Stats'
        : rollbackClaimed.has(physKey(prev))
          ? 'уже оставлена другой горячей клавише'
          : '';
      if (takenBy) {
        res.message =
          p.baseMessage +
          ' — прежняя ' +
          formatAccelerator(prev) +
          ' ' +
          takenBy +
          ', откат к ней невозможен';
        return;
      }
      let active = '';
      // FM03-230: прежняя регистрация может жить в физически эквивалентной
      const ownedEquivalent = owned.find(
        (o) => physKey(o) === physKey(prev) && isReg(o) && !removedPhys.has(physKey(o)),
      );
      if (ownedEquivalent) {
        active = prev; // та же физическая комбинация уже зарегистрирована нами
      } else if (isReg(prev) && !removedPhys.has(physKey(prev))) {
        // JA34-230: Electron isRegistered — только СВОЯ регистрация
        // (чужая даёт false): живая prev здесь наша, чужая уйдёт в
        // reg() ниже и честно не зарегистрируется.
        active = prev; // прежняя регистрация не снималась — она жива
      } else if (!isReg(prev) && typeof p.action === 'function') {
        const rolled = reg(prev, wrapRepeat(prev, p.action));
        if (rolled && isReg(prev)) {
          active = prev; // сняли при перекрёстной попытке — вернули свою
        } else if (rolled || isReg(prev)) {
          // LB10 + DH1304D16-ZDB08: попытка отката не признана живой —
          // снимаем её, включая бросок register после регистрации.
          unreg(prev);
        }
      }
      if (active) {
        res.activeAccelerator = active;
        res.rolledBack = true;
        res.message = p.baseMessage + ' — оставлена прежняя ' + formatAccelerator(active);
        retained.add(active);
        rollbackClaimed.add(physKey(active));
      } else {
        res.message =
          p.baseMessage + ' — прежнюю ' + formatAccelerator(prev) + ' восстановить не удалось';
      }
    });
    duplicateIds.forEach((id) => {
      if (results[id]) results[id].duplicateIgnored = true;
    });

    // Свои ненужные регистрации снимаем; если нашу уже сняли при попытке,
    const retainedPhys = new Set([...retained].map(physKey));
    const cleanedPhys = new Set(); // ПDH2254D16-ZJZ08 одна физическая комбинация снимается один раз и в разных написаниях
    owned.forEach((acc) => {
      if (!acc || retainedPhys.has(physKey(acc)) || cleanedPhys.has(physKey(acc))) return;
      cleanedPhys.add(physKey(acc));
      if (removedPhys.has(physKey(acc)) && isReg(acc)) return;
      unreg(acc);
    });
    // ПDH0759-WD01: память своих — по итоговому активному акселератору
    // каждого id этого набора (успех или откат); провал без активной
    // регистрации id из памяти убирает, id вне набора не трогаются.
    seenIds.forEach((id) => {
      const res = results[id];
      if (res?.activeAccelerator) remembered.set(id, res.activeAccelerator);
      else if (res) {
        // П28MJ28-MJ01: провал при живой своей регистрации память не стирает.
        const prevOwn = remembered.get(id);
        if (!(prevOwn && stillRegistered(globalShortcut, prevOwn))) remembered.delete(id);
      }
    });
    // П28NF28-NF03: память выключенных id чистим по подтверждённому
    // снятию (MJ01); комбинацию, занятую теперь другим id, не трогаем.
    absentIds.forEach((id) => {
      const own = remembered.get(id);
      if (!own || retainedPhys.has(physKey(own)) || !stillRegistered(globalShortcut, own))
        remembered.delete(id);
    });
    return results;
  }

  function unregisterHotkeys(globalShortcut, accelerators, opts) {
    /* DH1304D16-ZDB03 эквиваленты — только своей платформы: на win32 Super не равен Ctrl, darwin-формы снимаются только на darwin */
    let platformZDB = typeof opts === 'string' ? opts : undefined; // ПDH2254D16-ZJZ02 бросающий геттер opts.platform — отсутствующее значение
    if (platformZDB === undefined && opts && typeof opts === 'object') {
      try {
        platformZDB = opts.platform;
      } catch (e) {
        noteSwallowed(e);
        platformZDB = undefined;
      } // ПDH2254D16-ZJZ02
    }
    const physZDB = (a) => physicalAcceleratorKey(a, platformZDB);
    const list = Array.isArray(accelerators)
      ? accelerators
      : typeof accelerators === 'string'
        ? [accelerators]
        : [];
    // П28NF28-NF04/NF05: капа нет (хвост не теряется), дедуп — 100k
    // одинаковых не 100k вызовов; бросающий length — пустой набор.
    const seenAcc = new Set();
    const unregisterLen = Math.max(0, safeLen(list));
    for (let i = 0; i < unregisterLen; i++) {
      let acc;
      try {
        acc = list[i]; // HP13-230: бросающий геттер элемента — пропуск
      } catch (e) {
        noteSwallowed(e);
        continue;
      }
      // LB08: >128 не усекаем normalize-ом в чужую комбинацию (JY01
      // был в register/owned/previous, здесь отсутствовал) — пропуск.
      if (typeof acc === 'string' && acc.length > 128) continue;
      // AU10: пустая/null комбинация — нечего снимать, unregister('')
      const normalized = typeof acc === 'string' ? normalizeAccelerator(acc) : '';
      if (!normalized || seenAcc.has(normalized)) continue;
      seenAcc.add(normalized);
      // П29QA29DH2106-QA04: снятие по эквивалентной форме (darwin
      // CommandOrControl = Command): свои регистрации с тем же
      // физическим ключом на любой платформе снимаются своей строкой.
      const ownBefore = ownMapFor(globalShortcut, false);
      const targets = [normalized];
      // П29RF29-RF04: эквивалентные физические формы снимаем независимо от памяти своих:
      // AltGr <-> Ctrl+Alt, darwin Command <-> CommandOrControl/Super.
      const equivRF =
        platformZDB === 'darwin'
          ? [
              physZDB(normalized),
              normalized.replace(/(^|\+)CommandOrControl(?=\+)/, '$1Command'),
              normalized.replace(/(^|\+)Command(?=\+)/, '$1CommandOrControl'),
              normalized.replace(/(^|\+)Super(?=\+)/, '$1Command'),
              normalized.replace(/(^|\+)CommandOrControl(?=\+)/, '$1Super'),
              normalized.replace(/(^|\+)Command(?=\+)/, '$1Super'),
            ]
          : platformZDB === 'linux'
            ? [
                physZDB(normalized),
              ] /* Ф31-ZLV06 linux AltGr не равен Ctrl+Alt, чужие формы не снимаем */
            : [
                physZDB(normalized),
                normalized.replace(/(^|\+)CommandOrControl\+Alt(?=\+)/, '$1AltGr'),
                normalized.replace(/(^|\+)AltGr(?=\+)/, '$1CommandOrControl+Alt'),
              ];
      for (const eqRF of equivRF) if (eqRF && !targets.includes(eqRF)) targets.push(eqRF);
      if (ownBefore) {
        for (const ownAcc of ownBefore.values()) {
          const samePhys = physZDB(ownAcc) === physZDB(normalized);
          if (samePhys && !targets.includes(ownAcc)) targets.push(ownAcc);
        }
      }
      // Ф31-ZLV11: бросок снятия одной формы не отменяет эквиваленты —
      // каждая цель изолирована, иначе регистрация остаётся сиротой.
      if (globalShortcut && typeof globalShortcut.unregister === 'function') {
        for (const target of targets) {
          try {
            globalShortcut.unregister(target);
          } catch (e) {
            // LB09: e.message verbatim нёс секреты в лог — постоянный
            // текст без message, детали только в диагностический hook.
            noteSwallowed(e);
            console.warn('[hotkeys] unregister: не удалось снять комбинацию');
          }
        }
      }
      // ПDH0759-WD01+П28MJ28-MJ01: явно снятая регистрация из памяти своих
      // уходит только после подтверждённого снятия; бросок unregister при
      // живой регистрации память сохраняет (иначе своя клавиша — «конфликт»).
      // Сравнение по физическому ключу (AltGr = Ctrl+Alt).
      const own = ownMapFor(globalShortcut, false);
      if (own && targets.every((target) => !stillRegistered(globalShortcut, target))) {
        // П29RF29-RF04 память чистим только после подтверждённого снятия всех эквивалентов
        for (const [id, acc] of own) {
          if (physZDB(acc) === physZDB(normalized))
            own.delete(id); /* DH1304D16-ZDB03 память — по платформе */
        }
      }
    }
  }

  function unregisterAllHotkeys(globalShortcut) {
    const own = ownMapFor(globalShortcut, false);
    try {
      globalShortcut.unregisterAll();
    } catch (e) {
      /* ignore: снятие всех не должно бросать */ noteSwallowed(e);
    }
    // ПDH0759-WD01+П28MJ28-MJ01: память своих чистим по подтверждённому
    // снятию каждой регистрации; бросающий unregisterAll её не стирает.
    if (own) {
      for (const [id, acc] of own) {
        if (!stillRegistered(globalShortcut, acc)) own.delete(id);
      }
    }
  }

  // Стандартный набор для Blitz Stats: показать/скрыть виджет и (пакет 4б,
  function defaultHotkeyDefs(settings, actions) {
    settings = settings && typeof settings === 'object' ? settings : {};
    actions = actions && typeof actions === 'object' ? actions : {};
    const defs = [];
    // FM24-230: бросающий геттер настройки/действия — дефолт/пропуск,
    const safeGet = (obj, key) => {
      try {
        return obj[key];
      } catch (e) {
        noteSwallowed(e);
        return undefined;
      }
    };
    // CS44-230: битый тип настройки — дефолт, не потеря клавиши.
    const widgetHotkey = safeGet(settings, 'widgetHotkey');
    // JA36-230: абсурдно длинный accelerator не проходит verbatim —
    // битая настройка заменяется дефолтом (пустая = выключено, как было).
    const acc =
      typeof widgetHotkey === 'string' && widgetHotkey.length <= 128
        ? widgetHotkey
        : typeof widgetHotkey === 'string' && !widgetHotkey.trim()
          ? widgetHotkey
          : DEFAULT_ACCELERATOR;
    const toggleWidget = safeGet(actions, 'toggleWidget');
    if (acc.trim() && typeof toggleWidget === 'function') {
      defs.push({ id: 'toggle-widget', accelerator: acc.trim(), action: toggleWidget });
    }
    const widgetViewHotkey = safeGet(settings, 'widgetViewHotkey');
    const viewAcc =
      typeof widgetViewHotkey === 'string' && widgetViewHotkey.length <= 128
        ? widgetViewHotkey
        : typeof widgetViewHotkey === 'string' && !widgetViewHotkey.trim()
          ? widgetViewHotkey
          : DEFAULT_VIEW_ACCELERATOR;
    const cycleWidgetView = safeGet(actions, 'cycleWidgetView');
    if (viewAcc.trim() && typeof cycleWidgetView === 'function') {
      defs.push({
        id: 'cycle-widget-view',
        accelerator: viewAcc.trim(),
        action: cycleWidgetView,
      });
    }
    // UX владельца 13 Dec: горячая клавиша выхода — всегда есть путь
    // наружу, даже если виджет крошечный/сквозной. Пустая = выкл.
    const quitHotkey = safeGet(settings, 'widgetQuitHotkey');
    const quitAcc =
      typeof quitHotkey === 'string' && quitHotkey.length <= 128
        ? quitHotkey
        : typeof quitHotkey === 'string' && !quitHotkey.trim()
          ? quitHotkey // CD-GZ04: длинная пробельная строка = выключено, как у двух соседних хоткеев
          : 'CommandOrControl+Shift+Q';
    const quitApp = safeGet(actions, 'quitApp');
    if (quitAcc.trim() && typeof quitApp === 'function') {
      defs.push({ id: 'quit-app', accelerator: quitAcc.trim(), action: quitApp });
    }
    return defs;
  }

  return { registerHotkeys, unregisterHotkeys, unregisterAllHotkeys, defaultHotkeyDefs };
}
module.exports = { createHotkeyRegister };
