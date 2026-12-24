# Deploying the demo

The demo runs on one machine: the server in a container, and Caddy in front of it for HTTPS.
A push to `main` deploys it through `.github/workflows/deploy.yml`, once the checks have passed on
what was pushed. A deploy started by hand waits for them too.

```
push to main ─▶ checks ─▶ deploy ──SSH (deploy key, pinned host key)──▶ machine
                  sources as a tar.gz, then the .env                    │
                                                                        ▼
                                              build, check, then up --wait
browser ──HTTPS / WSS──▶ caddy :443 ──▶ app :3000 ──▶ Chromium ──▶ the CRM
```

## What is in the repository

| File                                  | What it is                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------ |
| `Dockerfile`                          | The server's image: the Playwright image (Chromium and its libraries) with the pinned Node |
| `compose.yaml`                        | The two containers; only Caddy has published ports                                         |
| `deploy/caddy/`                       | Caddy's image: automatic HTTPS for `DEMO_HOST`, everything passed to the server            |
| `deploy/seccomp_profile.json`         | Playwright's seccomp profile, so Chromium's sandbox works in the container                 |
| `deploy/setup-machine.sh`             | Run on a machine once: the `deploy` user and what its key may do                           |
| `deploy/remote-deploy.sh`             | The one program the deploy key may run on the machine                                      |
| `deploy/settings.sh`                  | Prints the server's `.env` from the GitHub environment, for the workflow to send           |
| `deploy/connect-github.sh`            | Run by the maintainer once per machine: the deploy key and the GitHub environment          |
| `.github/workflows/deploy.yml`        | The deploy                                                                                 |
| `link/`, `.github/workflows/link.yml` | The lasting link: a page on GitHub Pages that sends visitors on to `DEMO_HOST`             |

## The sandbox stays on

Chromium renders pages that hold text written by strangers, so it runs with its sandbox, as a
user who is not root (`pwuser`), and without `--no-sandbox`. The sandbox makes user namespaces,
which Docker's default seccomp profile forbids. `deploy/seccomp_profile.json` is Playwright's
profile (`utils/docker/seccomp_profile.json` in `microsoft/playwright`): Docker's default plus
`clone`, `setns` and `unshare`. To update it, copy the file again from the Playwright version in
`package.json`.

To see that the browser works in the image, on any machine with Docker:

```sh
docker build -t voice-crm-agent .
docker run --rm --init --shm-size=1g --security-opt seccomp=deploy/seccomp_profile.json \
  voice-crm-agent node scripts/check-live.ts
```

`check-live.ts` creates a contact in the public CRM demo, checks the stored record and deletes
it. A Chromium without a working sandbox does not start, and the check fails at its first line.

## Connecting a machine

The machine needs Docker with the Compose plugin, ports 80 and 443 open, and a host name that
points at it (`<address with dashes>.sslip.io` needs no account). SSH must answer on port 22 at
an address GitHub can reach. The repository needs a `demo` environment that accepts deploys from
`main` only (Settings, Environments, "Deployment branches and tags"): the script fills it, and
neither creates it nor checks that rule. The lasting link also needs GitHub Pages with the source
"GitHub Actions" (Settings, Pages). Then, in your own terminal:

```sh
deploy/connect-github.sh opc@203.0.113.7 203-0-113-7.sslip.io -i ~/.config/voice-crm-agent/oci_ed25519
```

It asks nothing. It makes a deploy key, prepares the machine and fills the `demo` environment
of the repository on GitHub:

| Name              | Kind     | Value                                                            |
| ----------------- | -------- | ---------------------------------------------------------------- |
| `DEPLOY_SSH_KEY`  | secret   | the deploy key's private half; it exists nowhere else afterwards |
| `DEPLOY_HOST_KEY` | secret   | the machine's host key, read on the machine itself               |
| `DEPLOY_HOST`     | variable | the machine's address                                            |
| `DEMO_HOST`       | variable | the public host name                                             |

The last lines it prints are the demo's address, `https://<host>/`. The demo is open to everyone
who has it. The limits on calls and the daily token budget bound what strangers can use; to stop
calls on the server's key, set `DAILY_TOKEN_BUDGET` to `0` and deploy; to stop them at once, without
waiting for the checks, revoke the key at Google. The deploy does not pass
`ACCESS_CODE` on: a secret with that name on GitHub has no effect and can be deleted.

Give people the lasting link instead, <https://taras-kozak.github.io/voice-crm-agent/>: it stays the
same when the demo moves. After a move, once the new machine answers, point it there:

```sh
gh workflow run link.yml
```

One address gets one call at a time and half an hour of calls within an hour. The server learns the
address from Caddy. After a change to the network in front of it, start a call and look for
`"addressKnown":true` in its `call_started` line: with `false` these two limits do not hold. If the
machine also has a public IPv6 address, check a call over each of the two.

