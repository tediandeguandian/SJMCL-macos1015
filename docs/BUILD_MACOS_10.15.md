# 让 SJMCL 在 macOS 10.15 (Catalina) 上运行并打包 dmg

本文记录「把 SJMCL 裁剪到旧版 WebKit 可用」的全部改动、可复现的构建方式，以及无法在
Linux/Windows 上完成的部分。

## 0. 先明确一件事：dmg 只能在 macOS 上生成

Tauri 的 macOS 打包依赖 Apple 工具链（`xcrun`、`codesign`、`hdiutil`、`xcrun stapler`），
并且 `.app` 内需要链接 `WebKit.framework`、`AppKit` 等系统框架。Linux/Windows 上即使装了
`osxcross` 也只能勉强产出二进制，无法生成合法 dmg，也无法保证 Frameworks 链接正确。
因此：**源码改造可以在这里完成，最终 dmg 必须在 macOS 机器或 GitHub Actions 的 macOS
runner 上产出**，仓库里已提供一条命令的脚本与 CI 工作流（见第 4 节）。

## 1. 兼容基线

macOS 10.15 的 WKWebView 使用系统 WebKit，无法单独升级，其能力下限等价于 **Safari 13.1**
（Catalina 最后一版 Safari 为 15.6.1，配置较低/未升级的机器则停留在 13.x）。
所以全部改造以「Safari 13.1 能跑」为验收线，比只满足 15.6 更安全。

Tauri v2 官方要求的最低 macOS 版本本身就是 10.15，因此运行框架层面没有额外障碍，
问题全部集中在前端产物与 WebKit 特性支持上。

## 2. 改造清单

### 2.1 JS 语法：Next 15 的产物比 10.15 的解析器新

Next.js 15 内置编译目标是现代浏览器档位（Chrome 111 / Safari 16.4），并且**已经移除
browserslist 支持**，所以只加 `browserslist` 字段完全无效。原始构建产物里存在：

- `??=`、`||=`、`&&=`（逻辑赋值，ES2021，Safari 14+）
- `#private` 类字段、静态块（ES2022，Safari 14.1+/16.4+）

任一出现，WebKit 在解析阶段就 `SyntaxError`，表现为「白屏、无任何界面」。

解决方式：`npm run build` 末尾追加 `scripts/compat/downlevel.mjs`，用 esbuild 把 `out/`
下全部 JS 重新打印到 `target: es2020`（正好等于 Safari 13.1 的语法上限），只降语法、
不改模块结构与标识符。

### 2.2 JS API：缺失的运行时能力

`src/compat/polyfill-source.ts` 会被 `pages/_document.tsx` 以 inline `<script>` 注入到每个
页面 `<head>` 最前面（早于所有打包产物），补齐：

`Array/String.prototype.at`、`Object.hasOwn`、`String.prototype.replaceAll`、
`Array.prototype.findLast/findLastIndex`、`Promise.any`、`structuredClone`、`queueMicrotask`、
`requestIdleCallback/cancelIdleCallback`、`MediaQueryList.addEventListener`（旧 WebKit 只有
`addListener`）、`crypto.randomUUID`、`scrollTo/scrollBy` 的 options 形式。

另外 `contexts/config.tsx` 里对 `matchMedia` 的监听改为 `addEventListener ?? addListener` 双路径，
即使 polyfill 未生效也不会抛错。

### 2.3 CSS：旧 WebKit 不认识的写法

| 写法 | 旧 WebKit 行为 | 处理 |
| --- | --- | --- |
| `inset: 0`（liquid-glass / shine） | 属性被丢弃，绝对定位元素塌陷 | 展开为 `top/right/bottom/left: 0` |
| CSS 嵌套（`& *`） | 整块被丢弃 | 展开成独立选择器 `.content-full-y *` |
| `-webkit-backdrop-filter` 缺失 | 毛玻璃效果消失（仅剩半透明底色） | 补齐 `-webkit-` 前缀 |
| `-webkit-user-select` 缺失 | 拖选/光标行为异常 | 补齐前缀 |
| `padding-inline` | 旧版逻辑属性支持不完整 | 改为 `padding-left/right` |

### 2.4 布局：Chakra 的 flex `gap` 是最大的一块

Chakra UI v2.10 的 `Stack`/`HStack`/`VStack`/`Wrap` 全部用 flex 容器的 `gap` 实现间距，
而 flex `gap` 直到 **Safari 14.1 / WebKit 14.1** 才支持。在 13.1 上不会报错，但所有
Stack 的间距会整体失效——界面元素糊在一起，属于「能开但没法用」。

解决方式：`src/compat/chakra-layout.tsx` 用 margin 方案重写这几个组件（`& > *:not(style) ~ *:not(style)`
加 margin；`Wrap` 用子元素 margin + 容器负 margin，避免末列间距参与换行计算），API 与
Chakra 原组件保持一致（`spacing`/`spacingX`/`spacingY`/`direction`/`align`/`justify`/`wrap`）。

配套的一次性 codemod `scripts/compat/rewrite-layout-imports.mjs` 已执行完毕，79 个文件的
import 来源换成 `@/compat/chakra-layout`；其余 Chakra 组件仍从 `@chakra-ui/react` 引入。

零散修补：3 处显式 `gap` 的 HStack 改为 `spacing`；`chakra-theme.ts` 里 Modal footer 的
`gap: 3` 改为子元素 `marginLeft`。

