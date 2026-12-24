import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Runs the deploy scripts themselves. Only the programs that reach another system or change this
// one are stand-ins: docker, ssh, gh and sudo. So is flock, which macOS does not have. ssh-keygen
// is the real one behind a stand-in that writes down where the key goes.

const repository = fileURLToPath(new URL("..", import.meta.url));
const FIRST = "1".repeat(40);
const SECOND = "2".repeat(40);
const THIRD = "3".repeat(40);
const SETTINGS = { DEMO_HOST: "demo.example" };

// Writes down each request and keeps what Docker would: the commit the image was built from, and
// the commit and settings of the running server. `compose up` fails for a commit in UNHEALTHY.
// It prints while it works, as Docker does, in the step that LOST_CONNECTION names.
// `compose run` does what the container would do: runs the given program on this repository's
// sources, with the values of `.env`. The program gets the real home, where Chromium is. Caddy is
// not on this computer: its check only fails when CADDY_EXIT says so.
const DOCKER = `#!/usr/bin/env bash
echo "$*" >>"$HOME/docker.log"
work() { if [[ "\${LOST_CONNECTION:-}" == "$1" ]]; then echo "Working"; sleep 0.3; echo "Waiting"; fi; }
build() { cp DEPLOYED_COMMIT "$HOME/image.commit"; }
case "$1 $2" in
  "compose build")
    if [[ -n "\${BUILD_EXIT:-}" ]]; then exit "$BUILD_EXIT"; fi
    work build
    build
    ;;
  "compose up")
    if [[ " $* " == *" --build "* ]]; then build; fi
    work up
    cp "$HOME/image.commit" "$HOME/running.commit"
    cp .env "$HOME/running.env"
    if [[ " \${UNHEALTHY:-} " == *" $(<"$HOME/image.commit") "* ]]; then exit 1; fi
    ;;
  "compose run")
    set -a; . ./.env; HOST=0.0.0.0; set +a
    while [[ "$1" != "app" && "$1" != "caddy" ]]; do shift; done
    if [[ "$1" == "caddy" ]]; then exit "\${CADDY_EXIT:-0}"; fi
    shift
    cd "$REPOSITORY"
    HOME="$REAL_HOME" exec "$@"
    ;;
esac
`;

let home: string;
let bin: string;

function environment(): Record<string, string> {
  return {
    // The locale of a real terminal. In it, macOS's bash 3.2 takes "…" right after `$name` for
    // a part of the name.
    LANG: "en_US.UTF-8",
    PATH: `${bin}:${process.env["PATH"] ?? ""}`,
    HOME: home,
    REPOSITORY: repository,
    REAL_HOME: homedir(),
  };
}

function run(script: string, args: string[], env: Record<string, string>, input?: Buffer | string) {
  const { status, stdout, stderr } = spawnSync(join(repository, "deploy", script), args, {
    env: { ...environment(), ...env },
    input: input ?? "",
    encoding: "utf8",
  });
  return { status, stdout, stderr };
}

async function standIn(name: string, source: string): Promise<void> {
  await writeFile(join(bin, name), source);
  await chmod(join(bin, name), 0o755);
}

async function fileInHome(path: string): Promise<string | undefined> {
  return readFile(join(home, path), "utf8").catch(() => undefined);
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "deploy-"));
  bin = join(home, "bin");
  await mkdir(bin);
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

