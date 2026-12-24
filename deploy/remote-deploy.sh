#!/usr/bin/env bash
# The only program the deploy key may run on the machine: setup-machine.sh installs it as the
# key's forced command. What the workflow asks for arrives in SSH_ORIGINAL_COMMAND:
#
#   source <commit>   standard input: a tar.gz of the repository at that commit
#   start <commit>    standard input: the server's .env, as deploy/settings.sh prints it
#
# Secrets come on standard input only, so they are in no process list and no log.
#
# How `start` keeps the demo up:
#   1. build the new image and check it, while the running version still answers calls;
#   2. replace the containers and wait until the new server is healthy;
#   3. if it is, keep it as the last release; if not, start the last release again and fail.
#
# Folders in the deploy user's home:
#   voice-crm-agent.next      unpacked, not started yet or not healthy
#   voice-crm-agent           the last release that became healthy
#   voice-crm-agent.previous  the one before it
set -euo pipefail
umask 077

app="$HOME/voice-crm-agent"
next="$app.next"
read -r verb argument <<<"${SSH_ORIGINAL_COMMAND:-}"

case "$verb" in
  source | start)
    if [[ ! "$argument" =~ ^[0-9a-f]{40}$ ]]; then
      echo "$verb needs a full commit id" >&2
      exit 2
    fi
    ;;
  *)
    echo "This key deploys the demo and does nothing else." >&2
    exit 2
    ;;
esac

# A deploy whose connection dropped can still be building here when the next one arrives. Called
# after standard input was read, so that a stalled connection holds up nobody else.
wait_for_other_deploys() {
  exec 9>"$HOME/voice-crm-deploy.lock"
  if ! flock --wait 600 9; then
    echo "Another deploy is still running on the machine." >&2
    exit 1
  fi
}

# Reads the settings and starts Chromium in the new image. A mistyped setting or a browser that
# does not start ends the deploy here, with the running containers untouched.
check_new_image() {
  docker compose run --rm --no-deps -T app node scripts/check-image.ts </dev/null
}

# Replaces the running containers with those of the current folder.
start_containers() {
  # --wait fails when the server does not become healthy.
  docker compose up --detach --remove-orphans --wait --wait-timeout 300 "$@"
}

# Starts the last healthy release again. Its image has to be built once more, because the new one
# took its name; Docker still has every layer of it, so that takes seconds.
bring_back_last_release() {
  if [[ ! -d "$app" ]]; then
    echo "$argument did not start, and there is no earlier release." >&2
    return
  fi
  cd "$app"
  if start_containers --build; then
    echo "$argument did not become healthy. $(<DEPLOYED_COMMIT) runs again." >&2
  else
    echo "$argument did not become healthy, and $(<DEPLOYED_COMMIT) did not start again." >&2
  fi
}

# The new version is healthy: its folder takes the place of the last release.
save_as_last_release() {
  rm -rf "$app.previous"
  if [[ -d "$app" ]]; then
    mv "$app" "$app.previous"
    # A secret deleted on GitHub must not live on here.
    rm -f "$app.previous/.env"
  fi
  mv "$next" "$app"
}

case "$verb" in
  source)
    unpacked="$(mktemp -d "$HOME/release.XXXXXX")"
    trap 'rm -rf "$unpacked"' EXIT
    tar --extract --gzip --no-same-owner --directory "$unpacked"
    echo "$argument" >"$unpacked/DEPLOYED_COMMIT"
    wait_for_other_deploys
    rm -rf "$next"
    mv "$unpacked" "$next"
    echo "Unpacked $argument."
    ;;
  start)
    settings="$(cat)"
    # A connection that breaks looks like a normal end of input. Without this line a setting
    # that did not arrive, such as the daily budget, would silently take its default.
    if [[ "${settings##*$'\n'}" != "# end of settings" ]]; then
      echo "The settings did not arrive whole; nothing was started." >&2
      exit 1
    fi
    wait_for_other_deploys
    if [[ ! -f "$next/DEPLOYED_COMMIT" || "$(<"$next/DEPLOYED_COMMIT")" != "$argument" ]]; then
      echo "$argument is not unpacked: send its sources first." >&2
      exit 2
    fi
    printf '%s\n' "$settings" >"$next/.env"
    cd "$next"
    docker compose build
    check_new_image
    if ! start_containers; then
      bring_back_last_release
      exit 1
    fi
    save_as_last_release
    docker image prune --force >/dev/null
    docker builder prune --force --filter until=168h >/dev/null
    echo "Running $argument."
    ;;
esac
