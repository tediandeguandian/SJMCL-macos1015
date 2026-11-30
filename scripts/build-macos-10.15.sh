#!/usr/bin/env bash
#
# 在 macOS 上构建最低兼容 10.15 (Catalina) 的 SJMCL dmg。
# 必须在一台 macOS 机器（或 GitHub Actions 的 macOS runner）上执行：
# dmg 的生成依赖 hdiutil / codesign / xcrun 等 Apple 工具链，Linux 与 Windows 无法产出可用的 dmg。
#
# 用法：
#   ./scripts/build-macos-10.15.sh              # 默认构建 Intel(x86_64) 版本，兼容 10.15
#   ./scripts/build-macos-10.15.sh --universal  # 构建 x86_64 + arm64 通用包（arm64 切片实际要求 11.0+）
#
set -euo pipefail

cd "$(dirname "$0")/.."

UNIVERSAL=0
if [[ "${1:-}" == "--universal" ]]; then
  UNIVERSAL=1
fi

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "❌ 该脚本只能在 macOS 上运行（当前系统：$(uname -s)）" >&2
  exit 1
fi

# ---- 1. 部署目标：所有编译单元都不高于 10.15 ----
export MACOSX_DEPLOYMENT_TARGET=10.15
export CFLAGS="-mmacosx-version-min=10.15 ${CFLAGS:-}"
export CXXFLAGS="-mmacosx-version-min=10.15 ${CXXFLAGS:-}"

if [[ "$UNIVERSAL" == "1" ]]; then
  TARGET_ARGS=(--target universal-apple-darwin)
  RUST_TARGETS=(x86_64-apple-darwin aarch64-apple-darwin)
else
  TARGET_ARGS=(--target x86_64-apple-darwin)
  RUST_TARGETS=(x86_64-apple-darwin)
fi

# ---- 2. 依赖 ----
command -v node >/dev/null || { echo "缺少 node"; exit 1; }
command -v cargo >/dev/null || { echo "缺少 Rust（https://rustup.rs）"; exit 1; }

rustup target add "${RUST_TARGETS[@]}"

if [[ -f package-lock.json ]]; then
  npm ci
else
  npm install
fi

# ---- 3. 前端：静态导出 + 语法降级 + 兼容审计 ----
# npm run build 内部已是 `next build && node scripts/compat/downlevel.mjs`
npm run build
npm run compat:audit

# ---- 4. Rust / Tauri 打包 ----
npx tauri build "${TARGET_ARGS[@]}" --bundles dmg

# ---- 5. 校验产物 ----
BUNDLE_DIR="src-tauri/target"
if [[ "$UNIVERSAL" == "1" ]]; then
  BUNDLE_DIR="$BUNDLE_DIR/universal-apple-darwin/release/bundle"
else
  BUNDLE_DIR="$BUNDLE_DIR/x86_64-apple-darwin/release/bundle"
fi

APP_PATH="$BUNDLE_DIR/macos/SJMCL.app"
DMG_PATH="$(ls "$BUNDLE_DIR"/dmg/*.dmg | head -n 1)"

echo "== 校验 $APP_PATH =="
plutil -extract LSMinimumSystemVersion raw "$APP_PATH/Contents/Info.plist" | sed 's/^/LSMinimumSystemVersion = /'
echo "-- 二进制最低系统版本 --"
otool -l "$APP_PATH/Contents/MacOS/SJMCL" | awk '/LC_BUILD_VERSION|LC_VERSION_MIN_MACOSX/{flag=1} flag&&/minos|version/{print; flag=0}'
echo "-- 架构 --"
lipo -info "$APP_PATH/Contents/MacOS/SJMCL"

echo
echo "✅ 完成：$DMG_PATH"
echo "   未签名版本在 10.15 上首次打开需右键「打开」，或执行："
echo "   xattr -dr com.apple.quarantine /Applications/SJMCL.app"
