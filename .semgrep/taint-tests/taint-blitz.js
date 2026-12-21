// Тесты taint-правил .semgrep/taint-blitz.yml (ПСЕК2, intrafile):
// ruleid = должно ловиться, ok = чисто. Аннотации те же 6 правил,
// что у taint-interfile.js (interfile-вариант тех же правил).
function badLog(cfg) {
  // ruleid: blitz-taint-wg-key-to-log
  console.log(cfg.apiKey);
}
function goodLog(cfg) {
  // ok: blitz-taint-wg-key-to-log
  console.log(Boolean(cfg.apiKey));
}
function badHtml(el, player) {
  // ruleid: blitz-taint-nickname-to-innerhtml
  el.innerHTML = player.nickname;
}
function goodHtml(el, player) {
  // ok: blitz-taint-nickname-to-innerhtml
  el.innerHTML = esc(player.nickname);
}
function goodHtmlEscHtml(el, player) {
  // ok: blitz-taint-nickname-to-innerhtml
  el.innerHTML = escHtml(player.nickname);
}
function badReplay(meta) {
  // ruleid: blitz-taint-replay-path-to-fs
  return fs.readFile(meta.replayPath, "utf8");
}
function goodReplay(meta) {
  // ok: blitz-taint-replay-path-to-fs
  return fs.readFile(safeJoin(meta.replayPath), "utf8");
}
function badUpdate(info) {
  // ruleid: blitz-taint-update-url-to-open
  return shell.openExternal(info.downloadUrl);
}
function goodUpdate(info) {
  // ok: blitz-taint-update-url-to-open
  return shell.openExternal(assertTrustedUpdateUrl(info.downloadUrl));
}

function badIpc(event) {
  // ruleid: blitz-taint-ipc-to-shell
  return spawn(event.sender);
}
function goodIpc(event) {
  // ok: blitz-taint-ipc-to-shell
  return spawn(assertAllowedCommand(event.sender));
}
function badSecret(env) {
  // ruleid: blitz-taint-secret-to-response
  return Response.json(env.API_SECRET);
}
function goodSecret(env) {
  // ok: blitz-taint-secret-to-response
  return Response.json(Boolean(env.API_SECRET));
}
