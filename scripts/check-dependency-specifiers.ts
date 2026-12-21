// Fails when a dependency in package.json is not an exact registry version.
import { readFile } from "node:fs/promises";

import { findInvalidSpecifiers, manifestSchema } from "./dependency-specifiers.ts";

const manifestUrl = new URL("../package.json", import.meta.url);
const manifest = manifestSchema.parse(JSON.parse(await readFile(manifestUrl, "utf8")));
const invalid = findInvalidSpecifiers(manifest);

if (invalid.length > 0) {
  console.error("Dependencies must be exact registry versions (1.2.3 or 1.2.3-beta.1):");
  for (const entry of invalid) {
    console.error(`  ${entry}`);
  }
  process.exitCode = 1;
}
