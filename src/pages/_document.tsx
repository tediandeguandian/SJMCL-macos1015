import { Head, Html, Main, NextScript } from "next/document";
import { polyfillSource } from "@/compat/polyfill-source";

export default function Document() {
  return (
    <Html lang="en">
      <Head>
        {/* macOS 10.15 内置 WebKit 缺少若干较新的 JS API，
            必须在任何打包产物之前注入，详见 src/compat/polyfill-source.ts */}
        <script dangerouslySetInnerHTML={{ __html: polyfillSource }} />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
