## Context

Slice 9 of `add-voice-contact-agent`: the container and the deploy. The server it packages is slices 3 to 8. The machine is an Oracle Cloud `VM.Standard.E5.Flex` (x86_64, Oracle Linux 9, SELinux enforcing) with Docker and Compose, ports 80 and 443 open, at `132-145-43-232.sslip.io`; it runs on trial credits, and the move to an Always Free ARM machine is task 6.4b of the parent.

## Decisions

### The sandbox stays on in the container

Chromium renders pages that hold text written by strangers, so it keeps its sandbox: the server runs as the Playwright image's unprivileged user, and nothing passes `--no-sandbox`. The sandbox makes user namespaces, which Docker's default seccomp profile forbids. Compose starts the server with Playwright's own profile (`deploy/seccomp_profile.json`, copied from `microsoft/playwright`): Docker's default plus `clone`, `setns` and `unshare`.
Alternative: `--no-sandbox`. Rejected: it is the one protection between a hostile page and the server process. Alternative: `--cap-add=SYS_ADMIN`. Rejected: it gives the whole container far more than three system calls.

The image takes Chromium from Playwright's image and Node from the official Node image, because Playwright's image ships a Node of its own choosing. A spec fails when the image's Playwright, Node or pnpm version differs from the repository's pin: a browser that does not match the library fails only in production.

### Caddy's configuration is part of its image

Caddy runs from a two-line image that holds the Caddyfile. A file mounted from the checkout would stay the old one after a deploy, because each deploy puts a new folder in the checkout's place and a running container keeps the file it was started with; and on this machine a mounted file would also need an SELinux label. With the file in the image, a change to it makes a new image and Compose replaces the container.
Caddy's volumes are made once by `setup-machine.sh` and declared external, so `docker compose down -v` cannot delete the certificate.

### Deploys come from GitHub

A GitHub Actions workflow deploys on every push to `main`. It connects to the machine over SSH, sends the pushed commit as an archive, sends the server's `.env`, builds the images, has the new server read its settings, and runs `docker compose up --wait`, which fails when the server does not become healthy; then it asks the public health address from outside.

The plan said "updates the checkout". An archive sent by the workflow is exactly the commit that was pushed, and the machine needs no git, no history and no credential of its own, whether the repository is public or private. The machine unpacks it next to the running version. It takes the running version's place on disk only once its server is healthy, and the version before is kept, without its `.env`.

The settings are collected whole before the connection opens, and end with a line the machine looks for: a connection that breaks is a normal end of input to the reader, and a budget that did not arrive would become the default one. The machine then has the new image read the settings before any running container is replaced, so a mistyped value fails the deploy and leaves the demo up. The host name is checked before that, by `deploy/settings.sh`: the server would accept any text there and then refuse every call. A version that reads its settings and still does not become healthy leaves the demo down until the next deploy; nothing restores the one before by itself.

The workflow uses its own SSH key, kept as a secret and allowed on the machine for the `deploy` user only. That user must be in the `docker` group, which is as good as root, so the key is held to one program: a forced command with `restrict` in `authorized_keys`. Whatever the client asks for arrives as text for `deploy/remote-deploy.sh`, which knows two requests: `source <commit>` and `start <commit>`. The program and the key list belong to root. This does not contain a stolen key: a deploy brings its own `compose.yaml`, which can mount the machine's disk, so the key is worth root and a leaked one means rebuilding the machine. Alternative: a Compose file kept on the machine by its administrator, with the deploy sending only the application. Rejected for a demo on one machine: every change to the containers would then be made by hand. The machine's host key is pinned in a secret, and the workflow accepts nothing else.

The Claude key and the access code are secrets of the `demo` environment, which accepts deploys from `main` only. The workflow writes them into the machine's `.env` (mode 600, the deploy user's) on each deploy, on the connection's input and never as an argument or a log line. With no Claude key secret, the server starts without a credential and every call needs a visitor's key.

The maintainer sets the secrets; nobody else, the assistant included, handles the values. `deploy/connect-github.sh` makes that one command: it creates the deploy key in a temporary folder, allows its public half on the machine (after asking GitHub whether the environment can be opened, because the old key stops working at that point), stores the private half and a new access code as secrets, and prints the reviewers' link once.

One action is used, `actions/checkout`, pinned by commit.
Alternative: the key typed into `.env` on the machine by hand. Rejected by the maintainer: one place for secrets, set in the browser, and a new machine gets them on its first deploy. Alternative: build the image in Actions and push it to a registry. Rejected for now: a registry and its credentials for one machine. Alternative: the machine polls the repository. Rejected: a deploy nobody sees fail.

### What was run

On the machine, on 2026-12-22, through the deploy path with a throwaway key that was removed afterwards:

- the key was refused a shell, an unknown request and a start before any sources;
- two deploys in a row built and started the containers, the second over the first;
- `https://132-145-43-232.sslip.io/healthz` answered from outside, HTTP redirected to HTTPS, and port 3000 did not answer;
- a call without the access code and one with a wrong code got `denied`; a WebSocket from another origin was refused with 403;
- `scripts/check-live.ts` passed inside the running container twice. During it the kernel showed every Chromium process with a seccomp filter, the renderer in a user namespace and a process namespace of its own, and no `--no-sandbox` argument anywhere.

## Risks / Trade-offs

- The workflow has not run: GitHub runs it only from `main`. Its steps were run by hand in the same order.
- After those runs, review changed the two requests: the commit in `start`, the closing line of the settings, the separate build, the server reading its settings first, and the folder that becomes current only when healthy. `scripts/deploy.spec.ts` runs both scripts with a stand-in for `docker`; with real Docker the first deploy from `main` will be their first run.
- The build happens on the machine and takes its memory and a few minutes; the running version keeps serving until the new containers start, and calls in progress end then.
- Base images are pinned by version tag, not by digest.
- The Playwright image holds Firefox and WebKit too, which the server never starts: about a gigabyte of disk for a simpler Dockerfile.
