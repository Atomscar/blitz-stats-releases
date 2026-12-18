# Откат OTA-канала (runbook) — #91

Канал OTA — это файлы в ветке `main` репозитория
`Atomscar/blitz-stats-releases`:

| Файл | Что это |
| --- | --- |
| `latest.yml` | Текущий канал: версия, `files[].url` (ПОЛНЫЙ URL ассета релиза), `sha512`, `size`, `releaseDate`, опционально `stagingPercentage` |
| `latest-linux.yml` / `latest-mac.yml` / `beta-linux.yml` / `beta-mac.yml` | Archived-заглушки ровно `archived: true` без payload (Ф57-K): Linux/macOS-сборки нет, копия Windows `latest.yml` с Setup.exe в не-Windows канале запрещена; приложение на не-Windows канал не запрашивает (`otaPlatformGate`) |
| `latest.yml.sig` | Подпись Ed25519 байтов `latest.yml` (base64), если канал подписан; создаётся `src/tools/sign-latest-yml.js` из секрета `BLITZ_CHANNEL_SIGNING_KEY` |
| `latest-linux.yml.sig` (+ `.sig` остальных заглушек) | Подпись Ed25519 байтов заглушки (base64) тем же ключом канала; verify-release проверяет её вшитым публичным ключом |
| `beta.yml` / `beta.yml.sig` (+ `beta-linux.yml` / `beta-mac.yml` с `.sig`) | Бета-канал (если выпускается): те же правила подписи, что и у stable; пока сборка бета-файлы не производит |
| `channel-archive/latest-X.Y.Z.yml` | Архив предыдущих версий канала (R-OTA-03). Создаётся автоматически job'ом `publish-channel` в `build-release.yml` при каждой публикации канала |

Предыдущие версии канала живут в ДВУХ местах (брать ту, что новее по времени):

1. `channel-archive/latest-X.Y.Z.yml` в `main` — архивная копия того, что было опубликовано как канал версии X.Y.Z.
2. GitHub Release `vX.Y.Z` — ассеты релиза поименно (`BlitzStats-Setup-X.Y.Z.exe`, `.exe.blockmap`, `BlitzStats-Portable-X.Y.Z.exe`, `BlitzStats-Repair-X.Y.Z.zip`) никуда не деваются; `latest.yml` для версии можно перегенерировать из релиза, если архивной копии нет. СНАЧАЛА скачать Setup exe локально (со страницы релиза `vX.Y.Z` или `gh release download vX.Y.Z -p 'BlitzStats-Setup-*.exe'`), и только потом запускать генерацию: `node src/tools/make-latest-yml.js --installer ./BlitzStats-Setup-X.Y.Z.exe --url <полный URL ассета релиза> --out latest.yml` — скрипту нужен ЛОКАЛЬНЫЙ файл установщика (`--installer`), он считает из него sha512/size и построит blockmap; без скачанного exe генерация невозможна.

## Правило fix-forward (обязательно)

**Номера версий никогда не понижаются.** Откат — это публикация
ИСПРАВЛЕННОЙ версии с номером ВЫШЕ сломанной (например, сломалась
2.2.6 → чиним и выпускаем 2.2.7), а не возврат канала на 2.2.5.
Исключение — только аварийный откат канала по процедуре ниже, и он
тоже НЕ понижает версию приложения: он возвращает канал на предыдущий
`latest.yml`, чтобы новые пользователи не получали сломанную версию,
а уже обновившиеся ждут fix-forward релиз с номером выше.

**Ренумерация 1.0.0 — особый случай.** Переход на 1.0.0 после 2.2.x —
это понижение номера версии, поэтому он ставится пользователями
ВРУЧНУЮ один раз (скачивание Setup с GitHub) и НИКОГДА не идёт
через OTA-канал как обновление: electron-updater не даунгрейдит,
а guard в `publish-channel` отклонит такой `latest.yml`
(см. ниже). Подробности — `docs/RENUMBER-1.0.0-PLAN.md`.

## Аварийный откат канала — одна команда

Откат нужен, когда опубликованная версия канала сломана
(например, зелёный smoke оказался ложным, установщик не ставится),
и надо мгновенно вернуть канал на предыдущую версию.

