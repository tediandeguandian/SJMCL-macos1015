/**
 * 一次性 codemod：把 Chakra 的 Stack / HStack / VStack / Wrap / WrapItem
 * 替换为 WebKit 13.1 兼容实现（margin 版），其余命名保持从 @chakra-ui/react 引入。
 *
 * 用法：node scripts/compat/rewrite-layout-imports.mjs [--dry-run]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const SRC = path.join(ROOT, "src");
const COMPAT = ["Stack", "HStack", "VStack", "Wrap", "WrapItem"];
const COMPAT_MODULE = "@/compat/chakra-layout";
const DRY = process.argv.includes("--dry-run");

const walk = (dir) => {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
};

const importRe = /import\s*\{([^}]*)\}\s*from\s*"@chakra-ui\/react";?/s;

let touched = 0;
for (const file of walk(SRC)) {
  const source = fs.readFileSync(file, "utf8");
  const match = source.match(importRe);
  if (!match) continue;

  const names = match[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const moved = names.filter((n) => COMPAT.includes(n));
  if (moved.length === 0) continue;

  const kept = names.filter((n) => !COMPAT.includes(n));
  const chakraImport =
    kept.length > 0
      ? `import { ${kept.join(", ")} } from "@chakra-ui/react";`
      : "";
  const compatImport = `import { ${moved.join(", ")} } from "${COMPAT_MODULE}";`;

  const replacement = [chakraImport, compatImport].filter(Boolean).join("\n");
  let next = source.replace(match[0], replacement);

  // 兼容层组件由 chakra.div 承载，需要 chakra 工厂；源文件通常已引入其他 chakra 组件，
  // 若没有 import 也没有任何组件使用（极少见），仍可正常编译。
  if (next === source) continue;

  touched += 1;
  if (DRY) {
    console.log(`[dry] ${path.relative(ROOT, file)}: ${moved.join(", ")}`);
  } else {
    fs.writeFileSync(file, next, "utf8");
    console.log(`rewrite ${path.relative(ROOT, file)}: ${moved.join(", ")}`);
  }
}
console.log(`done, ${touched} file(s)`);
