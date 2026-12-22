import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Runs the deploy scripts themselves. Only the programs that reach another system are stand-ins:
// docker, ssh and gh. So is flock, which macOS does not have.

const repository = fileURLToPath(new URL("..", import.meta.url));
const FIRST = "1".repeat(40);
const SECOND = "2".repeat(40);
const SETTINGS = { ACCESS_CODE: "a-code-of-twenty-characters", DEMO_HOST: "demo.example" };

// Writes down each request. `compose run` does what the container would do with the server's
// settings: runs the given code on this repository's sources, with the values of `.env`.
const DOCKER = `#!/usr/bin/env bash
echo "$*" >>"$HOME/docker.log"
if [[ "$1 $2" == "compose up" ]]; then
  cp .env "$HOME/started.env"
  exit "\${UP_EXIT:-0}"
fi
if [[ "$1 $2" == "compose run" ]]; then
  set -a; . ./.env; HOST=0.0.0.0; set +a
  code="\${@: -1}"
  exec node --input-type=module -e "\${code//\\/app\\//$REPOSITORY}"
fi
`;

let home: string;
let bin: string;

function run(script: string, args: string[], env: Record<string, string>, input?: Buffer | string) {
  const { status, stdout, stderr } = spawnSync(join(repository, "deploy", script), args, {
    env: {
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
      HOME: home,
      REPOSITORY: repository,
      ...env,
    },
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

describe("Given the machine's deploy program", () => {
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
      const values = { ...SETTINGS, ANTHROPIC_API_KEY: 'k$HOME "x"', DAILY_TOKEN_BUDGET: "0" };

      expect(deploy(FIRST, values).status).toBe(0);

      const env = (await fileInHome("started.env")) ?? "";
      expect(env).toContain(`ANTHROPIC_API_KEY='k$HOME "x"'\n`);
      expect(env).toContain("DAILY_TOKEN_BUDGET='0'\n");
      expect(env).not.toContain("VIDEO_URL");
      expect(await fileInHome("voice-crm-agent/DEPLOYED_COMMIT")).toBe(`${FIRST}\n`);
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
    it("then it was built, then read its settings, and has to become healthy", async () => {
      deploy(FIRST, SETTINGS);

      const calls = ((await fileInHome("docker.log")) ?? "").split("\n");
      expect(calls[0]).toMatch(/^compose build/);
      expect(calls[1]).toMatch(/^compose run/);
      expect(calls[2]).toMatch(/^compose up .*--wait( |$)/);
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
  });

  describe("when the connection breaks between two settings", () => {
    it("then nothing starts", async () => {
      sendSources(FIRST);

      const cut = request(`start ${FIRST}`, "ACCESS_CODE='a-code-of-twenty-characters'\n");

      expect(cut.status).not.toBe(0);
      expect(await started()).toBe(false);
      expect(await fileInHome("voice-crm-agent.next/.env")).toBeUndefined();
    });
  });

  describe("when the server cannot read a setting", () => {
    it("then the running containers are not replaced", async () => {
      const refused = deploy(FIRST, { ...SETTINGS, DAILY_TOKEN_BUDGET: "2M" });

      expect(refused.status).not.toBe(0);
      expect(refused.stderr).toContain("DAILY_TOKEN_BUDGET");
      expect(await started()).toBe(false);
    });
  });

  describe("when a new version does not become healthy", () => {
    it("then the last healthy one stays the current one", async () => {
      deploy(FIRST, SETTINGS);

      expect(deploy(SECOND, SETTINGS, { UP_EXIT: "1" }).status).not.toBe(0);

      expect(await fileInHome("voice-crm-agent/DEPLOYED_COMMIT")).toBe(`${FIRST}\n`);
    });
  });

  describe("when a second version replaces the first", () => {
    it("then the first is kept without its secrets", async () => {
      deploy(FIRST, { ...SETTINGS, ANTHROPIC_API_KEY: "a-key" });
      deploy(SECOND, SETTINGS);

      expect(await fileInHome("voice-crm-agent/DEPLOYED_COMMIT")).toBe(`${SECOND}\n`);
      expect(await fileInHome("voice-crm-agent.previous/DEPLOYED_COMMIT")).toBe(`${FIRST}\n`);
      expect(await fileInHome("voice-crm-agent.previous/.env")).toBeUndefined();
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
    it.each(["", "bash", "start", "source abc", `start; id ${FIRST}`])(
      "then %j is refused",
      (command) => {
        expect(request(command).status).toBe(2);
      },
    );
  });
});

describe("Given the script that connects a machine to GitHub", () => {
  function connect(env: Record<string, string>) {
    return run("connect-github.sh", ["admin@machine", "demo.example"], env);
  }

  beforeEach(async () => {
    await standIn(
      "ssh",
      `#!/usr/bin/env bash
if [[ "$1" == "-G" ]]; then printf 'hostname 203.0.113.7\\nport %s\\n' "\${SSH_PORT:-22}"; exit; fi
cat >/dev/null
echo reached >>"$HOME/machine.log"
echo "ssh-ed25519 AAAA"
`,
    );
    await standIn(
      "gh",
      `#!/usr/bin/env bash
if [[ "$1 $2" == "repo view" ]]; then echo owner/demo; exit; fi
if [[ "$1 $2" == "secret list" ]]; then exit "\${GH_EXIT:-0}"; fi
echo "$*" >>"$HOME/gh.log"
`,
    );
  });

  describe("when both the machine and GitHub can be reached", () => {
    it("then GitHub gets the address that ssh used", async () => {
      expect(connect({}).status).toBe(0);

      expect(await fileInHome("gh.log")).toContain(
        "DEPLOY_HOST --env demo --repo owner/demo --body 203.0.113.7",
      );
    });
  });

  describe("when the machine answers on a port the workflow does not use", () => {
    it("then the machine is left as it was", async () => {
      expect(connect({ SSH_PORT: "2222" }).status).not.toBe(0);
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
