import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // 試験の多くは git や CLI の子プロセスを待つので、2 つまでは並べても 1 件ごとの時間は大きく伸びない。
    // 4 つでは git を多く起動する試験が既定の 5 秒を超えることがある。
    maxWorkers: 2,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["src/**/*.ts"],
      exclude: ["src/**/__tests__/**"],
      thresholds: {"lines":84,"statements":84,"functions":89,"branches":81},
    },
  },
});