```bash
set -euo pipefail  # ЛЮБАЯ ошибка ниже останавливает скрипт ДО коммита:
                   # сломанный канал нельзя «откатить» молча (см. D1).

# 1. Убедиться, что мы на main и он свежий:
git checkout main && git pull origin main

# 2. Узнать текущую (сломанную) и предыдущую версии канала:
# grep здесь — только информационный: отсутствие строки version: не
# должно ронять скрипт голым exit 1 от grep под set -e до настоящих
# проверок шага 3 (они ниже и дадут внятную ошибку).
grep '^version:' latest.yml || echo "ПРЕДУПРЕЖДЕНИЕ: в latest.yml нет строки 'version:' — проверьте канал вручную, прежде чем продолжать откат"
ls channel-archive/ || echo "каталог channel-archive/ пока не создан — см. примечание к шагу 3"

# 3. Откатить канал на предыдущую версию X.Y.Z (пример: 2.2.5):
PREV=2.2.5
# ВАЖНО: channel-archive/ НЕ существует, пока publish-channel ни разу
# не опубликовал канал — архив создаётся будущим CI-прогоном
# (.github/workflows/build-release.yml:712-715, при каждой публикации
# канала). Если архивного файла нет — это НЕ откат: проверки ниже
# останавливают скрипт ДО переподписи и коммита, ничего не меняется.
# Тогда откатывайтесь fallback'ом из релиза (см. раздел «Предыдущие
# версии канала» выше: сначала скачать Setup exe, потом
# make-latest-yml.js), а не этим скриптом.
ARCHIVE="channel-archive/latest-$PREV.yml"
[ -f "$ARCHIVE" ] || { echo "ОШИБКА: $ARCHIVE не найден — откат невозможен, ничего не меняем" >&2; exit 1; }
# Проверка версии ЕЩЁ ДО копирования: архив с чужой версией не должен
# даже коснуться latest.yml в рабочем дереве.
ARCHIVE_VER="$(grep '^version:' "$ARCHIVE" | awk '{print $2}' || true)"
[ "$ARCHIVE_VER" = "$PREV" ] || { echo "ОШИБКА: $ARCHIVE имеет версию '$ARCHIVE_VER', ожидалось '$PREV' — откат прерван, ничего не меняем" >&2; exit 1; }
cp "$ARCHIVE" latest.yml
# Проверка, что скопировался именно канал версии $PREV, а не что-то другое:
ACTUAL="$(grep '^version:' latest.yml | awk '{print $2}' || true)"
[ "$ACTUAL" = "$PREV" ] || { echo "ОШИБКА: после копирования latest.yml имеет версию '$ACTUAL', ожидалось '$PREV' — откат прерван, ничего не коммитим" >&2; exit 1; }
for STUB in latest-linux.yml latest-mac.yml beta-linux.yml beta-mac.yml; do printf 'archived: true\n' > "$STUB"; done
# Если канал подписан — переподписать КАЖДЫЙ канальный файл (старая .sig
# от сломанной версии рядом с откаченным yml ХУЖЕ, чем её отсутствие:
# приложение с проверкой отвергнет канал целиком). Не-Windows каналы —
# archived-заглушки без payload (Ф57-K), каждая подписывается тем же
# ключом отдельным .sig рядом:
if [ -n "${BLITZ_CHANNEL_SIGNING_KEY:-}" ]; then
  node src/tools/sign-latest-yml.js --latest-yml latest.yml --out latest.yml.sig
  node src/tools/sign-latest-yml.js --latest-yml latest-linux.yml --out latest-linux.yml.sig
  for YML in beta.yml beta-linux.yml beta-mac.yml latest-mac.yml; do
    [ -f "$YML" ] || continue
    node src/tools/sign-latest-yml.js --latest-yml "$YML" --out "$YML.sig"
  done
elif [ -f latest.yml.sig ] || [ -f latest-linux.yml.sig ]; then
  # -f обязателен: git rm без -f отказывается удалять файл с локальными
  # изменениями, а они реалистичны — любой локальный запуск
  # sign-latest-yml.js переписывает .sig без коммита (как и предыдущая
  # неудачная попытка отката). Без -f fallback rm -f удалил бы файл из
  # дерева, но удаление НЕ попало бы в индекс — и коммит ниже оставил бы
  # СТАРУЮ .sig сломанной версии рядом с откаченным latest.yml, а
  # приложение отвергло бы весь канал (src/main.js:5387-5389).
  # git rm -qf и удаляет файл, и СТАВИТ удаление в индекс, так что
  # в коммите .sig нет (проверено симуляциями с локально и staged
  # изменённой .sig); fallback rm -f покрывает только untracked-файл.
  for SIG in latest.yml.sig latest-linux.yml.sig beta.yml.sig beta-linux.yml.sig beta-mac.yml.sig latest-mac.yml.sig; do
    git rm -qf "$SIG" 2>/dev/null || rm -f "$SIG"
  done
fi
git add latest.yml latest-linux.yml latest-mac.yml beta-linux.yml beta-mac.yml
for SIG in latest.yml.sig latest-linux.yml.sig beta.yml.sig beta-linux.yml.sig beta-mac.yml.sig latest-mac.yml.sig; do
  if [ -f "$SIG" ]; then git add "$SIG"; fi
done
git commit -m "chore: rollback channel to $PREV"
git push origin main
```