`Grid`/`SimpleGrid` 的 `gap` 不受影响（Grid gap 从 Safari 10.1 起就支持），未改动。

### 2.5 Chakra 内部遗留的 `inset` 简写

Chakra 的 Popper（Menu / Popover / Tooltip 的浮层容器）给浮层写的是内联样式
`inset: "0 auto auto 0"`。内联样式不经过我们的样式表，`inset` 简写在 Safari 14.1
之前会被直接丢弃，浮层失去 top/left 基准、位置偏移。

`scripts/compat/patch-chakra.mjs` 在 `postinstall` 阶段把它改写成等价的 `top: 0; left: 0`
（SJMCL 只有 LTR 界面，等价成立），脚本幂等，匹配不到会显式告警提示人工确认。

顺带核查过 Chakra 其他逻辑属性：`insetStart/insetEnd` 在 styled-system 里对 LTR 已经
落到物理 `left/right`，不需要额外处理；`Indicator` 组件用到 `inset-block-*` 与 `translate`，
但本项目未使用该组件，未改动。

### 2.6 打包：最低系统版本

`src-tauri/tauri.conf.json`：

```json
"bundle": { "macOS": { "minimumSystemVersion": "10.15.0" } }
```

这一项会同时写入 `Info.plist` 的 `LSMinimumSystemVersion` 与编译期 `MACOSX_DEPLOYMENT_TARGET`。
构建脚本另外显式导出 `MACOSX_DEPLOYMENT_TARGET=10.15` 与 `CFLAGS/CXXFLAGS=-mmacosx-version-min=10.15`，
保证所有 C 依赖（zip、openssl 之类）不会悄悄按高版本编译。

## 3. 已知取舍

- **架构**：x86_64 切片最低 10.15；arm64 切片受 Apple 限制最低 11.0。只出 Intel dmg 才是
  纯粹的 10.15 兼容；`--universal` 打出来的通用包在 Intel 机器上仍然走 x86_64 切片可用。
- **签名**：默认不打签名/公证（需要 Apple 开发者证书）。Catalina 对未签名应用会拦截，
  首次打开需右键「打开」，或 `xattr -dr com.apple.quarantine /Applications/SJMCL.app`。
- **3D 皮肤预览**：`three@0.156` 仍支持 WebGL1 回退，13.1 没有 WebGL2 也能渲染；若后续升级
  到 `three >= 0.163`（只支持 WebGL2）会直接黑屏，因此**不要升级 three/skinview3d**。
- **毛玻璃**：`-webkit-backdrop-filter` 在 10.15 可用，但 Linux GTK WebKit 的渲染 bug 与本项无关。
- `overscroll-behavior` 在 13.1 被忽略（仅影响橡皮筋滚动），保留无害。

## 4. 怎么构建出 dmg

### 方式 A：GitHub Actions（推荐，无需 Mac）

仓库内 `.github/workflows/build-macos-10.15.yml`，在 Actions 里手动 `Run workflow` 即可，
产物是 `SJMCL-macos10.15-dmg` artifact（Intel / x86_64，`LSMinimumSystemVersion=10.15.0`）。

### 方式 B：手头有 Mac

```bash
curl -L https://github.com/SJMC-Dev/SJMCL/archive/refs/heads/main.tar.gz | tar xz
# 打上本仓库的改造补丁，或直接用改造后的源码目录
npm ci
./scripts/build-macos-10.15.sh            # Intel 版；加 --universal 出通用包
```

脚本内部依次执行：`npm ci` → `npm run build`（含语法降级）→ `npm run compat:audit` →
`npx tauri build --target x86_64-apple-darwin --bundles dmg` → `plutil`/`otool`/`lipo` 校验。

产物路径：`src-tauri/target/x86_64-apple-darwin/release/bundle/dmg/SJMCL_0.1.1_x64.dmg`

## 5. 验收清单

在一台 10.15 机器上装好后确认：

1. `plutil -extract LSMinimumSystemVersion raw /Applications/SJMCL.app/Contents/Info.plist` → `10.15.0`
2. `otool -l .../Contents/MacOS/SJMCL | grep -A3 LC_BUILD_VERSION` → `minos 10.15`
3. 启动后主界面正常渲染（无白屏）；侧边栏/设置页的 Stack 间距正常（不糊在一起）
4. 毛玻璃卡片有模糊背景；模态框遮罩覆盖全窗口（`inset` 修复验证点）
5. 切换系统深色模式时界面跟随（`matchMedia` polyfill 验证点）
6. 实例列表、下载页、3D 皮肤预览可交互，控制台无 `SyntaxError` / `undefined is not a function`

## 6. 文件索引

| 路径 | 作用 |
| --- | --- |
| `src/compat/polyfill-source.ts` | 旧 WebKit 缺失 API 的内联 polyfill |
| `src/compat/chakra-layout.tsx` | margin 版 Stack/HStack/VStack/Wrap（替代 flex gap） |
| `scripts/compat/downlevel.mjs` | 构建后把产物降到 ES2020 |
| `scripts/compat/audit.mjs` | 扫描产物是否还有旧 WebKit 不认的语法/属性 |
| `scripts/compat/rewrite-layout-imports.mjs` | import 批量改写（已执行，留档复现） |
| `scripts/compat/patch-chakra.mjs` | postinstall 修补 Chakra 内部 `inset` 内联样式 |
| `scripts/build-macos-10.15.sh` | macOS 上一键出 dmg |
| `.github/workflows/build-macos-10.15.yml` | 无 Mac 时的 CI 出包 |
