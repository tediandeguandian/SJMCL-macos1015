/**
 * WebKit 13.1 (macOS 10.15) 布局兼容层
 *
 * Chakra UI v2.10 的 Stack / Wrap 组件使用 flex 容器的 `gap` 属性实现子元素间距。
 * flex `gap` 直到 Safari 14.1 / WebKit 14.1 才被支持，因此 Catalina 自带 WebKit 上
 * 所有 Stack / Wrap 的间距会完全失效（元素挤在一起）。
 *
 * 这里用 margin 方案重写这几个组件，使其在旧 WebKit 与新 WebKit 上表现一致。
 * 对外 API（spacing / spacingX / spacingY / direction / align / justify / wrap 等）
 * 与 Chakra 原组件保持兼容，因此源码只需替换 import 来源。
 */
import { chakra } from "@chakra-ui/react";
import type { StackProps, WrapProps } from "@chakra-ui/react";
import React, { forwardRef } from "react";

/** 把 Chakra 的 spacing 值（数字 = 0.25rem 步进 / 字符串）转成 CSS 长度 */
const toCssLength = (value: unknown, fallback: string): string => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return `${value * 0.25}rem`;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const asNumber = Number(value);
    if (Number.isFinite(asNumber)) {
      return `${asNumber * 0.25}rem`;
    }
    return value;
  }
  return fallback;
};

type CompatStackProps = StackProps & {
  isInline?: boolean;
  direction?: StackProps["direction"];
  spacing?: StackProps["spacing"];
  divider?: unknown;
  shouldWrapChildren?: boolean;
};

const StackImpl = forwardRef<HTMLDivElement, CompatStackProps>(
  function Stack(props, ref) {
    const {
      isInline,
      direction,
      align,
      justify,
      spacing = "0.5rem",
      wrap,
      className,
      divider,
      shouldWrapChildren,
      children,
      ...rest
    } = props as CompatStackProps & Record<string, any>;

    const dir = isInline ? "row" : (direction ?? "column");
    const isRow = typeof dir === "string" && dir.startsWith("row");
    const space = toCssLength(spacing, "0.5rem");

    // 用物理方向属性，避免 logical properties 在旧 WebKit 上的兼容问题
    let marginProp: "marginTop" | "marginLeft" | "marginRight" = "marginTop";
    if (isRow) {
      marginProp = dir === "row-reverse" ? "marginRight" : "marginLeft";
    }

    return (
      <chakra.div
        ref={ref}
        display="flex"
        flexDirection={dir}
        alignItems={align}
        justifyContent={justify}
        flexWrap={wrap}
        className={["chakra-stack", className].filter(Boolean).join(" ")}
        sx={{
          "& > *:not(style) ~ *:not(style)": {
            [marginProp]: space,
          },
        }}
        {...rest}
      >
        {children}
      </chakra.div>
    );
  }
);

export const Stack = StackImpl;

export const HStack = forwardRef<HTMLDivElement, CompatStackProps>(
  function HStack(props, ref) {
    return <StackImpl ref={ref} isInline {...props} />;
  }
);

export const VStack = forwardRef<HTMLDivElement, CompatStackProps>(
  function VStack(props, ref) {
    return <StackImpl ref={ref} {...props} />;
  }
);

type CompatWrapProps = WrapProps & {
  spacing?: WrapProps["spacing"];
  spacingX?: WrapProps["spacing"];
  spacingY?: WrapProps["spacing"];
};

const negative = (length: string) => `calc(-1 * (${length}))`;

/**
 * Wrap 用「子元素 margin + 容器负 margin」替代 gap：
 * 负 margin 让最后一列的间距不参与换行计算，避免提前换行。
 */
export const Wrap = forwardRef<HTMLDivElement, CompatWrapProps>(
  function Wrap(props, ref) {
    const {
      spacing = "0.5rem",
      spacingX,
      spacingY,
      className,
      children,
      ...rest
    } = props as CompatWrapProps & Record<string, any>;

    const spaceX = toCssLength(spacingX ?? spacing, "0.5rem");
    const spaceY = toCssLength(spacingY ?? spacing, "0.5rem");

    return (
      <chakra.div
        ref={ref}
        display="flex"
        flexWrap="wrap"
        className={["chakra-wrap", className].filter(Boolean).join(" ")}
        marginRight={negative(spaceX)}
        marginBottom={negative(spaceY)}
        sx={{
          "& > *": {
            marginRight: spaceX,
            marginBottom: spaceY,
          },
        }}
        {...rest}
      >
        {children}
      </chakra.div>
    );
  }
);

export const WrapItem = forwardRef<HTMLDivElement, any>(
  function WrapItem(props, ref) {
    return (
      <chakra.div ref={ref} display="flex" alignItems="flex-start" {...props} />
    );
  }
);
