/**
 * 兼容性审计：扫描 out/ 下的 JS / CSS，检查是否还有 WebKit 13.1（macOS 10.15）无法处理的东西。
 *
 * - JS：用 acorn 以 ES2020 解析（Safari 13.1 的语法上限），解析失败即视为硬错误；
 *       再扫一遍已知缺失的运行时 API，区分「已 polyfill」与「未覆盖」。
 * - CSS：检查旧 WebKit 不支持或需要前缀的属性/选择器。
 *
 * 用法：node scripts/compat/audit.mjs [--strict]
 *   默认：JS 解析失败或出现未覆盖的 API 时退出码 1。
 */
import * as acorn from "acorn";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const OUT = path.join(ROOT, "out");

if (!fs.existsSync(OUT)) {
  console.error(`[audit] 找不到 ${OUT}，请先执行构建`);
  process.exit(1);
}

const walk = (dir, ext) => {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...walk(full, ext));
    else if (entry.name.endsWith(ext)) result.push(full);
  }
  return result;
};

/* ------------------------------- JS ------------------------------- */
const jsFiles = walk(OUT, ".js");
const parseErrors = [];

for (const file of jsFiles) {
  const code = fs.readFileSync(file, "utf8");
  for (const sourceType of ["module", "script"]) {
    try {
      acorn.parse(code, { ecmaVersion: 2020, sourceType, allowHashBang: true });
      break;
    } catch (error) {
      if (sourceType === "script") {
        const line = code.slice(0, error.pos).split("\n").length;
        parseErrors.push(
          `${path.relative(OUT, file)}:${line} ${error.message}`
        );
      }
    }
  }
}

const apiChecks = [
  { name: "structuredClone", re: /structuredClone/, polyfilled: true },
  { name: "Object.hasOwn", re: /Object\.hasOwn/, polyfilled: true },
  { name: "Array.prototype.at", re: /\.at\(/, polyfilled: true },
  {
    name: "String.prototype.replaceAll",
    re: /\.replaceAll\(/,
    polyfilled: true,
  },
  {
    name: "Array.prototype.findLast",
    re: /\.findLast(Index)?\(/,
    polyfilled: true,
  },
  { name: "Promise.any", re: /Promise\.any/, polyfilled: true },
  { name: "crypto.randomUUID", re: /randomUUID/, polyfilled: true },
  { name: "requestIdleCallback", re: /requestIdleCallback/, polyfilled: true },
  {
    name: "MediaQueryList.addEventListener",
    re: /\.addEventListener\("change"/,
    polyfilled: true,
  },
  { name: "Intl.Segmenter", re: /Intl\.Segmenter/, polyfilled: false },
  {
    name: "AbortSignal.timeout",
    re: /AbortSignal\.timeout/,
    polyfilled: false,
  },
  {
    name: "URL.canParse（Next 自带兜底）",
    re: /URL\.canParse/,
    polyfilled: true,
  },
  // Safari 13.1 已支持命名捕获组；这里的 (?< 大多来自 Next 的路由正则字符串拼接，仅提示
  {
    name: "命名捕获组 (?<...>)",
    re: /\(\?</,
    polyfilled: true,
    blocking: false,
  },
  {
    name: "querySelector 中 :has()",
    re: /querySelector\(.*:has\(/,
    polyfilled: false,
    blocking: false,
  },
];

const apiHits = [];
for (const check of apiChecks) {
  const hits = jsFiles.filter((file) =>
    check.re.test(fs.readFileSync(file, "utf8"))
  );
  if (hits.length > 0) {
    apiHits.push({
      name: check.name,
      polyfilled: check.polyfilled,
      blocking: check.blocking !== false,
      count: hits.length,
      sample: path.relative(OUT, hits[0]),
    });
  }
}

/* ------------------------------ CSS ------------------------------ */
const cssFiles = walk(OUT, ".css");
const cssFindings = [];

const cssChecks = [
  {
    name: "flex gap（WebKit 14.1 之前无效）",
    re: /\bgap:\s*[^;}]+/,
    hint: "仅 Grid 容器安全，flex 容器需改 margin",
  },
  {
    name: "inset 简写（WebKit 14.1 之前无效）",
    re: /\binset:\s*/,
    hint: "改为 top/right/bottom/left",
  },
  { name: "aspect-ratio（Safari 15 之前无效）", re: /aspect-ratio:/ },
  { name: ":is()/:where()（Safari 14 之前无效）", re: /:(is|where)\(/ },
  { name: ":has()（Safari 15.4 之前无效）", re: /:has\(/ },
  { name: "color-mix()（Safari 16.2 之前无效）", re: /color-mix\(/ },
  { name: "dvh/svh/lvh 单位（Safari 15.4 之前无效）", re: /\d(dvh|svh|lvh)/ },
  { name: "CSS 嵌套（Safari 16.5 之前无效）", re: /&(\.|#|:|\s+\*|>)|\{&/ },
  {
    name: "backdrop-filter 缺少 -webkit- 前缀",
    re: /backdrop-filter:/,
    absent: /-webkit-backdrop-filter:/,
  },
  {
    name: "user-select 缺少 -webkit- 前缀",
    re: /user-select:/,
    absent: /-webkit-user-select:/,
  },
  { name: "@container", re: /@container/ },
  { name: "@layer", re: /@layer/ },
];

for (const file of cssFiles) {
  const code = fs.readFileSync(file, "utf8");
  for (const check of cssChecks) {
    const hit =
      check.re.test(code) && (!check.absent || !check.absent.test(code));
    if (hit) {
      cssFindings.push({
        name: check.name,
        file: path.relative(OUT, file),
        hint: check.hint ?? "",
      });
    }
  }
}

/* ------------------------------ 输出 ------------------------------ */
console.log(
  `[audit] JS 文件 ${jsFiles.length} 个，CSS 文件 ${cssFiles.length} 个\n`
);

console.log(
  `JS 语法（ES2020 / Safari 13.1 解析上限）：${parseErrors.length ? "❌ 失败" : "✅ 通过"}`
);
for (const item of parseErrors.slice(0, 30)) console.log(`  - ${item}`);

console.log(`\nJS 运行时 API：`);
for (const hit of apiHits) {
  console.log(
    `  ${hit.polyfilled ? "✅ 已 polyfill" : "❌ 未覆盖"}  ${hit.name}（${hit.count} 个文件，例：${hit.sample}）`
  );
}
if (apiHits.length === 0) console.log("  （未发现需要关注的 API）");

console.log(`\nCSS：`);
if (cssFindings.length === 0) {
  console.log("  ✅ 未发现旧 WebKit 不支持的属性/选择器");
} else {
  const grouped = new Map();
  for (const finding of cssFindings) {
    const key = `${finding.name}${finding.hint ? `（${finding.hint}）` : ""}`;
    grouped.set(key, [...(grouped.get(key) ?? []), finding.file]);
  }
  for (const [key, files] of grouped) {
    console.log(`  ⚠️  ${key}：${files.length} 个文件，例：${files[0]}`);
  }
}

const hardFailures =
  parseErrors.length > 0 ||
  apiHits.some((hit) => !hit.polyfilled && hit.blocking);
if (hardFailures) {
  console.log("\n[audit] 存在硬性兼容问题");
  process.exit(1);
}
console.log("\n[audit] 通过");
