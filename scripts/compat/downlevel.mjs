/**
 * 构建后降级：把 Next.js 15 的打包产物语法降级到 Safari 13.1 / WebKit 13.1 能解析的水平。
 *
 * 背景：Next.js 15 内置的编译目标是「现代浏览器」（Chrome 111 / Safari 16.4 这一档），
 * 其产物里会出现 ??= 、||= 、#私有字段、静态块等 ES2021/ES2022 语法，
 * 而 macOS 10.15 的 WebKit 停留在 Safari 13.1 水平，直接 SyntaxError 白屏。
 * Next 15 已移除 browserslist 支持，因此只能在这里对 out/ 做一次 esbuild 降级。
 *
 * 这个脚本由 npm run build 自动调用（也即 tauri 的 beforeBuildCommand 会触发）。
 */
import * as esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const OUT = path.join(ROOT, "out");
// ES2020 = Safari 13.1 支持的语法上限；只需把 ES2021/ES2022 语法降下来
const TARGET = ["es2020"];

if (!fs.existsSync(OUT)) {
  console.error(`[downlevel] 找不到 ${OUT}，请先执行 next build`);
  process.exit(1);
}

const walk = (dir) => {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...walk(full));
    else if (entry.name.endsWith(".js")) result.push(full);
  }
  return result;
};

const files = walk(OUT);
let changed = 0;
let failed = 0;
let bytesIn = 0;
let bytesOut = 0;

for (const file of files) {
  const code = fs.readFileSync(file, "utf8");
  bytesIn += code.length;
  try {
    const result = await esbuild.transform(code, {
      target: TARGET,
      // 不转换模块类型、不改写标识符，只做语法降级，尽量降低对 webpack 运行时的干扰
      minifyWhitespace: true,
      minifyIdentifiers: false,
      minifySyntax: false,
      legalComments: "none",
      charset: "utf8",
      loader: "js",
    });
    bytesOut += result.code.length;
    if (result.code !== code) {
      fs.writeFileSync(file, result.code, "utf8");
      changed += 1;
    }
  } catch (error) {
    failed += 1;
    console.error(
      `[downlevel] 处理失败：${path.relative(OUT, file)}: ${error.message}`
    );
  }
}

console.log(
  `[downlevel] target=${TARGET.join(",")} 文件 ${files.length} 个，改写 ${changed} 个，失败 ${failed} 个，` +
    `体积 ${(bytesIn / 1024 / 1024).toFixed(1)}MB -> ${(bytesOut / 1024 / 1024).toFixed(1)}MB`
);

if (failed > 0) {
  process.exit(1);
}
