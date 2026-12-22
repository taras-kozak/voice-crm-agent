import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it, vi } from "vitest";

import { connectClaude } from "./claude.ts";
import { until } from "./testing/harness.ts";

const SERVER_KEY = "sk-ant-server-key-for-this-test-only";
const VISITOR_KEY = "sk-ant-visitor-key-for-this-test-only";
/** The text of every error the fake API answers with. */
const API_ERROR_TEXT = "api-error-text-for-this-test-only";

interface LogLine {
  event: string;
  fields: Record<string, string | number | boolean>;
}

/** The Claude API's model list, as far as the credential check uses it. */
interface FakeApi {
  baseURL: string;
  /** The key each request carried, in order. */
  keysSeen: string[];
  /** The status the next requests get: 200 lists models, 0 never answers, else an error. */
  answer: (status: number) => void;
}

let api: Server | undefined;

async function givenApi(status: number): Promise<FakeApi> {
  let current = status;
  const keysSeen: string[] = [];
  api = createServer((request, response) => {
    keysSeen.push(String(request.headers.authorization).replace(/^Bearer /, ""));
    if (current === 0) {
      return;
    }
    const body =
      current === 200
        ? { data: [], has_more: false, first_id: null, last_id: null }
        : { type: "error", error: { type: "api_error", message: API_ERROR_TEXT } };
    response.writeHead(current, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => {
    api?.listen(0, "127.0.0.1", resolve);
  });
  const { port } = api.address() as AddressInfo;
  return {
    baseURL: `http://127.0.0.1:${port}`,
    keysSeen,
    answer: (next) => {
      current = next;
    },
  };
}

function connect(fake: FakeApi, logs: LogLine[]) {
  return connectClaude(
    (event, fields = {}) => {
      logs.push({ event, fields });
    },
    { baseURL: fake.baseURL, apiKey: SERVER_KEY },
  );
}

afterEach(async () => {
  vi.useRealTimers();
  await new Promise((resolve) => {
    api?.close(resolve);
    api?.closeAllConnections();
  });
  api = undefined;
});

describe("Given the Claude API cannot be reached when the server starts", () => {
  describe("when it answers again before the next call without a key", () => {
    it("then that call finds the server's credential", async () => {
      const fake = await givenApi(503);
      const logs: LogLine[] = [];
      const claude = await connect(fake, logs);

      fake.answer(200);

      expect(await claude.hasServerCredential()).toBe(true);
      expect(logs.map((line) => line.event)).toEqual(["server_credential_unchecked"]);
    });
  });
});

describe("Given the Claude API refuses the server's credential", () => {
  describe("when calls without a key arrive", () => {
    it("then each needs the visitor's key, the API is asked once, and the log says how to fix it", async () => {
      const fake = await givenApi(401);
      const logs: LogLine[] = [];
      const claude = await connect(fake, logs);

      const answers = [await claude.hasServerCredential(), await claude.hasServerCredential()];

      expect(answers).toEqual([false, false]);
      expect(fake.keysSeen).toHaveLength(1);
      expect(logs).toHaveLength(1);
      expect(logs[0]?.event).toBe("server_credential_missing");
      expect(logs[0]?.fields["hint"]).toContain("ant auth login");
      expect(logs[0]?.fields["hint"]).toContain("ANTHROPIC_API_KEY");
    });
  });
});

describe("Given a server with a working credential", () => {
  describe("when a visitor's key is checked", () => {
    it.each([
      { status: 200, result: "ok" },
      { status: 401, result: "rejected" },
      { status: 403, result: "rejected" },
      { status: 503, result: "unreachable" },
    ])("then an answer of $status means $result, asked with that key only", async (row) => {
      const fake = await givenApi(200);
      const claude = await connect(fake, []);
      fake.answer(row.status);

      const result = await claude.checkKey(VISITOR_KEY, AbortSignal.any([]));

      expect(result).toBe(row.result);
      expect(fake.keysSeen).toEqual([SERVER_KEY, VISITOR_KEY]);
    });

    it("then a check that got no verdict is logged with its status, without the key or the API's text", async () => {
      const fake = await givenApi(200);
      const logs: LogLine[] = [];
      const claude = await connect(fake, logs);
      fake.answer(503);

      await claude.checkKey(VISITOR_KEY, AbortSignal.any([]));

      expect(logs.map((line) => line.event)).toEqual(["visitor_key_unchecked"]);
      expect(logs[0]?.fields["status"]).toBe(503);
      expect(JSON.stringify(logs)).not.toContain(VISITOR_KEY);
      expect(JSON.stringify(logs)).not.toContain(API_ERROR_TEXT);
    });
  });
});

describe("Given a key check the Claude API does not answer", () => {
  describe("when the call it belongs to is gone", () => {
    it("then the check stops at once and is not logged as a failure", async () => {
      const fake = await givenApi(200);
      const logs: LogLine[] = [];
      const claude = await connect(fake, logs);
      fake.answer(0);
      const leaving = new AbortController();

      const result = claude.checkKey(VISITOR_KEY, leaving.signal);
      await until(() => fake.keysSeen.length === 2);
      leaving.abort();

      expect(await result).toBe("unreachable");
      expect(logs).toEqual([]);
    });
  });

  describe("when 10 seconds have passed", () => {
    it("then the check gives up", async () => {
      const fake = await givenApi(200);
      const claude = await connect(fake, []);
      fake.answer(0);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

      const result = claude.checkKey(VISITOR_KEY, AbortSignal.any([]));
      await vi.waitFor(() => {
        expect(fake.keysSeen).toHaveLength(2);
      });
      await vi.advanceTimersByTimeAsync(10_000);

      expect(await result).toBe("unreachable");
    });
  });
});
