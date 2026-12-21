#!/usr/bin/env bash
# Connects a machine to the deploy workflow. The maintainer runs it once per machine, in their
# own terminal:
#
#   deploy/connect-github.sh <admin>@<address> <public host name> [ssh options…]
#   deploy/connect-github.sh opc@203.0.113.7 203-0-113-7.sslip.io -i ~/.ssh/machine_key
#
# It makes a deploy key, allows it on the machine (setup-machine.sh), and fills the `demo`
# environment of this repository on GitHub: the key, the machine's host key, the addresses,
# and a new access code. The private key goes from a temporary folder straight into the
# GitHub secret and is then deleted; the access code is printed once, inside the reviewers'
# link. The Claude key is not set here: see the last line of the output.
#
# Needs gh (signed in, with access to this repository), ssh, ssh-keygen and openssl.
set -euo pipefail

target="${1:?Give the admin login, for example opc@203.0.113.7}"
demo_host="${2:?Give the public host name, for example 203-0-113-7.sslip.io}"
shift 2
address="${target#*@}"
here="$(cd "$(dirname "$0")" && pwd)"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
ssh-keygen -q -t ed25519 -N "" -C voice-crm-deploy -f "$work/key"
public_key="$(cat "$work/key.pub")"

echo "Preparing $address…"
host_key="$(
  tar --create --gzip --no-xattrs --directory "$here" setup-machine.sh remote-deploy.sh |
    ssh "$@" "$target" \
      "set -e; d=\$(mktemp -d); tar --extract --gzip --directory \"\$d\"; \"\$d/setup-machine.sh\" '$public_key'; rm -rf \"\$d\"" |
    tail -n 1
)"
if [[ "$host_key" != ssh-ed25519\ * ]]; then
  echo "The machine did not report its host key." >&2
  exit 1
fi

echo "Filling the demo environment on GitHub…"
gh secret set DEPLOY_SSH_KEY --env demo <"$work/key"
gh secret set DEPLOY_HOST_KEY --env demo --body "$host_key"
gh variable set DEPLOY_HOST --env demo --body "$address"
gh variable set DEMO_HOST --env demo --body "$demo_host"
access_code="$(openssl rand -hex 16)"
printf '%s' "$access_code" | gh secret set ACCESS_CODE --env demo

echo
echo "Done. The reviewers' link, shown only here (it works after the next deploy):"
echo "  https://$demo_host/#code=$access_code"
echo "For calls on your own Claude key, set it yourself (it asks for the value):"
echo "  gh secret set ANTHROPIC_API_KEY --env demo"
