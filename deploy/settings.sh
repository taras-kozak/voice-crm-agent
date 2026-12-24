#!/usr/bin/env bash
# Prints the server's .env from the environment, for remote-deploy.sh to read. Each value is in
# single quotes, so Compose takes it as it is; an unset one is left out. The last line tells the
# machine that everything arrived. A value that cannot be used fails the script: the caller
# must keep the output until it ends well, and only then send it.
set -euo pipefail

# Browsers write a page's origin in lowercase and the server compares it exactly: with any other
# spelling the deploy would succeed and every call would be refused.
if [[ ! "${DEMO_HOST:-}" =~ ^[a-z0-9.-]+$ ]]; then
  echo "::error::DEMO_HOST must be a bare host name in lowercase." >&2
  exit 1
fi

for name in DEMO_HOST GEMINI_API_KEY AGENT_MODEL AGENT_REASONING TRANSCRIBE_MODEL VIDEO_URL DAILY_TOKEN_BUDGET; do
  value="${!name:-}"
  case "$value" in
    "") continue ;;
    *"'"* | *$'\n'* | *\\)
      echo "::error::$name holds a quote or a line break, or ends in a backslash." >&2
      exit 1
      ;;
  esac
  printf "%s='%s'\n" "$name" "$value"
done
echo "# end of settings"
