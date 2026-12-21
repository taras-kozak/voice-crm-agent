import { z } from "zod";

// pnpm's blockExoticSubdeps covers transitive dependencies only, so a direct dependency from a git
// URL, a tarball or a local path, or a version range, would otherwise get in unchecked. pnpm
// installs every section below, optionalDependencies and peerDependencies included.
const dependencySections = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;

// An exact registry version: 1.2.3 or 1.2.3-beta.1. Build metadata (+abc) is rejected: the
// registry strips it, so it never names a published version.
const exactVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const specifierMap = z.record(z.string(), z.string()).optional();

export const manifestSchema = z.object({
  dependencies: specifierMap,
  devDependencies: specifierMap,
  optionalDependencies: specifierMap,
  peerDependencies: specifierMap,
});

export type Manifest = z.infer<typeof manifestSchema>;

/** Returns one `section: name@specifier` entry for each dependency that is not an exact version. */
export function findInvalidSpecifiers(manifest: Manifest): string[] {
  return dependencySections.flatMap((section) =>
    Object.entries(manifest[section] ?? {})
      .filter(([, specifier]) => !exactVersion.test(specifier))
      .map(([name, specifier]) => `${section}: ${name}@${specifier}`),
  );
}
