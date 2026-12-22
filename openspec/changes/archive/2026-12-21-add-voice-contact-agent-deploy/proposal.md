## Why

Slice 9 of `add-voice-contact-agent`, the plan for the voice-driven agent that creates a contact in EspoCRM's public demo. The reviewers get a link, so the server has to run somewhere other than the maintainer's laptop: in a container, behind HTTPS, on a machine that a push to `main` updates. This slice packages the server and builds that deploy. The other slices are archived next to this one; the README, the video and the runs by voice stay in the parent.

## What Changes

- `Dockerfile` and `.dockerignore`: Playwright's image (Chromium and its libraries) with the Node and pnpm this repository pins. The server runs as the image's unprivileged user, and Chromium keeps its sandbox. `scripts/image-versions.spec.ts` compares the image's three versions with `package.json` and `.nvmrc`.
- `compose.yaml`, `deploy/caddy/`, `deploy/seccomp_profile.json`: the server with Playwright's seccomp profile and no published port; Caddy in a second container with automatic HTTPS for `DEMO_HOST`, passing HTTP and WebSocket traffic to the server.
- `.github/workflows/deploy.yml`: on a push to `main`, sends the commit as an archive and the server's `.env` over SSH, starts the containers, and asks the public health address.
- `deploy/settings.sh`: prints the server's `.env` for the workflow to send.
- `deploy/setup-machine.sh` and `deploy/remote-deploy.sh`: the `deploy` user on the machine, whose key can run one program with two requests and nothing else.
- `deploy/connect-github.sh`: run once by the maintainer; makes the deploy key and fills the `demo` environment on GitHub, so nobody else handles a secret.
- `docs/deploy.md`: how the pieces fit, what the deploy key can do, and how to connect a machine.

## Capabilities

### Modified Capabilities

- `call-session`: adds the requirement that the browser sandbox stays on, now that there is a container to keep it on in.

## Impact

- New files for the image and the deploy, specs for them and for the sandbox, and this slice's move from the parent change into the archive and the `call-session` spec. No change to the server's code. No new dependency in `package.json`.
- External systems: GitHub Actions, the Oracle Cloud machine, Let's Encrypt through Caddy, Docker Hub and Microsoft's registry for the base images.
- The repository's `demo` environment exists and accepts deploys from `main` only. It holds no secrets yet: the maintainer fills it with `deploy/connect-github.sh`.
- The machine runs the server now, started through the deploy path with a throwaway key and an access code nobody saw. Every call is refused until the first deploy from `main` brings the maintainer's code.
- Not verified: the workflow itself, which GitHub runs only once it is on `main`.
