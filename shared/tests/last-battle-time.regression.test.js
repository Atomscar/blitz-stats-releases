// Регрессия: лёгкий предзапрос last_battle_time (2.1.10.23 / 2.2.4).
// История: раньше каждый опрос тянул полный account/info (+ tanks/stats
// в отслеживании), даже если боёв не было. Теперь сначала один маленький
// запрос: время последнего боя не изменилось — полный запрос пропускается
// («новых боёв нет»), изменилось или неизвестно — идёт полный.
// Fail-open: неизвестное значение с любой стороны — НЕ пропуск, лучше
// лишний полный запрос, чем пропущенный бой.
import { describe, expect, it } from 'vitest';
import C from '../blitz-core.js';

describe('БАГ last_battle_time: не изменился → тяжёлый запрос пропускается', () => {
  it('совпал → skip', () => {
    expect(C.shouldSkipHeavyRefresh(1700000000, 1700000000)).toBe(true);
    expect(C.refreshDecision(1700000000, 1700000000)).toEqual({
      action: 'skip',
      reason: 'no-new-battles',
    });
  });

  it('изменился (сыгран новый бой) → full', () => {
    expect(C.shouldSkipHeavyRefresh(1700000000, 1700000100)).toBe(false);
    expect(C.refreshDecision(1700000000, 1700000100)).toEqual({
      action: 'full',
      reason: 'new-battle',
    });
  });

  it('первый заход (сохранённого значения нет) → full', () => {
    expect(C.shouldSkipHeavyRefresh(null, 1700000000)).toBe(false);
    expect(C.shouldSkipHeavyRefresh(undefined, 1700000000)).toBe(false);
    expect(C.refreshDecision(null, 1700000000)).toEqual({ action: 'full', reason: 'first-run' });
    expect(C.refreshDecision(undefined, 1700000000)).toEqual({
      action: 'full',
      reason: 'first-run',
    });
  });

  it('лёгкий запрос не удался (null) → full, а не skip (fail-open)', () => {
    expect(C.shouldSkipHeavyRefresh(1700000000, null)).toBe(false);
    expect(C.shouldSkipHeavyRefresh(1700000000, undefined)).toBe(false);
    expect(C.refreshDecision(1700000000, null)).toEqual({
      action: 'full',
      reason: 'light-check-failed',
    });
  });

  it('нулевые/отрицательные значения — не пропуск', () => {
    expect(C.shouldSkipHeavyRefresh(0, 0)).toBe(false);
    expect(C.shouldSkipHeavyRefresh(-1, -1)).toBe(false);
    expect(C.shouldSkipHeavyRefresh(1700000000, 0)).toBe(false);
  });

  it('строковые значения приводятся к числу', () => {
    expect(
      C.shouldSkipHeavyRefresh(
        /** @type {any} */ ('1700000000'),
        /** @type {any} */ ('1700000000'),
      ),
    ).toBe(true);
    expect(
      C.shouldSkipHeavyRefresh(
        /** @type {any} */ ('1700000000'),
        /** @type {any} */ ('1700000100'),
      ),
    ).toBe(false);
  });
});

describe('БАГ last_battle_time: разбор значения из ответа API', () => {
  it('число секунд — как есть', () => {
    expect(C.parseLastBattleTime({ last_battle_time: 1700000000 })).toBe(1700000000);
  });

  it('строка с числом — приводится', () => {
    expect(C.parseLastBattleTime({ last_battle_time: '1700000000' })).toBe(1700000000);
  });

  it('нет поля / 0 / мусор — null (неизвестен → полный запрос)', () => {
    expect(C.parseLastBattleTime({})).toBeNull();
    expect(C.parseLastBattleTime({ last_battle_time: 0 })).toBeNull();
    expect(C.parseLastBattleTime({ last_battle_time: 'abc' })).toBeNull();
    expect(C.parseLastBattleTime(null)).toBeNull();
    expect(C.parseLastBattleTime(undefined)).toBeNull();
  });
});
