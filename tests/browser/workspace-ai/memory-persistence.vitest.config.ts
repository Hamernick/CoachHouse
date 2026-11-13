import { defineConfig } from "vitest/config"
import base from "../../../vitest.config"

export default defineConfig({ ...base, test: { ...base.test,
  include: ["tests/browser/workspace-ai/memory-persistence.test.ts"], maxWorkers: 1,
  testTimeout: 60000, hookTimeout: 60000,
} })