// Every deploy starts Chromium, and some tests deploy three times.
describe("Given the machine's deploy program", { timeout: 60_000 }, () => {
  beforeEach(async () => {
    await standIn("docker", DOCKER);
    await standIn("flock", '#!/usr/bin/env bash\nexit "${FLOCK_EXIT:-0}"\n');
  });

  function request(command: string, input?: Buffer | string, env: Record<string, string> = {}) {
    return run("remote-deploy.sh", [], { SSH_ORIGINAL_COMMAND: command, ...env }, input);
  }

  function archive(): Buffer {
    return spawnSync("tar", ["-czf", "-", "-C", repository, "compose.yaml"]).stdout;
  }

  function sendSources(commit: string) {
    return request(`source ${commit}`, archive());
  }

  function settings(values: Record<string, string>) {
    return run("settings.sh", [], values);
  }

  function deploy(commit: string, values: Record<string, string>, env?: Record<string, string>) {
    sendSources(commit);
    return request(`start ${commit}`, settings(values).stdout, env);
  }

  async function started(): Promise<boolean> {
    return ((await fileInHome("docker.log")) ?? "").includes("compose up");
  }

  describe("when a commit and its settings arrive", () => {
    it("then the server starts with every value as it was set", async () => {
      const values = {
        ...SETTINGS,
        GEMINI_API_KEY: 'k$HOME "x"',
        DAILY_TOKEN_BUDGET: "0",
      };

      expect(deploy(FIRST, values).status).toBe(0);

      const env = (await fileInHome("running.env")) ?? "";
      expect(env).toContain(`GEMINI_API_KEY='k$HOME "x"'\n`);
      expect(env).toContain("DAILY_TOKEN_BUDGET='0'\n");
      expect(env).toContain(`DEMO_HOST='${SETTINGS.DEMO_HOST}'\n`);
      expect(env).not.toContain("VIDEO_URL");
      expect(await fileInHome("voice-crm-agent/DEPLOYED_COMMIT")).toBe(`${FIRST}\n`);
      // They hold the Gemini key: no other user of the machine may read them.
      expect((await stat(join(home, "voice-crm-agent/.env"))).mode & 0o777).toBe(0o600);
    });
  });

  describe("when the workflow collects the settings", () => {
    // Where each setting is kept: GitHub gives an empty value for a secret read as a variable. A
    // name the script gains fails the test until it is added here and to the workflow.
    const KEPT_IN: Record<string, "secrets" | "vars"> = {
      DEMO_HOST: "vars",
      GEMINI_API_KEY: "secrets",
      AGENT_MODEL: "vars",
      AGENT_REASONING: "vars",
      TRANSCRIBE_MODEL: "vars",
      VIDEO_URL: "vars",
      DAILY_TOKEN_BUDGET: "vars",
    };

    it("then the step that runs the script gets every one it sends, from where it is kept", async () => {
      const script = await readFile(join(repository, "deploy/settings.sh"), "utf8");
      const workflow = await readFile(join(repository, ".github/workflows/deploy.yml"), "utf8");
      const names = /^for name in (.+); do$/m.exec(script)?.[1]?.split(" ") ?? [];
      const [job, ...steps] = workflow.split(/^ {6}- /m);
      const step = steps.find((text) => text.includes("deploy/settings.sh"));

      expect(names).toContain("GEMINI_API_KEY");
      for (const name of names) {
        // The host is set for the whole job, because other steps use it too.
        expect(name === "DEMO_HOST" ? job : step).toMatch(
          new RegExp(`^ +${name}: \\$\\{\\{ ${KEPT_IN[name] ?? "nowhere"}\\.${name} \\}\\}$`, "m"),
        );
      }
    });
  });

  describe("when a setting cannot be used", () => {
    it.each([
      ["VIDEO_URL", "https://video.example/it's"],
      ["VIDEO_URL", "https://video.example/\nHOST=x"],
      ["VIDEO_URL", "https://video.example/\\"],
      ["DEMO_HOST", "Demo.Example"],
      ["DEMO_HOST", "https://demo.example"],
      ["DEMO_HOST", ""],
    ])("then the workflow has nothing to send: %s=%j", (name, value) => {
      const refused = settings({ ...SETTINGS, [name]: value });

      expect(refused.status).not.toBe(0);
      expect(refused.stderr).toContain(name);
    });
  });

  describe("when the new version replaces the running one", () => {
    // Without the build, Compose would start the image of the version before and report success.
    it("then it was built, then checked, and has to become healthy", async () => {
      deploy(FIRST, SETTINGS);

      const calls = ((await fileInHome("docker.log")) ?? "").split("\n");
      expect(calls[0]).toMatch(/^compose build/);
      expect(calls[1]).toMatch(/^compose run/);
      expect(calls[2]).toMatch(/^compose run .* caddy caddy validate/);
      expect(calls[3]).toMatch(/^compose up .*--wait( |$)/);
    });
  });

  describe("when another deploy is still running on the machine", () => {
    it("then this one changes nothing", async () => {
      sendSources(FIRST);

      const second = request(`start ${FIRST}`, settings(SETTINGS).stdout, { FLOCK_EXIT: "1" });

      expect(second.status).not.toBe(0);
      expect(await fileInHome("docker.log")).toBeUndefined();
      expect(await fileInHome("voice-crm-agent.next/.env")).toBeUndefined();
    });

    it("then the sources it is building from are not replaced", async () => {
      sendSources(FIRST);

      const second = request(`source ${SECOND}`, archive(), { FLOCK_EXIT: "1" });

      expect(second.status).not.toBe(0);
      expect(await fileInHome("voice-crm-agent.next/DEPLOYED_COMMIT")).toBe(`${FIRST}\n`);
    });
  });

  describe("when a connection stalls before everything arrived", () => {
    // Stands for the stall: what the program has not read when it asks for the lock is what it
    // would wait for while it holds up every other deploy.
    beforeEach(async () => {
      await standIn("flock", '#!/usr/bin/env bash\nwc -c >"$HOME/unread"\n');
    });

    it("then sources on their way do not hold up other deploys", async () => {
      sendSources(FIRST);

      expect(Number(await fileInHome("unread"))).toBe(0);
    });

    it("then settings on their way do not hold up other deploys", async () => {
      sendSources(FIRST);
      await rm(join(home, "unread"));

      request(`start ${FIRST}`, settings(SETTINGS).stdout);

      expect(Number(await fileInHome("unread"))).toBe(0);
    });
  });

  describe("when the connection breaks between two settings", () => {
    it("then nothing starts", async () => {
      sendSources(FIRST);

      const cut = request(`start ${FIRST}`, `DEMO_HOST='${SETTINGS.DEMO_HOST}'\n`);

      expect(cut.status).not.toBe(0);
      expect(await started()).toBe(false);
      expect(await fileInHome("voice-crm-agent.next/.env")).toBeUndefined();
    });
  });

  describe("when the new version cannot be built or does not pass its checks", () => {
    it.each([
      ["a setting cannot be read", { DAILY_TOKEN_BUDGET: "2M" }, {}, "DAILY_TOKEN_BUDGET"],
      // A folder without browsers: Chromium cannot start from it.
      ["Chromium does not start", {}, { PLAYWRIGHT_BROWSERS_PATH: "/nowhere" }, "/nowhere"],
      ["Caddy cannot read its file", {}, { CADDY_EXIT: "1" }, ""],
      ["the images cannot be built", {}, { BUILD_EXIT: "1" }, ""],
    ])("then the running version stays: %s", async (_fault, values, env, reason) => {
      expect(deploy(FIRST, SETTINGS).status).toBe(0);
      await rm(join(home, "docker.log"));

      const refused = deploy(SECOND, { ...SETTINGS, ...values }, env);

      expect(refused.status).not.toBe(0);
      expect(refused.stderr).toContain(reason);
      expect(await started()).toBe(false);
      expect(await fileInHome("running.commit")).toBe(`${FIRST}\n`);
      expect(await fileInHome("voice-crm-agent/DEPLOYED_COMMIT")).toBe(`${FIRST}\n`);
    });
  });

  describe("when a new version does not become healthy", () => {
    function deployThenFail(unhealthy: string) {
      expect(deploy(FIRST, { ...SETTINGS, GEMINI_API_KEY: "first-key" }).status).toBe(0);
      return deploy(
        SECOND,
        { ...SETTINGS, GEMINI_API_KEY: "second-key" },
        { UNHEALTHY: unhealthy },
      );
    }

    // The image has one name for every version, so the last one runs again only if it is rebuilt.
    it("then the last healthy one runs again, with its own settings", async () => {
      const failed = deployThenFail(SECOND);

      expect(failed.status).not.toBe(0);
      expect(await fileInHome("running.commit")).toBe(`${FIRST}\n`);
      expect(await fileInHome("running.env")).toContain("GEMINI_API_KEY='first-key'\n");
      expect(await fileInHome("voice-crm-agent/DEPLOYED_COMMIT")).toBe(`${FIRST}\n`);
      // The run on GitHub shows only this output.
      expect(failed.stderr).toContain(SECOND);
      expect(failed.stderr).toContain(`${FIRST} runs again`);
    });

    it("then no image and no build cache is cleared away", async () => {
      expect(deployThenFail(SECOND).status).not.toBe(0);

      const calls = ((await fileInHome("docker.log")) ?? "").split("\n");
      const lastUp = calls.findLastIndex((call) => call.startsWith("compose up"));
      const failedBuild = calls.findLastIndex((call) => call.startsWith("compose build"));
      expect(lastUp).toBeGreaterThan(failedBuild);
      expect(calls.slice(failedBuild).filter((call) => call.includes("prune"))).toEqual([]);
    });

    it("then a last healthy one that does not start either is reported", async () => {
      const failed = deployThenFail(`${FIRST} ${SECOND}`);

      expect(failed.status).not.toBe(0);
      expect(failed.stderr).toContain(SECOND);
      expect(failed.stderr).toContain(`${FIRST} did not start again`);
      expect(await fileInHome("voice-crm-agent/DEPLOYED_COMMIT")).toBe(`${FIRST}\n`);
    });

    it("then a machine without an earlier version is told so", async () => {
      const failed = deploy(FIRST, SETTINGS, { UNHEALTHY: FIRST });

      expect(failed.status).not.toBe(0);
      expect(failed.stderr).toContain("no earlier version");
      expect(existsSync(join(home, "voice-crm-agent"))).toBe(false);
    });

    it("then the version after it can still be deployed", async () => {
      deploy(FIRST, SETTINGS, { UNHEALTHY: FIRST });

      expect(deploy(SECOND, SETTINGS).status).toBe(0);

      expect(await fileInHome("voice-crm-agent/DEPLOYED_COMMIT")).toBe(`${SECOND}\n`);
    });
  });

  describe("when the connection is lost", () => {
    // Hangs up as soon as Docker says that it works on the given step.
    function deployThenHangUp(step: "build" | "up", env: Record<string, string>) {
      expect(deploy(FIRST, SETTINGS).status).toBe(0);
      sendSources(SECOND);
      const hangUp = 'while read -r line; do if [[ "$line" == Working ]]; then exit; fi; done';
      return spawnSync(
        "bash",
        [
          "-c",
          `"$1" 2>&1 | { ${hangUp}; }; exit "\${PIPESTATUS[0]}"`,
          "bash",
          join(repository, "deploy/remote-deploy.sh"),
        ],
        {
          env: {
            ...environment(),
            ...env,
            LOST_CONNECTION: step,
            SSH_ORIGINAL_COMMAND: `start ${SECOND}`,
          },
          input: settings(SETTINGS).stdout,
        },
      );
    }

    // A run cancelled on GitHub ends the connection too, and must not go live.
    it("then a new version that is still being built does not start", async () => {
      expect(deployThenHangUp("build", {}).status).not.toBe(0);

      expect(await fileInHome("running.commit")).toBe(`${FIRST}\n`);
      expect(await fileInHome("voice-crm-agent/DEPLOYED_COMMIT")).toBe(`${FIRST}\n`);
    });

    it("then a new version that is taking over still does", async () => {
      expect(deployThenHangUp("up", {}).status).toBe(0);

      expect(await fileInHome("running.commit")).toBe(`${SECOND}\n`);
      expect(await fileInHome("voice-crm-agent/DEPLOYED_COMMIT")).toBe(`${SECOND}\n`);
    });

    it("then the last healthy one still comes back, and the reason is on the machine", async () => {
      expect(deployThenHangUp("up", { UNHEALTHY: SECOND }).status).not.toBe(0);

      expect(await fileInHome("running.commit")).toBe(`${FIRST}\n`);
      await expect.poll(() => fileInHome("voice-crm-deploy.log")).toContain(`${FIRST} runs again`);
    });
  });

  describe("when a second version replaces the first", () => {
    it("then the first is kept without its secrets", async () => {
      deploy(FIRST, { ...SETTINGS, GEMINI_API_KEY: "a-key" });
      deploy(SECOND, SETTINGS);

      expect(await fileInHome("voice-crm-agent/DEPLOYED_COMMIT")).toBe(`${SECOND}\n`);
      expect(await fileInHome("voice-crm-agent.previous/DEPLOYED_COMMIT")).toBe(`${FIRST}\n`);
      expect(await fileInHome("voice-crm-agent.previous/.env")).toBeUndefined();
    });
  });

  describe("when a third version replaces the second", () => {
    it("then only the second is kept, without its secrets", async () => {
      for (const commit of [FIRST, SECOND, THIRD]) {
        deploy(commit, SETTINGS);
      }

      expect(await fileInHome("voice-crm-agent.previous/DEPLOYED_COMMIT")).toBe(`${SECOND}\n`);
      const kept = await readdir(join(home, "voice-crm-agent.previous"), { recursive: true });
      expect(kept.filter((path) => basename(path) === ".env")).toEqual([]);
    });
  });

  describe("when a start names another commit than the one unpacked", () => {
    it("then nothing starts", async () => {
      sendSources(FIRST);

      expect(request(`start ${SECOND}`, settings(SETTINGS).stdout).status).not.toBe(0);
      expect(await started()).toBe(false);
    });
  });

  describe("when an archive is cut short", () => {
    it("then nothing of it stays on the machine", async () => {
      expect(request(`source ${FIRST}`, archive().subarray(0, 200)).status).not.toBe(0);

      expect(
        (await readdir(home)).filter((name) => /^(release|voice-crm-agent)/.test(name)),
      ).toEqual([]);
    });
  });

  describe("when the key asks for anything else", () => {
    it.each(["", "bash", "start", "source abc", `start; id ${FIRST}`, `source ${FIRST}x`])(
      "then %j is refused",
      (command) => {
        // With sources that would unpack, so that only the request itself can be refused.
        expect(request(command, archive()).status).toBe(2);
      },
    );
  });
});

