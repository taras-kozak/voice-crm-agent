## Why

A deploy replaces the running containers before it knows that the new version works. It checks only that the server can read its settings. When the new server does not become healthy, the run fails and the demo stays down until somebody reverts the commit. A new image in which Chromium does not start is worse: the server is healthy, the run is green, and every call fails.

## What Changes

- `scripts/check-image.ts` runs in the new image before anything is replaced. It reads the settings and starts Chromium with its sandbox.
- Caddy checks its configuration in its new image too, since Dependabot will propose new versions of it.
- When the new version does not become healthy, `deploy/remote-deploy.sh` starts the last healthy one again, and the run still fails.
- A connection that is lost while the containers are replaced no longer ends the deploy halfway: the output also goes to a file on the machine.
- Dependabot proposes new versions of Caddy too.

Rejected:

- Building the image in the pull request's checks. It costs minutes on every pull request, and GitHub's machine is not the one the image runs on. The check on the machine finds the same fault before visitors do.
- Showing the running commit on `/healthz`. The commit would be a setting of the container, so a change of the documents alone would restart the server and cut the calls. GitHub lists which commit was deployed.
- Two versions side by side, with a switch between them. A call lives on one server, so the old one would have to stay until its calls end, and the proxy would have to know both. That is many parts for a rare failure.
- Dependabot for the main Dockerfile. Its versions are those of `.nvmrc` and `package.json`, and a test keeps them equal.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `continuous-integration`: adds what a deploy does with a version that does not work.

## Impact

`deploy/remote-deploy.sh` is installed on the machine by hand, so its copy there has to be replaced once, by the maintainer or with their consent. Later changes of what is checked in the server need no such step: they are in `scripts/check-image.ts`, inside the image. The new program refuses a commit from before `scripts/check-image.ts`, and leaves the demo up.
