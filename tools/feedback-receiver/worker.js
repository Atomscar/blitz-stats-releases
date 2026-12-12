// Приёмник обратной связи и голосования (п.73) — СКЕЛЕТ, не задеплоен.
// Деплой и D1 — отдельным решением владельца. Клиент уже шлёт форму
// через существующий диагностический канал; этот воркер — целевой
// приёмник с голосованием на D1 (таблица votes, один голос на хэш ПК).

const KINDS = ['bug', 'idea', 'vote', 'other'];
const VOTES = ['widget', 'stats', 'quests', 'ai', 'site'];
function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' },
  });
}
async function handle(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/health' && request.method === 'GET')
    return json({ ok: true, service: 'blitz-feedback' });
  if (url.pathname === '/feedback' && request.method === 'POST') {
    let body;
    try {
      body = await request.json();
    } catch (_e) {
      return json({ ok: false, error: 'bad_json' }, 400);
    }
    if (!KINDS.includes(body.kind)) return json({ ok: false, error: 'bad_kind' }, 400);
    const text = typeof body.text === 'string' ? body.text.slice(0, 2000) : '';
    if (body.kind === 'vote' && !VOTES.includes(body.vote))
      return json({ ok: false, error: 'bad_vote' }, 400);
    if (body.kind !== 'vote' && text.trim().length < 3)
      return json({ ok: false, error: 'empty' }, 400);
    if (!env?.DB) return json({ ok: false, error: 'not_configured' }, 503);
    await env.DB.prepare(
      'INSERT INTO feedback (kind, vote, text, app_version, created_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(
        body.kind,
        body.vote || null,
        text,
        String(body.appVersion || '').slice(0, 32),
        new Date().toISOString(),
      )
      .run();
    return json({ ok: true });
  }
  if (url.pathname === '/votes' && request.method === 'GET') {
    if (!env?.DB) return json({ ok: false, error: 'not_configured' }, 503);
    const rows = await env.DB.prepare(
      "SELECT vote, COUNT(*) AS n FROM feedback WHERE kind='vote' GROUP BY vote",
    ).all();
    return json({ ok: true, votes: rows.results || [] });
  }
  return json({ ok: false, error: 'not_found' }, 404);
}
export default { fetch: handle };
export { handle };
