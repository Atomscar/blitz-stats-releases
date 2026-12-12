// Blitz Stats 2.2.8, пакет ПЭ: покрытие ТТХ Tankopedia (скриншот
// пользователя 12 Dec 2026 08:52 CET: Type 59, 94 боя — «Данных по
// танку нет — ни в файлах игры, ни в энциклопедии»).
//
// Причина была не в данных: Type 59 (id 49) есть и в каталоге 742
// танков, и в таблице ТТХ tank-specs.js. Рендерер спрашивал
// TankSpecs.get(id) — такого метода у таблицы нет (она отдаёт
// {version, tanks:{id:[...]}}), и ждал p.profile.gun у профиля, а
// main отдаёт плоский профиль {hasData, hp, damage, ...}. Оба
// источника молча давали null — пустой результат для ВСЕХ танков.
// Плюс fetchTankProfile кэшировал отрицательный результат навсегда:
// один сбой/отсутствие ключа — и танк «без данных» до инвалидации
// энциклопедии.
//
// Этот модуль — единый чистый слой main+renderer:
//  - coverage: аудит покрытия каталога таблицей ТТХ числами;
//  - localProfile: базовые ТТХ из локальной таблицы и метаданных
//    каталога, когда энциклопедия недоступна (нет ключа, офлайн,
//    танка нет в энциклопедии) — существующий танк не бывает пустым;
//  - mergeProfile: поля, которые API не отдало, дополняются из
//    локальной таблицы; локальный профиль НЕ кэшируется в main,
//    чтобы позже подтянулась энциклопедия;
//  - directoryRows: справочник для Tankopedia/сравнения, включая
//    сыгранные танки вне каталога (новые танки аккаунта);
//  - tankopediaRows: строки экрана Tankopedia; нет данных совсем —
//    честная причина и путь обновления, а не пустой экран.
// Цифры не выдумываются: нет официального значения — «—» по полю.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Pe228 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }
  function numOrNull(v) {
    return isNum(v) ? v : null;
  }
  function fmtInt(v) {
    return isNum(v) ? Math.round(v).toLocaleString('ru-RU') : '—';
  }
  function fmtDec(v) {
    // ПЛОК3-230: без экспоненты («1e+21 км/ч») и float-хвоста
    // («0,123456789012 м»); вне разумного диапазона ТТХ — «—».
    if (!isNum(v) || Math.abs(v) > 1e7 || (v !== 0 && Math.abs(v) < 0.0005)) return '—';
    return v.toLocaleString('ru-RU', { maximumFractionDigits: 3 });
  }

  // Аудит покрытия: catalog — [{id, name, tier, nation, type}],
  // specs — tank-specs.js {tanks:{id:[...]}}. Возвращает числа и
  // поименный список танков без ТТХ (для отчёта и тестов).
  function coverage(catalog, specs) {
    const rows = Array.isArray(catalog) ? catalog : [];
    const table = (specs && specs.tanks) || {};
    const without = rows.filter((t) => t && !Array.isArray(table[String(t.id)]));
    return {
      total: rows.length,
      withSpecs: rows.length - without.length,
      withoutSpecs: without.length,
      without: without.map((t) => ({
        id: t.id,
        name: t.name || '',
        tier: t.tier != null ? t.tier : null,
        nation: t.nation || '',
        type: t.type || '',
      })),
    };
  }

  // Локальный профиль танка в той же плоской форме, что отдаёт
  // fetchTankProfile из энциклопедии. meta — {name, tier, nation,
  // type, image} каталога/аккаунта; spec — P1Features.tankSpec().
  // hasData true, если известен хоть танк (мета), хоть его ТТХ:
  // карточка/3D/Tankopedia покажут базовое и честные «—», а не пустоту.
  function localProfile(tankId, meta, spec) {
    const id = Number(tankId);
    const m = meta && typeof meta === 'object' ? meta : null;
    const s = spec && spec.available ? spec : null;
    return {
      tankId: id,
      hasData: !!(m || s),
      source: 'local',
      name: (m && m.name) || '',
      tier: m && m.tier != null ? Number(m.tier) : s ? s.tier : null,
      nation: (m && m.nation) || '',
      type: (m && m.type) || '',
      image: (m && (m.imageLarge || m.image)) || '',
      hp: s ? numOrNull(s.hp) : null,
      speed: s ? numOrNull(s.speed) : null,
      damage: s ? numOrNull(s.damage) : null,
      penetration: s ? numOrNull(s.penetration) : null,
      dpm: s ? numOrNull(s.dpm) : null,
      fireRate: null,
      reload: s ? numOrNull(s.reload) : null,
      depression: null,
      elevation: null,
      aimTime: null,
      dispersion: null,
      viewRange: s ? numOrNull(s.viewRange) : null,
      enginePower: null,
      weight: null,
      armorHull: null,
      armorTurret: null,
    };
  }

  // Слияние профиля энциклопедии с локальным: API — главный, пустые
  // поля добираются из локальной таблицы. Нет API-профиля — локальный.
  const PROFILE_FIELDS = [
    'name',
    'tier',
    'nation',
    'type',
    'image',
    'hp',
    'speed',
    'damage',
    'penetration',
    'dpm',
    'fireRate',
    'reload',
    'depression',
    'elevation',
    'aimTime',
    'dispersion',
    'viewRange',
    'enginePower',
    'weight',
    'armorHull',
    'armorTurret',
  ];
  function mergeProfile(api, local) {
    if (!api || !api.hasData) return local;
    if (!local || !local.hasData) return api;
    const out = Object.assign({}, api);
    let filled = false;
    for (const f of PROFILE_FIELDS) {
      if ((out[f] == null || out[f] === '') && local[f] != null && local[f] !== '') {
        out[f] = local[f];
        filled = true;
      }
    }
    if (filled) out.source = 'api+local';
    return out;
  }

  // Кэшировать в main можно только настоящий профиль энциклопедии:
  // локальный пересчитывается мгновенно, а его кэш навсегда закрыл бы
  // путь к энциклопедии после ввода ключа/возврата сети. Отрицательный
  // результат не кэшируется никогда (баг ПЭ).
  function shouldCacheProfile(profile) {
    return !!(profile && profile.hasData && profile.source !== 'local');
  }

  // Справочник танков для Tankopedia и сравнения. metaMap —
  // FALLBACK_TANK_META {id:{name,tier,nation,type}}, specs —
  // tank-specs.js, played — сыгранные танки аккаунта
  // [{tankId, battles, name, tier, nation, type}]. Сыгранные первыми
  // по боям, остальные по уровню вниз и имени. Танк аккаунта вне
  // каталога не теряется: строка есть, hasSpecs честно false.
  function directoryRows(metaMap, specs, played) {
    const meta = metaMap && typeof metaMap === 'object' ? metaMap : {};
    const table = (specs && specs.tanks) || {};
    const playedById = {};
    (Array.isArray(played) ? played : []).forEach((t) => {
      if (t && t.tankId != null) playedById[String(t.tankId)] = t;
    });
    const seen = new Set();
    const rows = [];
    const push = (id, name, tier, nation, type) => {
      const key = String(id);
      if (seen.has(key) || !name) return;
      seen.add(key);
      const p = playedById[key];
      rows.push({
        tankId: Number(id),
        name: name,
        tier: tier != null ? Number(tier) : null,
        nation: nation || '',
        type: type || '',
        battles: p ? p.battles || 0 : null,
        hasSpecs: Array.isArray(table[key]),
      });
    };
    Object.keys(meta).forEach((id) => {
      const m = meta[id];
      if (m) push(id, m.name, m.tier, m.nation, m.type);
    });
    Object.keys(table).forEach((id) => {
      const r = table[id];
      if (Array.isArray(r)) push(id, meta[id] && meta[id].name, r[10], null, null);
    });
    Object.keys(playedById).forEach((id) => {
      const p = playedById[id];
      push(id, p.name || 'Танк ' + id, p.tier, p.nation, p.type);
    });
    rows.sort(
      (a, b) =>
        (b.battles != null) - (a.battles != null) ||
        (b.battles || 0) - (a.battles || 0) ||
        (b.tier || 0) - (a.tier || 0) ||
        String(a.name).localeCompare(String(b.name), 'ru', { numeric: true }),
    );
    return rows;
  }

  // Строки экрана Tankopedia: [[подпись, значение], ...] + примечание.
  // spec — P1Features.tankSpec(), profile — плоский профиль main,
  // labels — {tierRu, nationRu, typeRu, name} из рендерера.
  // Барабан/дозарядка: перезарядки одного выстрела нет — честное
  // объяснение вместо «null с». Броня/УВН/сведение — только если
  // энциклопедия реально отдала; иначе полей нет, а не нули.
  function tankopediaRows(spec, profile, labels) {
    const s = spec && spec.available ? spec : null;
    const p = profile && profile.hasData ? profile : null;
    const lab = labels || {};
    const rows = [];
    const head = [
      lab.name || (p && p.name) || '',
      lab.tierRu || '',
      lab.nationRu || '',
      lab.typeRu || '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (head) rows.push(['Танк', head]);
    if (s) {
      rows.push([
        'Базовые ТТХ (файлы игры)',
        'HP ' +
          fmtInt(s.hp) +
          ' · скорость ' +
          fmtDec(s.speed) +
          ' км/ч · обзор ' +
          fmtInt(s.viewRange) +
          ' м',
      ]);
      rows.push([
        'Орудие',
        'урон ' +
          fmtInt(s.damage) +
          ' · пробитие ' +
          fmtInt(s.penetration) +
          ' мм · ' +
          (isNum(s.reload)
            ? 'перезарядка ' + fmtDec(s.reload) + ' с'
            : 'перезарядка — (' + String(s.gunTypeRu || 'барабан/дозарядка').toLowerCase() + ')') +
          ' · DPM ' +
          fmtInt(s.dpm),
      ]);
      rows.push([
        'Тип',
        [s.tankTypeRu || '', s.gunTypeRu ? 'орудие: ' + String(s.gunTypeRu).toLowerCase() : '']
          .filter(Boolean)
          .join(' · ') || '—',
      ]);
      if (isNum(s.price) && s.price > 0) {
        rows.push(['Цена', fmtInt(s.price) + (s.priceType === 1 ? ' золота' : ' кредитов')]);
      }
    } else if (p && (isNum(p.hp) || isNum(p.damage))) {
      rows.push([
        'ТТХ (энциклопедия)',
        'HP ' +
          fmtInt(p.hp) +
          ' · скорость ' +
          fmtDec(p.speed) +
          ' км/ч · обзор ' +
          fmtInt(p.viewRange) +
          ' м',
      ]);
      rows.push([
        'Орудие',
        'урон ' +
          fmtInt(p.damage) +
          ' · пробитие ' +
          fmtInt(p.penetration) +
          ' мм · перезарядка ' +
          fmtDec(p.reload) +
          ' с · DPM ' +
          fmtInt(p.dpm),
      ]);
    }
    if (p) {
      const armor = (a) =>
        a && (a.front != null || a.sides != null || a.rear != null)
          ? fmtInt(a.front) + ' / ' + fmtInt(a.sides) + ' / ' + fmtInt(a.rear) + ' мм'
          : null;
      const hull = armor(p.armorHull);
      const turret = armor(p.armorTurret);
      if (hull || turret) {
        rows.push([
          'Броня (лоб/борт/корма)',
          'корпус ' + (hull || '—') + ' · башня ' + (turret || '—'),
        ]);
      }
      if (isNum(p.depression) || isNum(p.aimTime) || isNum(p.dispersion)) {
        rows.push([
          'УВН / сведение / разброс',
          (isNum(p.depression) ? '−' + fmtDec(Math.abs(p.depression)) + '°' : '—') +
            ' · ' +
            (isNum(p.aimTime) ? fmtDec(p.aimTime) + ' с' : '—') +
            ' · ' +
            (isNum(p.dispersion) ? fmtDec(p.dispersion) + ' м' : '—'),
        ]);
      }
      if (isNum(p.enginePower) || isNum(p.weight)) {
        rows.push([
          'Двигатель / масса',
          (isNum(p.enginePower) ? fmtInt(p.enginePower) + ' л.с.' : '—') +
            ' · ' +
            (isNum(p.weight) ? fmtDec(Math.round(p.weight / 100) / 10) + ' т' : '—'),
        ]);
      }
    }
    if (rows.length <= 1) {
      return {
        available: false,
        rows: rows,
        note:
          'Данных по танку пока нет: его нет в локальном справочнике. ' +
          'Обновите приложение — справочник приходит с новой версией игры; ' +
          'с введённым ключом детали подтянутся из энциклопедии.',
      };
    }
    return {
      available: true,
      rows: rows,
      note: s
        ? 'Базовые значения без экипажа, оборудования и пайка — в бою цифры выше.'
        : 'Значения из энциклопедии, стандартная комплектация.',
    };
  }

  // Совет по оборудованию: P1Features.equipmentAdvice ждёт класс
  // танка строкой и отдаёт {advice:[...]} — рендерер раньше передавал
  // объект ТТХ и читал несуществующий .text (совет всегда был про СТ).
  function equipmentAdviceText(p1, tankType, tier) {
    if (!p1 || typeof p1.equipmentAdvice !== 'function' || !tankType) return '';
    const adv = p1.equipmentAdvice(tankType, tier);
    const list = adv && Array.isArray(adv.advice) ? adv.advice : [];
    return list.join(' ');
  }

  return {
    coverage: coverage,
    localProfile: localProfile,
    mergeProfile: mergeProfile,
    shouldCacheProfile: shouldCacheProfile,
    directoryRows: directoryRows,
    tankopediaRows: tankopediaRows,
    equipmentAdviceText: equipmentAdviceText,
  };
});
