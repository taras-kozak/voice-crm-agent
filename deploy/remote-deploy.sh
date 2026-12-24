#!/usr/bin/env bash
# The only program the deploy key may run on the machine: setup-machine.sh installs it as the
# key's forced command. What the workflow asks for arrives in SSH_ORIGINAL_COMMAND:
#
#   source <commit>   standard input: a tar.gz of the repository at that commit
#   start <commit>    standard input: the server's .env, as deploy/settings.sh prints it
#
# Secrets come on standard input only, so they are in no process list and no log.
#
# How `start` keeps the demo up (start_new_version, below):
#   1. build the new images and check them, while the running version still answers calls;
#   2. replace the containers and wait until the new server is healthy;
#   3. if it is, keep it as the last healthy version; if not, start the last healthy one again
#      and fail.
#
# In the deploy user's home:
#   voice-crm-agent.next      unpacked, not started yet or not healthy
#   voice-crm-agent           the last healthy version
#   voice-crm-agent.previous  the healthy one before it
#   voice-crm-deploy.log      what the last `start` printed from step 2 on
set -euo pipefail
umask 077

last_healthy="$HOME/voice-crm-agent"
new="$last_healthy.next"
previous="$last_healthy.previous"
read -r verb commit <<<"${SSH_ORIGINAL_COMMAND:-}"

require_full_commit_id() {
  if [[ ! "$commit" =~ ^[0-9a-f]{40}$ ]]; then
    echo "$verb needs a full commit id" >&2
    exit 2
  fi
}

# A deploy whose connection dropped can still be building here when the next one arrives. Called
# after standard input was read, so that a stalled connection holds up nobody else.
wait_for_other_deploys() {
  exec 9>"$HOME/voice-crm-deploy.lock"
  if ! flock --wait 600 9; then
    echo "Another deploy is still running on the machine." >&2
    exit 1
  fi
}

# A connection lost while the containers are being replaced would end Docker at its next line of
# output, and the demo would stay down. `tee` outlives the connection and writes on to the file.
# Not called earlier: a run that is cancelled during the build must not go live.
keep_going_without_connection() {
  local log="$HOME/voice-crm-deploy.log"
  : >"$log"
  exec > >(trap '' PIPE; exec tee -a "$log") 2> >(trap '' PIPE; exec tee -a "$log" >&2)
}

# Tries the new images without touching the running containers: the server's settings can be read
# and Chromium starts, and Caddy can read its Caddyfile.
check_new_images() {
  docker compose run --rm --no-deps -T app node scripts/check-image.ts </dev/null
  docker compose run --rm --no-deps -T caddy \
    caddy validate --config /etc/caddy/Caddyfile </dev/null
}

# Replaces the running containers with those of the current folder.
replace_containers() {
  # --wait fails when the server does not become healthy.
  docker compose up --detach --remove-orphans --wait --wait-timeout 300 "$@"
}

# The images are built again, because the new ones took their names. Docker normally still has the
# layers, so that takes seconds; it asks the registry about the base images, so it needs the network.
start_last_healthy_version() {
  if [[ ! -d "$last_healthy" ]]; then
    echo "$commit did not become healthy, and there is no earlier version." >&2
    return
  fi
  cd "$last_healthy"
  local last_commit
  last_commit="$(<DEPLOYED_COMMIT)"
  if replace_containers --build; then
    echo "$commit did not become healthy. $last_commit runs again, with its own settings." >&2
  else
    echo "$commit did not become healthy, and $last_commit did not start again." >&2
  fi
}

keep_as_last_healthy_version() {
  rm -rf "$previous"
  if [[ -d "$last_healthy" ]]; then
    mv "$last_healthy" "$previous"
    # A secret deleted on GitHub must not live on here.
    rm -f "$previous/.env"
  fi
  mv "$new" "$last_healthy"
}

remove_unused_images() {
  docker image prune --force >/dev/null
  docker builder prune --force --filter until=168h >/dev/null
}

unpack_sources() {
  unpacked="$(mktemp -d "$HOME/release.XXXXXX")"
  trap 'rm -rf "$unpacked"' EXIT
  tar --extract --gzip --no-same-owner --directory "$unpacked"
  echo "$commit" >"$unpacked/DEPLOYED_COMMIT"
  wait_for_other_deploys
  rm -rf "$new"
  mv "$unpacked" "$new"
  echo "Unpacked $commit."
}

start_new_version() {
  local settings
  settings="$(cat)"
  # A connection that breaks looks like a normal end of input. Without this line a setting
  # that did not arrive, such as the daily budget, would silently take its default.
  if [[ "${settings##*$'\n'}" != "# end of settings" ]]; then
    echo "The settings did not arrive whole; nothing was started." >&2
    exit 1
  fi
  wait_for_other_deploys
  if [[ ! -f "$new/DEPLOYED_COMMIT" || "$(<"$new/DEPLOYED_COMMIT")" != "$commit" ]]; then
    echo "$commit is not unpacked: send its sources first." >&2
    exit 2
  fi
  printf '%s\n' "$settings" >"$new/.env"
  cd "$new"

  docker compose build
  check_new_images
  keep_going_without_connection
  if ! replace_containers; then
    start_last_healthy_version
    exit 1
  fi
  keep_as_last_healthy_version
  remove_unused_images
  echo "Running $commit."
}

# Called plainly, never in an `if`: there Bash would go on after a step that failed.
case "$verb" in
  source)
    require_full_commit_id
    unpack_sources
    ;;
  start)
    require_full_commit_id
    start_new_version
    ;;
  *)
    echo "This key deploys the demo and does nothing else." >&2
    exit 2
    ;;
esac
