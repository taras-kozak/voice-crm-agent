import path from "node:path";

import { describe, expect, it } from "vitest";

import { resolvePublicPath } from "./static.ts";

describe("resolvePublicPath", () => {
  const root = path.resolve("/srv/app/public");

  it.each([
    ["/", "index.html"],
    ["/styles.css", "styles.css"],
    ["/build/main.js", path.join("build", "main.js")],
    ["/build/main.js?v=2", path.join("build", "main.js")],
    ["/build/../styles.css", "styles.css"],
  ])("resolves %s inside the folder", (requestPath, expected) => {
    expect(resolvePublicPath(root, requestPath)).toBe(path.join(root, expected));
  });

  it.each([
    "/../.env",
    "/%2e%2e/package.json",
    "/..%2f..%2f.env",
    "/build/../../.env",
    "/%2e%2e%2f%2e%2e%2fetc/passwd",
    "/..\\..\\.env",
    "/%00",
    "/%E0%A4%A",
    "styles.css",
    "",
  ])("refuses %j", (requestPath) => {
    expect(resolvePublicPath(root, requestPath)).toBeUndefined();
  });

  it("refuses a sibling folder whose name starts like the public folder", () => {
    expect(resolvePublicPath(root, "/../public-secrets/key")).toBeUndefined();
  });
});