Optional settings, set by hand:

```sh
gh secret set GEMINI_API_KEY --env demo             # asks for the value
gh variable set AGENT_MODEL --env demo --body google/gemini-3.5-flash-lite
gh variable set VIDEO_URL --env demo --body "https://…"
gh variable set DAILY_TOKEN_BUDGET --env demo --body 2000000
```

Without the key the server still starts, and every call needs the visitor's own key, entered on the
page. Make the key for this demo alone and give it a spending limit at the provider: everyone who opens
the demo talks on it. A secret reaches the server with the next deploy: a push to `main`, or
`gh workflow run deploy.yml`. On Gemini's free tier Google may read what is sent, and its terms ask
for a paid key when people in the EEA, Switzerland or the UK use the demo.

A demo that ran on `ANTHROPIC_API_KEY` needs `GEMINI_API_KEY` set before it deploys this version. The
old secret is no longer read: without the new one the deploy still succeeds, and a call opens only on the
visitor's own key. The old secret can be deleted.

To change the model, set the variable `AGENT_MODEL` and run `gh workflow run deploy.yml`: no commit is
needed. `AGENT_REASONING` and `TRANSCRIBE_MODEL` work the same way; `.env.example` says what each takes.
Calls that are open end when the server restarts; a save that was already clicked is finished first,
for up to 15 seconds. A company or a reasoning level the server does not
know stops the deploy before the running server is replaced. Whether the company has the model is
not checked: with a mistyped name the deploy succeeds and the agent cannot answer. Make a call after
every change.

Because the environment accepts deploys from `main` only, a workflow on another branch cannot
read its secrets.

## What the deploy key can do

The `deploy` user is in the `docker` group, which is as good as root on the machine. So its key
is held to one program: in `authorized_keys` the key has a forced command and `restrict`, which
means no shell, no forwarding, and whatever the client asks for arrives as text for
`remote-deploy.sh` to read. That program knows two requests: unpack a source archive, and write
the `.env` and start the containers.

This narrows what the key does by accident; it does not contain a stolen one. A deploy brings its
own `compose.yaml`, so whoever holds the key can start a container that mounts the machine's
disk, and is root from there. Treat the key as root's. If it leaks, a new key is not enough:
rebuild the machine, connect it again, and replace the API keys.

The workflow accepts the machine only by the host key in `DEPLOY_HOST_KEY`. If the machine is
replaced, run `connect-github.sh` for the new one; it replaces every value. Deploy, and then point the
lasting link at the new machine with `gh workflow run link.yml`.

A push does not update `remote-deploy.sh` on the machine: that copy belongs to root, and only
`setup-machine.sh` installs it. After a change to that file, run `connect-github.sh` again before the next
deploy. The program needs `scripts/check-image.ts` in what it deploys: a commit from before that file
is refused, and the demo stays as it is.

## Deploying

Push to `main`, or run the workflow by hand from the Actions tab. It:

1. checks that the environment is filled;
2. sends the pushed commit as an archive; the machine unpacks it next to the running version;
3. sends the `.env` on the connection's input. The machine checks that it arrived whole, builds
   the images and checks them: `scripts/check-image.ts` reads the settings and starts Chromium, and
   Caddy reads its Caddyfile. Until then the running version stays up. Then
   `docker compose up --wait` replaces the containers. When the server does not become healthy, the
   last healthy version is started again, and the run fails;
4. asks `https://<host>/healthz`, from outside.

In the deploy user's home, `voice-crm-agent` is the last version that became healthy,
`voice-crm-agent.previous` the one before it (without its `.env`), and `voice-crm-agent.next` one
that is still being deployed or that failed.

The last healthy version comes back with the settings it had. So when a deploy that sets
`DAILY_TOKEN_BUDGET` to `0` fails, the old budget is in force again: read the run's result. Its images
are built again, from the layers Docker kept. That needs the registries of the base images: when one
of them does not answer, the demo stays down until the next deploy.

A version can also be healthy and wrong. Only the server's health counts: a Caddy that starts and
cannot serve HTTPS shows up in step 4, when nothing is started again. To go back, revert the commit
on `main`. A version from before `AGENT_MODEL` ignores the three model settings: it runs on its own
default model and sends speech to Google, also with `TRANSCRIBE_MODEL=off`.

## On the machine

```sh
sudo -u deploy cat /home/deploy/voice-crm-agent/DEPLOYED_COMMIT
docker ps
docker logs --tail 100 voice-crm-agent-app-1
docker exec voice-crm-agent-app-1 node scripts/check-live.ts
sudo cat /home/deploy/voice-crm-deploy.log   # the last replacement of the containers
```

Docker keeps the last 30 MB of log for each container (`compose.yaml`), so older calls drop out.

The server writes one JSON line per event.
