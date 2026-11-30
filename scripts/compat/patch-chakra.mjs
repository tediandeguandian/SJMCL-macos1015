/**
 * 修补 Chakra UI 内部仍在使用的「旧 WebKit 不支持」写法（postinstall 自动执行）。
 *
 * 目前只有一处需要处理：Popper（Menu / Popover / Tooltip 的浮层容器）给浮层写的是
 * React 内联样式 `inset: "0 auto auto 0"`，而 `inset` 简写直到 Safari 14.1 才支持。
 * 旧 WebKit 会在解析内联样式时直接丢弃这条声明，导致浮层缺少 top/left 基准，
 * 位置出现偏移。
 *
 * SJMCL 界面只有 LTR 语言，因此 `inset: 0 auto auto 0` 等价于 `top: 0; left: 0`。
 *
 * 脚本是幂等的；Chakra 版本变动导致匹配不到时会显式告警（提示人工确认），而不是静默跳过。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CHAKRA = path.join(ROOT, "node_modules/@chakra-ui/react");
const FILES = [
  "dist/esm/popper/use-popper.mjs",
  "dist/cjs/popper/use-popper.cjs",
];

if (!fs.existsSync(CHAKRA)) {
  console.log("[patch-chakra] 未安装 @chakra-ui/react，跳过");
  process.exit(0);
}

const version = JSON.parse(
  fs.readFileSync(path.join(CHAKRA, "package.json"), "utf8")
).version;
const majorMinor = version.split(".").slice(0, 2).join(".");

let patched = 0;
let already = 0;
let missing = 0;

for (const relative of FILES) {
  const file = path.join(CHAKRA, relative);
  if (!fs.existsSync(file)) continue;

  const code = fs.readFileSync(file, "utf8");
  // 匹配 `inset: "0 auto auto 0"`（可能带分号 / 尾随空格）
  const pattern = /inset:\s*"0 auto auto 0"/;

  if (!pattern.test(code)) {
    if (/top:\s*"0",\s*left:\s*"0"/.test(code)) {
      already += 1;
    } else {
      missing += 1;
      console.warn(
        `[patch-chakra] ⚠️ ${relative} 中未找到待替换的 inset 声明（Chakra ${version}），请人工确认`
      );
    }
    continue;
  }

  fs.writeFileSync(file, code.replace(pattern, 'top: "0", left: "0"'), "utf8");
  patched += 1;
}

console.log(
  `[patch-chakra] Chakra ${version}（${majorMinor}.x）：本次修补 ${patched} 个文件，已修补 ${already} 个，未匹配 ${missing} 个`
);