// The real check with the real Chromium, as `deploy/remote-deploy.sh` runs it in a new image.
describe("Given the check of a new image", { timeout: 60_000 }, () => {
  function check(settings: Record<string, string>) {
    return spawnSync(process.execPath, [join(repository, "scripts/check-image.ts")], {
      env: { PATH: process.env["PATH"] ?? "", HOME: homedir(), ...settings },
      encoding: "utf8",
    });
  }

  describe("when the settings are good and Chromium starts", () => {
    it("then the image passes", () => {
      expect(check({ DAILY_TOKEN_BUDGET: "0" }).status).toBe(0);
    });
  });

  describe("when a setting cannot be read", () => {
    it("then it is named without its value", () => {
      const refused = check({ ACCESS_CODE: "a-short-secret" });

      expect(refused.status).toBe(1);
      expect(refused.stderr).toContain("ACCESS_CODE");
      expect(refused.stdout + refused.stderr).not.toContain("a-short-secret");
    });
  });

  describe("when Chromium does not start", () => {
    it("then the image does not pass", () => {
      expect(check({ PLAYWRIGHT_BROWSERS_PATH: "/nowhere" }).status).toBe(1);
    });
  });
});

describe("Given the script that prepares a machine", () => {
  const DEPLOY_KEY = "ssh-ed25519 AAAA deploy";

  beforeEach(async () => {
    // `tee` really runs, with its own flags, but on a file in this test's home.
    await standIn(
      "sudo",
      `#!/usr/bin/env bash
echo "$*" >>"$HOME/sudo.log"
if [[ "$1" == "tee" ]]; then "\${@/#\\/*/$HOME/authorized_keys}"; fi
`,
    );
  });

  // What the last requests to sudo that name an owner or a mode for this path leave it with.
  function rightsOn(path: string, calls: string) {
    const about = calls.split("\n").filter((call) => {
      const target = call.split(" ").at(-1) ?? "";
      return (
        target === path || (/ (?:-R|--recursive) /.test(call) && path.startsWith(`${target}/`))
      );
    });
    const last = (pattern: RegExp) =>
      about.flatMap((call) => pattern.exec(call)?.[1] ?? []).at(-1) ?? "";
    return {
      owner: last(/(?:--owner |^chown (?:-\S+ )*)(\w+)/),
      // Only a number that says so rules it out: not a missing mode, nor one such as "g+w".
      othersMayWrite: !/^[0-7]?[0-7][0145][0145]$/.test(last(/(?:--mode |^chmod (?:-\S+ )*)(\S+)/)),
    };
  }

  describe("when a deploy key is allowed", () => {
    it("then that key can run only the deploy program", async () => {
      // No exit status here: the script ends by reading the host key of a machine with sshd.
      run("setup-machine.sh", [DEPLOY_KEY], {});

      const calls = (await fileInHome("sudo.log")) ?? "";
      const program = /^install .*remote-deploy\.sh (\S+)$/m.exec(calls)?.[1];
      const allowed = (await fileInHome("authorized_keys")) ?? "";
      expect(allowed.endsWith(` ${DEPLOY_KEY}\n`)).toBe(true);
      expect(allowed.replace(` ${DEPLOY_KEY}\n`, "").split(",").toSorted()).toEqual([
        `command="${program}"`,
        "restrict",
      ]);
    });

    // Whoever can change one of these gets past the forced command, and so gets the machine.
    it("then the program and the key list belong to root, and nobody else can write to them", async () => {
      run("setup-machine.sh", [DEPLOY_KEY], {});

      const calls = (await fileInHome("sudo.log")) ?? "";
      const program = /^install .*remote-deploy\.sh (\S+)$/m.exec(calls)?.[1] ?? "";
      const keyList = /^tee (\S+)$/m.exec(calls)?.[1] ?? "";
      for (const path of [program, keyList, dirname(keyList)]) {
        expect({ path, ...rightsOn(path, calls) }).toEqual({
          path,
          owner: "root",
          othersMayWrite: false,
        });
      }
    });
  });

  describe("when another deploy key is allowed later", () => {
    it("then the old key no longer works", async () => {
      run("setup-machine.sh", [DEPLOY_KEY], {});
      run("setup-machine.sh", ["ssh-ed25519 BBBB deploy"], {});

      const allowed = (await fileInHome("authorized_keys")) ?? "";
      expect(allowed).toContain("ssh-ed25519 BBBB deploy\n");
      expect(allowed).not.toContain(DEPLOY_KEY);
    });
  });

  describe("when a second key hides behind a line break", () => {
    it("then the machine is left as it was", async () => {
      const refused = run("setup-machine.sh", [`${DEPLOY_KEY}\nssh-ed25519 BBBB`], {});

      expect(refused.status).not.toBe(0);
      expect(await fileInHome("sudo.log")).toBeUndefined();
    });
  });
});

