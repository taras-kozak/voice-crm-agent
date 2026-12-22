#!/usr/bin/env bash
# Prints the server's .env from the environment, for remote-deploy.sh to read. Each value is in
# single quotes, so Compose takes it as it is; an unset one is left out. The last line tells the
# machine that everything arrived. A value that cannot be quoted fails the script: the caller
# must keep the output until it ends well, and only then send it.
set -euo pipefail

for name in ACCESS_CODE DEMO_HOST ANTHROPIC_API_KEY VIDEO_URL DAILY_TOKEN_BUDGET; do
  value="${!name:-}"
  case "$value" in
    "") continue ;;
    *"'"* | *$'\n'*)
      echo "::error::$name holds a quote or a line break." >&2
      exit 1
      ;;
  esac
  printf "%s='%s'\n" "$name" "$value"
done
echo "# end of settings"
