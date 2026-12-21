#!/usr/bin/env bash
# The only program the deploy key may run on the machine: setup-machine.sh installs it as the
# key's forced command. What the workflow asks for arrives in SSH_ORIGINAL_COMMAND:
#
#   source <commit>   standard input: a tar.gz of the repository at that commit
#   start             standard input: the server's .env
#
# Secrets come on standard input only, so they are in no process list and no log.
set -euo pipefail
umask 077

app="$HOME/voice-crm-agent"
read -r verb argument <<<"${SSH_ORIGINAL_COMMAND:-}"

case "$verb" in
  source)
    if [[ ! "$argument" =~ ^[0-9a-f]{40}$ ]]; then
      echo "source needs a full commit id" >&2
      exit 2
    fi
    next="$(mktemp -d "$HOME/release.XXXXXX")"
    tar --extract --gzip --no-same-owner --directory "$next"
    if [[ -f "$app/.env" ]]; then
      cp -p "$app/.env" "$next/.env"
    fi
    rm -rf "$app.previous"
    if [[ -d "$app" ]]; then
      mv "$app" "$app.previous"
    fi
    mv "$next" "$app"
    echo "$argument" >"$app/DEPLOYED_COMMIT"
    echo "Unpacked $argument."
    ;;
  start)
    if [[ ! -d "$app" ]]; then
      echo "Nothing is unpacked yet: send the sources first." >&2
      exit 2
    fi
    cat >"$app/.env.next"
    mv "$app/.env.next" "$app/.env"
    cd "$app"
    # --wait fails the deploy when the server does not become healthy.
    docker compose up --detach --build --remove-orphans --wait --wait-timeout 300
    docker image prune --force >/dev/null
    docker builder prune --force --filter until=168h >/dev/null
    echo "Running $(cat DEPLOYED_COMMIT)."
    ;;
  *)
    echo "This key deploys the demo and does nothing else." >&2
    exit 2
    ;;
esac
