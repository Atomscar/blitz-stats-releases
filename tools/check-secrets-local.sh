#!/usr/bin/env sh
# check-secrets-local.sh — прокси-скан секретов по staged diff, когда
# gitleaks локально не установлен. НЕ заменяет gitleaks в CI (security.yml),
# но коммит с явным секретом не пропускает молча.
set -eu
cd "$(git rev-parse --show-toplevel)"
# Исключаем сам скрипт и конфиги сканеров: в них паттерны, а не секреты.
DIFF="$(git diff --cached -U0 -- . ':(exclude)tools/check-secrets-local.sh' ':(exclude).gitleaks.toml' ':(exclude).gitleaksignore' | grep -E '^\+' | grep -vE '^\+\+\+' || true)"
[ -z "$DIFF" ] && exit 0
PATTERNS='BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|(api[_-]?key|secret|token|password)[[:space:]]*[:=][[:space:]]*["'"'"'][A-Za-z0-9_./+-]{20,}["'"'"']'
if printf '%s\n' "$DIFF" | grep -Eq "$PATTERNS"; then
  echo "check-secrets-local: в staged diff похоже на секрет — коммит остановлен." >&2
  echo "Проверьте diff; настоящий гейт — gitleaks в CI (security.yml)." >&2
  exit 1
fi
exit 0
