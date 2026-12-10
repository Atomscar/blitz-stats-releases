// Регрессия: ретраи 1/4/16 с и различие причин ошибки.
// История (2.1.10.23): при ошибке сети/сервера запрос к Wargaming
// повторяется с задержками 1 с, 4 с, 16 с (только ручное обновление;
// автообновление не плодит долгие ретраи). Ошибка в UI различается:
// «нет сети» / «API Wargaming недоступен» / «ключ неверный или отозван»,
// а не одно общее «не удалось обновить». После неудачного обновления —
// баннер «Показаны данные от HH:MM» с причиной.
import { describe, expect, it } from 'vitest';
import C from '../blitz-core.js';

describe('БАГ ретраи: задержки 1/4/16 с', () => {
  it('RETRY_DELAYS = [1000, 4000, 16000]', () => {
    expect(C.RETRY_DELAYS).toEqual([1000, 4000, 16000]);
  });

  it('успех с первой попытки — без ожиданий, один вызов', async () => {
    const waits = [];
    let calls = 0;
    const r = await C.fetchJsonRetry(
      async () => {
        calls++;
        return '{"ok":1}';
      },
      'https://x',
      1000,
      async (ms) => {
        waits.push(ms);
      },
    );
    expect(r).toBe('{"ok":1}');
    expect(calls).toBe(1);
    expect(waits).toEqual([]);
  });

  it('два сбоя сети, потом успех — ожидания [1000, 4000], три вызова', async () => {
    const waits = [];
    let calls = 0;
    const r = await C.fetchJsonRetry(
      async () => {
        calls++;
        if (calls <= 2) throw new Error('Failed to fetch');
        return 'ok';
      },
      'https://x',
      1000,
      async (ms) => {
        waits.push(ms);
      },
    );
    expect(r).toBe('ok');
    expect(calls).toBe(3);
    expect(waits).toEqual([1000, 4000]);
  });

  it('сеть лежит всегда — 4 попытки, ожидания [1000, 4000, 16000], потом throw', async () => {
    const waits = [];
    let calls = 0;
    await expect(
      C.fetchJsonRetry(
        async () => {
          calls++;
          throw new Error('Failed to fetch');
        },
        'https://x',
        1000,
        async (ms) => {
          waits.push(ms);
        },
      ),
    ).rejects.toThrow('Failed to fetch');
    expect(calls).toBe(4);
    expect(waits).toEqual([1000, 4000, 16000]);
  });

  it('HTTP 500/502/503/504 — ретраятся, как api-down', async () => {
    for (const code of [500, 502, 503, 504]) {
      const waits = [];
      let calls = 0;
      const r = await C.fetchJsonRetry(
        async () => {
          calls++;
          if (calls === 1) throw new Error('HTTP ' + code);
          return 'ok';
        },
        'https://x',
        1000,
        async (ms) => {
          waits.push(ms);
        },
      );
      expect(r).toBe('ok');
      expect(calls).toBe(2);
      expect(waits).toEqual([1000]);
    }
  });

  it('таймаут (AbortError) — ретраится, как offline', async () => {
    const waits = [];
    let calls = 0;
    const r = await C.fetchJsonRetry(
      async () => {
        calls++;
        if (calls === 1) {
          const e = new Error('The operation was aborted');
          e.name = 'AbortError';
          throw e;
        }
        return 'ok';
      },
      'https://x',
      1000,
      async (ms) => {
        waits.push(ms);
      },
    );
    expect(r).toBe('ok');
    expect(calls).toBe(2);
    expect(waits).toEqual([1000]);
  });
});

describe('БАГ ретраи: неверный ключ и прочие ошибки API НЕ ретраятся', () => {
  it('bad-key — один вызов, без ожиданий (ретраить бессмысленно)', async () => {
    const waits = [];
    let calls = 0;
    await expect(
      C.fetchJsonRetry(
        async () => {
          calls++;
          throw new Error('Ключ Wargaming API неверный или отозван — проверьте ключ в настройках');
        },
        'https://x',
        1000,
        async (ms) => {
          waits.push(ms);
        },
      ),
    ).rejects.toThrow('неверный или отозван');
    expect(calls).toBe(1);
    expect(waits).toEqual([]);
  });

  it('HTTP 404 / 400 — один вызов, без ожиданий', async () => {
    for (const code of [404, 400, 401, 403]) {
      const waits = [];
      let calls = 0;
      await expect(
        C.fetchJsonRetry(
          async () => {
            calls++;
            throw new Error('HTTP ' + code);
          },
          'https://x',
          1000,
          async (ms) => {
            waits.push(ms);
          },
        ),
      ).rejects.toThrow('HTTP ' + code);
      expect(calls).toBe(1);
      expect(waits).toEqual([]);
    }
  });
});

describe('БАГ ретраи: различие причин ошибки', () => {
  it.each([
    [new Error('Failed to fetch'), 'offline'],
    [new Error('NetworkError'), 'offline'],
    [Object.assign(new Error('aborted'), { name: 'AbortError' }), 'offline'],
    [new Error('HTTP 500'), 'api-down'],
    [new Error('HTTP 502 Bad Gateway'), 'api-down'],
    [new Error('HTTP 503'), 'api-down'],
    [new Error('HTTP 504'), 'api-down'],
    [new Error('HTTP 404'), 'api-error'],
    [new Error('HTTP 400'), 'api-error'],
    [new Error('HTTP 407'), 'api-error'],
    [new Error('Ключ неверный или отозван'), 'bad-key'],
    [new Error('ключ НЕВЕРНЫЙ ИЛИ ОТОЗВАН'), 'bad-key'],
    [null, 'offline'],
    [undefined, 'offline'],
    [{}, 'offline'],
  ])('classifyFetchError(%s) → %s', (e, expected) => {
    expect(C.classifyFetchError(e)).toBe(expected);
  });

  it('bad-key проверяется раньше api-down/api-error', () => {
    expect(C.classifyFetchError(new Error('HTTP 500 неверный или отозван'))).toBe('bad-key');
  });

  it('fetchErrorMessage: четыре разных текста, а не одно «не удалось обновить»', () => {
    expect(C.fetchErrorMessage('offline')).toContain('Нет сети');
    expect(C.fetchErrorMessage('api-down')).toContain('Wargaming API временно недоступен');
    expect(C.fetchErrorMessage('bad-key')).toContain('неверный или отозван');
    expect(C.fetchErrorMessage('api-error')).toContain('Не удалось связаться');
    expect(
      new Set(['offline', 'api-down', 'bad-key', 'api-error'].map((k) => C.fetchErrorMessage(k)))
        .size,
    ).toBe(4);
  });

  it('staleDataBanner: «Показаны данные от HH:MM» после неудачного обновления', () => {
    expect(C.staleDataBanner(new Date(2026, 11, 10, 9, 5))).toBe('Показаны данные от 09:05');
    expect(C.staleDataBanner(new Date(2026, 11, 10, 0, 0))).toBe('Показаны данные от 00:00');
    expect(C.staleDataBanner(new Date(2026, 11, 10, 23, 59))).toBe('Показаны данные от 23:59');
    expect(C.staleDataBanner('2026-12-10T09:05:00.000Z')).toMatch(
      /^Показаны данные от \d{2}:\d{2}$/,
    );
  });

  it('staleDataBanner: нет времени последнего обновления — пусто, а не «00:00»', () => {
    expect(C.staleDataBanner(null)).toBe('');
    expect(C.staleDataBanner(undefined)).toBe('');
    expect(C.staleDataBanner('')).toBe('');
    expect(C.staleDataBanner('мусор')).toBe('');
  });
});
