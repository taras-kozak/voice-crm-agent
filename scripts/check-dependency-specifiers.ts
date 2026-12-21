// Fails when a dependency in package.json is not an exact registry version.
// pnpm's blockExoticSubdeps covers transitive dependencies only, so a direct dependency from a git
// URL, a tarball or a local path, or a version range, would otherwise get in unchecked.
import { readFile } from "node:fs/promises";

const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SECTIONS = ["dependencies", "devDependencies"] as const;

type Manifest = Partial<Record<(typeof SECTIONS)[number], Record<string, string>>>;

const manifestUrl = new URL("../package.json", import.meta.url);
const manifest = JSON.parse(await readFile(manifestUrl, "utf8")) as Manifest;

const invalid = SECTIONS.flatMap((section) =>
  Object.entries(manifest[section] ?? {})
    .filter(([, specifier]) => !EXACT_VERSION.test(specifier))
    .map(([name, specifier]) => `${section}: ${name}@${specifier}`),
);

if (invalid.length > 0) {
  console.error("Dependencies must be exact registry versions (1.2.3 or 1.2.3-beta.1):");
  for (const entry of invalid) {
    console.error(`  ${entry}`);
  }
  process.exitCode = 1;
}
