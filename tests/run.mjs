// 测试入口：把 TypeScript 测试连同源码打包到临时目录后运行。
// obsidian 模块被替换为 tests/obsidian-stub.ts，因此不需要真实的 Obsidian 或网络。

import esbuild from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(tmpdir(), "vs-test-"));
const outFile = join(outDir, "test.mjs");

try {
  await esbuild.build({
    entryPoints: [join(root, "tests/llm.test.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node18",
    outfile: outFile,
    alias: { obsidian: join(root, "tests/obsidian-stub.ts") },
    logLevel: "error",
  });
  await import(pathToFileURL(outFile).href);
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
