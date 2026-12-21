#!/usr/bin/env bash
# Prepares a machine for deploys. Run it on the machine, as a user who may use sudo, from a
# copy of this folder (deploy/connect-github.sh does that for you):
#
#   ./setup-machine.sh "ssh-ed25519 AAAA… deploy"
#
# The argument is the PUBLIC half of the deploy key. The script creates the user `deploy`,
# lets it use Docker, and allows that key to run remote-deploy.sh and nothing else: no shell,
# no forwarding. Running it again with another key replaces the key. Docker and its Compose
# plugin must be installed already.
#
# Being in the `docker` group is as good as being root on this machine. That is why the key is
# held to one program, and why that program and the key list belong to root.
set -euo pipefail

public_key="${1:?Give the public half of the deploy key as the only argument}"
key_shape='^ssh-ed25519 [A-Za-z0-9+/=]+( [A-Za-z0-9@._-]+)?$'
if [[ ! "$public_key" =~ $key_shape ]]; then
  echo "That does not look like a public ed25519 key." >&2
  exit 2
fi
here="$(cd "$(dirname "$0")" && pwd)"

if ! id deploy >/dev/null 2>&1; then
  sudo useradd --create-home --shell /bin/bash deploy
fi
sudo usermod --append --groups docker deploy

sudo install --mode 755 --owner root --group root "$here/remote-deploy.sh" /usr/local/bin/voice-crm-deploy

sudo install --directory --mode 750 --owner root --group deploy /home/deploy/.ssh
printf 'command="/usr/local/bin/voice-crm-deploy",restrict %s\n' "$public_key" |
  sudo tee /home/deploy/.ssh/authorized_keys >/dev/null
sudo chown root:deploy /home/deploy/.ssh/authorized_keys
sudo chmod 640 /home/deploy/.ssh/authorized_keys
if command -v restorecon >/dev/null 2>&1; then
  sudo restorecon -R /home/deploy/.ssh
fi

# Caddy's certificate and state: see the note on volumes in compose.yaml.
sudo docker volume create caddy_data >/dev/null
sudo docker volume create caddy_config >/dev/null

echo "Ready. The machine's host key, for the DEPLOY_HOST_KEY secret:"
cut --delimiter ' ' --fields 1,2 /etc/ssh/ssh_host_ed25519_key.pub
