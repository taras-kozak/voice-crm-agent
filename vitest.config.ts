import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Vitest does not read .gitignore: without this, specs in local worktrees (.claude/worktrees/)
    // or scratch folders would run too.
    include: ["{src,scripts}/**/*.spec.ts"],
  },
});
