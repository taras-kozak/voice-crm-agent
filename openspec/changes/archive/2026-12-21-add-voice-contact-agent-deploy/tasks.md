Slice 9 of `add-voice-contact-agent`: the container and the deploy, from task group 6. The numbers are the parent's.

## 6. Documents, packaging and the reviewers' link

- [x] 6.2 Add a `Dockerfile` based on the Playwright image with the pinned Node version, running as a non-root user with Chromium's sandbox on, and a `.dockerignore`
- [x] 6.3 Confirm `docker build` and `docker run` with the `.env` and `HOST=0.0.0.0` complete a `check:live` run inside the container without `--no-sandbox` (run on the machine, with `docker exec` in the container that Compose started)
- [x] 6.4 Create the Oracle Cloud machine and open ports 80 and 443 in the security list and in the machine's firewall, and no other (done 2026-12-21 with a trial-credit `VM.Standard.E5.Flex`, since the ARM shape was out of capacity; Docker and Compose installed)
- [x] 6.4a Add `compose.yaml` and a `Caddyfile`: the server container with Playwright's seccomp profile and no published port, and Caddy with automatic HTTPS for the host name, passing HTTP and WebSocket traffic to the server; use the host name `132-145-43-232.sslip.io` (certificate already issued on the machine, kept in the `caddy_data` volume), and replace the placeholder Caddy container that answers there now
- [x] 6.6a Add `.github/workflows/deploy.yml`: on push to `main`, connect over SSH with the deploy key and the pinned host key from Actions secrets, send the pushed commit as an archive that the machine unpacks, write the machine's `.env` from the environment's secrets (`ANTHROPIC_API_KEY`, optional, and `ACCESS_CODE`) through the connection's input with the file readable by the deploy user only, build and start the containers with Compose, and fail the run if the health address does not answer; actions pinned by commit; add a deploy user on the machine whose key can do only this

The README (6.1, 6.8), the Always Free machine (6.4b), the video (6.5), the Claude key and the budget (6.6) and the checks from another network (6.7) stay in the parent.