Что происходит после этого:

- Пользователи, которые ещё НЕ обновились, снова видят версию
  `$PREV` как последнюю и не получают сломанную версию.
- Пользователи, которые УЖЕ обновились на сломанную версию, отката
  НЕ получат (electron-updater не даунгрейдит) — для них нужен
  fix-forward релиз с номером выше сломанной версии. Это нормально
  и ожидаемо: откат канала — это остановка распространения, а не
  лечение уже обновившихся.
- Сломанный релиз на GitHub помечается `pre-release`
  (`gh release edit v<BROKEN> --prerelease`), чтобы его нельзя
  было скачать вручную как стабильный.

### Подпись при откате: откуда брать PEM (D5)

Приватный PEM Ed25519 живёт ТОЛЬКО как repo secret
`BLITZ_CHANNEL_SIGNING_KEY` (репозиторий → Settings → Secrets and
variables → Actions) — на машине оператора его нет и быть не должно:
`src/tools/sign-latest-yml.js` читает ключ только из переменной
окружения `BLITZ_CHANNEL_SIGNING_KEY` (см. шапку скрипта) и никогда
из файла в репозитории. Локально подписать откаченный `latest.yml`
можно, только если оператор сам выгрузил секрет в эту переменную
окружения (например, из заранее сохранённой копии PEM вне
репозитория — `BLITZ_CHANNEL_SIGNING_KEY="$(cat channel-signing-key.pem)"`).

Если ключа нет — это НЕ ошибка и НЕ повод останавливать откат:
срабатывает fallback `git rm -qf latest.yml.sig`, и канал публикуется
без подписи. Это ожидаемый путь: приложение при отсутствующем
`latest.yml.sig` пропускает проверку подписи (`src/main.js:5393`,
«проверка подписи пропущена») и обновляется как обычно. Главное —
не оставлять рядом с откаченным `latest.yml` СТАРУЮ `.sig` от
сломанной версии: её приложение отвергнет целиком. При следующей
публикации через CI подпись появится автоматически, если секрет
настроен (`build-release.yml`, шаг подписи).

## Guard против случайного даунгрейда (R-OTA-03)

Job `publish-channel` в `.github/workflows/build-release.yml`
перед коммитом `latest.yml` сверяет версию нового канала с версией
текущего канала в `main`:

- новая версия НИЖЕ текущей → job ПАДАЕТ, канал не публикуется;
- обход — только явный флаг при ручном запуске workflow:
  `workflow_dispatch` → `allow_rollback: true`
  (для аварийного отката по процедуре выше, когда откат делается
  через CI, а не локальным коммитом). Флаг НЕ ставится по
  умолчанию и НЕ работает для запусков по тегу.

## Поэтапный rollout (R-OTA-02, stagingPercentage)

`electron-updater` поддерживает поле `stagingPercentage` в
`latest.yml`: обновление предлагается только этому проценту
пользователей (остальные остаются на текущей версии).

Процедура:

1. Собрать канал с `--staging 10`:
   `node src/tools/make-latest-yml.js --installer … --url … --out latest.yml --staging 10`
   (в CI этот параметр пока НЕ пробрасывается — rollout делается
   локальной регенерацией `latest.yml` из того же установщика
   и коммитом в `main` вручную, либо добавлением параметра
   в шаг `blockmap + latest.yml` перед релизом).
2. Сутки наблюдения: жалобы, ошибки обновления, метрики.
   Проблемы → откат канала по процедуре выше.
3. Поднять до 50%: перегенерировать `latest.yml` с
   `--staging 50`, подписать заново (`latest.yml.sig`
   зависит от байтов `latest.yml` — после ЛЮБОГО изменения
   `latest.yml` подпись пересоздаётся), коммит в `main`.
4. Снять поле совсем (перегенерировать без `--staging`) —
   это и есть 100%: обновление предлагается всем.

Замечание: `stagingPercentage` — это поле канала, а не
установщика: один и тот же `BlitzStats-Setup-X.Y.Z.exe`
и тот же `.blockmap` подходят для всех этапов; меняется
только `latest.yml` (+ его подпись).
