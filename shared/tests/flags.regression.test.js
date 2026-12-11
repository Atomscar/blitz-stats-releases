// Регрессия: флаги наций.
// История: на 18×12px флаги СССР и Китая сливались — у обоих была звезда
// слева вверху (скриншот 10.12.2026). С 2.1.10.22/23: у СССР звезда
// КРУПНАЯ и ПО ЦЕНТРУ сверху, под ней серп и молот по центру; у Китая —
// звезда МЕЛКАЯ в левом верхнем углу + 4 точки-звезды. Нация — из одного
// источника: энциклопедия Wargaming первична, резервная таблица меты —
// только fallback, когда энциклопедия танк не знает (раньше резервная
// база опрашивалась ДО энциклопедии и могла перебить её).
// «other» — Сборная нация: тёмное поле, золотая сетка 3×3 и щит с молнией.
import { describe, expect, it } from 'vitest';
import C from '../blitz-core.js';

describe('БАГ флаги: СССР ≠ Китай', () => {
  it('SVG СССР и Китая — разные строки', () => {
    expect(C.nationFlagSvg('ussr')).not.toBe(C.nationFlagSvg('china'));
  });

  it('СССР: красное поле, КРУПНАЯ звезда ПО ЦЕНТРУ сверху (x=9) + серп и молот', () => {
    const svg = C.nationFlagSvg('ussr');
    expect(svg).toContain('fill="#d43d2a"'); // красное поле
    expect(svg).toContain('points="9,0.2'); // звезда по центру сверху
    expect(svg).toContain('M6.6,10.9'); // серп
    expect(svg).toContain('stroke="#ffd700"'); // молот
    expect(svg).toContain('<title>СССР</title>');
  });

  it('Китай: красное поле, МЕЛКАЯ звезда в левом верхнем углу + 4 точки', () => {
    const svg = C.nationFlagSvg('china');
    expect(svg).toContain('fill="#de2910"'); // другое красное поле
    expect(svg).toContain('points="3.2,1'); // мелкая звезда слева вверху
    expect(svg).toContain('cx="10" cy="2.3"'); // точки-звезды
    expect(svg).toContain('cx="11.8" cy="4"');
    expect(svg).toContain('cx="11" cy="6.2"');
    expect(svg).toContain('cx="8.8" cy="7.5"');
    expect(svg).toContain('<title>Китай</title>');
  });

  it('у СССР нет четырёх точек Китая, у Китая нет серпа и молота', () => {
    expect(C.nationFlagSvg('ussr')).not.toContain('cx="10" cy="2.3"');
    expect(C.nationFlagSvg('china')).not.toContain('M6.6,10.9');
  });
});

describe('БАГ флаги: Сборная нация (other)', () => {
  it('other — «Сборная»: тёмное поле, золотая сетка, щит с молнией', () => {
    const svg = C.nationFlagSvg('other');
    expect(svg).toContain('<title>Сборная</title>');
    expect(svg).toContain('fill="#292b2f"');
    expect(svg).toContain('stroke="#fbb814"');
    expect(svg).toContain('M 9 1.71'); // щит
    expect(svg).toContain('M 9.83 3.69'); // молния
  });

  it('NATION_NAMES: ussr=СССР, china=Китай, other=Сборная', () => {
    expect(C.NATION_NAMES.ussr).toBe('СССР');
    expect(C.NATION_NAMES.china).toBe('Китай');
    expect(C.NATION_NAMES.other).toBe('Сборная');
  });
});

describe('БАГ флаги: все нации из одного источника', () => {
  it('все 13 наций дают разный SVG (нет двух одинаковых флагов)', () => {
    const nations = Object.keys(C.NATION_NAMES);
    expect(nations).toHaveLength(13);
    const svgs = nations.map((n) => C.nationFlagSvg(n));
    expect(new Set(svgs).size).toBe(13);
  });

  it('каждый флаг — валидный SVG 18×12 с названием нации в title', () => {
    for (const [nation, name] of Object.entries(C.NATION_NAMES)) {
      const svg = C.nationFlagSvg(nation);
      expect(svg.startsWith('<svg class="tank-flag" viewBox="0 0 18 12"')).toBe(true);
      expect(svg).toContain('<title>' + name + '</title>');
      expect(svg.endsWith('</svg>')).toBe(true);
    }
  });

  it('неизвестная нация — «?» на сером, а не пустое место и не чужой флаг', () => {
    const svg = C.nationFlagSvg('atlantis');
    expect(svg).toContain('fill="#5a6b7d"');
    expect(svg).toContain('>?</text>');
    expect(svg).not.toBe(C.nationFlagSvg('ussr'));
    expect(svg).not.toBe(C.nationFlagSvg('china'));
    // null/'' — то же тело «?» (title пустой: имя нации неизвестно)
    for (const v of [null, '', undefined]) {
      expect(C.nationFlagSvg(v)).toContain('>?</text>');
      expect(C.nationFlagSvg(v)).toContain('fill="#5a6b7d"');
    }
  });

  it('resolveTankNation: энциклопедия первична, fallback — только когда её нет', () => {
    expect(C.resolveTankNation('ussr', 'china')).toBe('ussr'); // резервная база НЕ перебивает энциклопедию
    expect(C.resolveTankNation('china', 'ussr')).toBe('china');
    expect(C.resolveTankNation(null, 'china')).toBe('china');
    expect(C.resolveTankNation(undefined, 'china')).toBe('china');
    expect(C.resolveTankNation('', 'china')).toBe('china');
    expect(C.resolveTankNation('   ', 'china')).toBe('china');
    expect(C.resolveTankNation(null, null)).toBe('');
    expect(C.resolveTankNation(null, undefined)).toBe('');
  });
});