describe("Given the script that connects a machine to GitHub", () => {
  const HOST_KEY = "ssh-ed25519 AAAA";

  function connect(
    env: Record<string, string>,
    demoHost = SETTINGS.DEMO_HOST,
    sshOptions: string[] = [],
  ) {
    return run("connect-github.sh", ["admin@machine", demoHost, ...sshOptions], env);
  }

  // Runs the workflow's first step on what GitHub holds. As on GitHub, a value that nobody stored
  // is empty.
  async function checkSettings(): Promise<number | null> {
    const workflow = await readFile(join(repository, ".github/workflows/deploy.yml"), "utf8");
    const [job = "", step = ""] = workflow.split(/^ {6}- /m);
    const [header = "", script = ""] = step.split("run: |\n");
    const env: Record<string, string> = { PATH: process.env["PATH"] ?? "" };
    for (const [, name = "", kind, stored = ""] of `${job}${header}`.matchAll(
      /^ +(\w+): \$\{\{ (secrets|vars)\.(\w+) \}\}$/gm,
    )) {
      const folder = kind === "secrets" ? "secret" : "variable";
      env[name] = (await fileInHome(`github/${folder}/${stored}`)) ?? "";
    }
    return spawnSync("bash", ["-c", script], { env }).status;
  }

  function publicKeyIn(text: string | undefined): string | undefined {
    return /ssh-ed25519 [A-Za-z0-9+/=]+/.exec(text ?? "")?.[0];
  }

  beforeEach(async () => {
    // With ADMIN_KEY, the machine lets in only who offers that key.
    await standIn(
      "ssh",
      `#!/usr/bin/env bash
if [[ "$1" == "-G" ]]; then
  if [[ "$*" =~ -p\\ ([0-9]+) ]]; then port="\${BASH_REMATCH[1]}"; fi
  printf 'hostname 203.0.113.7\\nport %s\\n' "\${port:-22}"
  exit
fi
cat >/dev/null
if [[ -n "\${ADMIN_KEY:-}" && "$*" != *"-i $ADMIN_KEY "* ]]; then exit 255; fi
echo reached >>"$HOME/machine.log"
printf '%s' "\${@: -1}" >"$HOME/machine.command"
echo "Ready."
echo "${HOST_KEY}"
`,
    );
    await standIn(
      "ssh-keygen",
      `#!/usr/bin/env bash
if [[ "$*" =~ -f\\ ([^ ]+) ]]; then printf '%s' "\${BASH_REMATCH[1]}" >"$HOME/key.path"; fi
PATH="\${PATH#*:}"
exec ssh-keygen "$@"
`,
    );
    // Keeps each value as `github/<secret|variable>/<name>`, private as ssh-keygen wants a key.
    // Refuses one that is not for the `demo` environment of this repository. GH_EXIT is about that
    // environment alone: the repository's own secrets can still be listed.
    await standIn(
      "gh",
      `#!/usr/bin/env bash
if [[ "$1 $2" == "repo view" ]]; then echo owner/demo; exit; fi
if [[ "$1 $2" == "secret list" ]]; then
  if [[ "$*" == *"--env demo"* ]]; then exit "\${GH_EXIT:-0}"; fi
  exit
fi
kind="$1"; name="$3"; shift 3
while (($#)); do declare "\${1#--}=$2"; shift 2 || exit 1; done
if [[ "$env $repo" != "demo owner/demo" ]]; then exit 1; fi
umask 077
mkdir -p "$HOME/github/$kind"
if [[ -n "\${body+set}" ]]; then printf '%s' "$body"; else cat; fi >"$HOME/github/$kind/$name"
`,
    );
  });

  describe("when both the machine and GitHub can be reached", () => {
    it("then GitHub gets the address that ssh used", async () => {
      expect(connect({}).status).toBe(0);

      expect(await fileInHome("github/variable/DEPLOY_HOST")).toBe("203.0.113.7");
    });

    it("then GitHub and the machine hold keys that fit each other", async () => {
      connect({});

      const held = spawnSync(
        "ssh-keygen",
        ["-y", "-P", "", "-f", join(home, "github/secret/DEPLOY_SSH_KEY")],
        {
          encoding: "utf8",
        },
      );
      expect(held.status).toBe(0);
      expect(publicKeyIn(held.stdout)).toBe(publicKeyIn(await fileInHome("machine.command")));
      expect(await fileInHome("github/secret/DEPLOY_HOST_KEY")).toBe(HOST_KEY);
    });

    it("then the private key does not stay on the maintainer's computer", async () => {
      expect(connect({}).status).toBe(0);

      const key = (await fileInHome("key.path")) ?? "";
      expect(key).not.toBe("");
      expect(existsSync(key)).toBe(false);
    });

    it("then the printed address is the demo that GitHub will deploy", async () => {
      expect(connect({}).stdout).toContain(`https://${SETTINGS.DEMO_HOST}/\n`);
      expect(await fileInHome("github/variable/DEMO_HOST")).toBe(SETTINGS.DEMO_HOST);
    });

    it("then the workflow's check of its settings passes with what was stored", async () => {
      // Nothing is stored yet, so only an empty or missing step could pass here.
      expect(await checkSettings()).not.toBe(0);

      expect(connect({}).status).toBe(0);

      expect(await checkSettings()).toBe(0);
    });
  });

  describe("when the machine lets the maintainer in only with a key they name", () => {
    it("then it is prepared with that key", async () => {
      const options = ["-i", "/keys/machine"];

      expect(connect({ ADMIN_KEY: "/keys/machine" }, SETTINGS.DEMO_HOST, options).status).toBe(0);

      expect(publicKeyIn(await fileInHome("machine.command"))).toBeDefined();
    });
  });

  describe("when the public host name is not one a browser would send", () => {
    it("then the machine is left as it was", async () => {
      expect(connect({}, "Demo.Example").status).not.toBe(0);
      expect(await fileInHome("machine.log")).toBeUndefined();
    });
  });

  describe("when the machine answers on a port the workflow does not use", () => {
    it("then the machine is left as it was", async () => {
      expect(connect({}, SETTINGS.DEMO_HOST, ["-p", "2222"]).status).not.toBe(0);
      expect(await fileInHome("machine.log")).toBeUndefined();
    });
  });

  describe("when GitHub's environment cannot be opened", () => {
    it("then the machine keeps its old deploy key", async () => {
      expect(connect({ GH_EXIT: "1" }).status).not.toBe(0);
      expect(await fileInHome("machine.log")).toBeUndefined();
    });
  });
});
