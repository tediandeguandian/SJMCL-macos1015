/**
 * 旧版 WebKit（macOS 10.15 内置 WebKit，等价 Safari 13.1 基线）缺失 API 的兼容脚本。
 *
 * 这段代码由 pages/_document.tsx 以 inline <script> 注入到每个页面 <head> 最前面，
 * 保证在 Next.js / Chakra / three.js 等任何打包产物执行之前生效。
 * 因此这里只能写 ES5 语法（不能用箭头函数、let/const、模板字符串等），
 * 也不要依赖任何打包产物。
 */
export const polyfillSource = String.raw`
(function () {
  "use strict";

  var defineProp = function (obj, name, value) {
    try {
      Object.defineProperty(obj, name, {
        value: value,
        writable: true,
        configurable: true,
        enumerable: false
      });
    } catch (e) {
      obj[name] = value;
    }
  };

  /* ---------- ES2022: Array.prototype.at / String.prototype.at ---------- */
  if (!Array.prototype.at) {
    var atImpl = function at(index) {
      var len = this.length >>> 0;
      var relative = Number(index) || 0;
      if (relative < 0) relative = len + relative;
      if (relative < 0 || relative >= len) return undefined;
      return this[relative];
    };
    defineProp(Array.prototype, "at", atImpl);
    if (typeof String !== "undefined" && !String.prototype.at) {
      defineProp(String.prototype, "at", function at(index) {
        var str = String(this);
        return atImpl.call(str, index);
      });
    }
  }

  /* ---------- ES2022: Object.hasOwn ---------- */
  if (!Object.hasOwn) {
    defineProp(Object, "hasOwn", function hasOwn(obj, key) {
      if (obj === null || obj === undefined) {
        throw new TypeError("Cannot convert undefined or null to object");
      }
      return Object.prototype.hasOwnProperty.call(Object(obj), key);
    });
  }

  /* ---------- ES2021: String.prototype.replaceAll ---------- */
  if (!String.prototype.replaceAll) {
    defineProp(String.prototype, "replaceAll", function replaceAll(search, replacement) {
      var str = String(this);
      if (search instanceof RegExp) {
        if (!search.global) {
          throw new TypeError("replaceAll must be called with a global RegExp");
        }
        return str.replace(search, replacement);
      }
      return str.split(String(search)).join(String(replacement));
    });
  }

  /* ---------- ES2023: Array.prototype.findLast / findLastIndex ---------- */
  if (!Array.prototype.findLast) {
    defineProp(Array.prototype, "findLast", function findLast(predicate, thisArg) {
      for (var i = this.length - 1; i >= 0; i--) {
        if (predicate.call(thisArg, this[i], i, this)) return this[i];
      }
      return undefined;
    });
  }
  if (!Array.prototype.findLastIndex) {
    defineProp(Array.prototype, "findLastIndex", function findLastIndex(predicate, thisArg) {
      for (var i = this.length - 1; i >= 0; i--) {
        if (predicate.call(thisArg, this[i], i, this)) return i;
      }
      return -1;
    });
  }

  /* ---------- ES2021: Promise.any / AggregateError ---------- */
  if (!Promise.any) {
    defineProp(Promise, "any", function any(iterable) {
      return new Promise(function (resolve, reject) {
        var errors = [];
        var settled = 0;
        var done = false;
        var items = Array.prototype.slice.call(iterable);
        if (!items.length) {
          reject(new AggregateError(errors, "All promises were rejected"));
          return;
        }
        items.forEach(function (item, index) {
          Promise.resolve(item).then(
            function (value) {
              if (!done) {
                done = true;
                resolve(value);
              }
            },
            function (reason) {
              errors[index] = reason;
              settled += 1;
              if (settled === items.length && !done) {
                done = true;
                reject(new AggregateError(errors, "All promises were rejected"));
              }
            }
          );
        });
      });
    });
  }

  /* ---------- ES2021: structuredClone（WebKit 15.4 之前没有） ---------- */
  if (typeof structuredClone !== "function") {
    var deepClone = function (value, seen) {
      if (value === null || typeof value !== "object") return value;
      if (value instanceof Date) return new Date(value.getTime());
      if (value instanceof RegExp) return new RegExp(value.source, value.flags);
      if (typeof Map !== "undefined" && value instanceof Map) {
        var mapOut = new Map();
        value.forEach(function (v, k) {
          mapOut.set(deepClone(k, seen), deepClone(v, seen));
        });
        return mapOut;
      }
      if (typeof Set !== "undefined" && value instanceof Set) {
        var setOut = new Set();
        value.forEach(function (v) {
          setOut.add(deepClone(v, seen));
        });
        return setOut;
      }
      if (typeof ArrayBuffer !== "undefined" && value instanceof ArrayBuffer) {
        return value.slice(0);
      }
      var out = Array.isArray(value) ? [] : {};
      seen = seen || [];
      for (var s = 0; s < seen.length; s++) {
        if (seen[s][0] === value) return seen[s][1];
      }
      seen.push([value, out]);
      for (var key in value) {
        if (Object.prototype.hasOwnProperty.call(value, key)) {
          out[key] = deepClone(value[key], seen);
        }
      }
      return out;
    };
    defineProp(window, "structuredClone", function structuredClone(value) {
      return deepClone(value);
    });
  }

  /* ---------- queueMicrotask（Safari 13.0 缺失） ---------- */
  if (typeof window.queueMicrotask !== "function") {
    defineProp(window, "queueMicrotask", function queueMicrotask(callback) {
      Promise.resolve()
        .then(callback)
        .catch(function (error) {
          setTimeout(function () {
            throw error;
          }, 0);
        });
    });
  }

  /* ---------- requestIdleCallback（Safari 至今不支持） ---------- */
  if (typeof window.requestIdleCallback !== "function") {
    defineProp(window, "requestIdleCallback", function requestIdleCallback(callback, options) {
      var start = Date.now();
      var timeout = (options && options.timeout) || 1;
      return setTimeout(function () {
        callback({
          didTimeout: true,
          timeRemaining: function () {
            return Math.max(0, 50 - (Date.now() - start));
          }
        });
      }, timeout);
    });
    defineProp(window, "cancelIdleCallback", function cancelIdleCallback(id) {
      clearTimeout(id);
    });
  }

  /* ---------- MediaQueryList.addEventListener（Safari 14 之前只有 addListener） ---------- */
  if (typeof window.matchMedia === "function") {
    var mqlProto = Object.getPrototypeOf(window.matchMedia("(min-width: 0px)"));
    if (mqlProto && typeof mqlProto.addEventListener !== "function") {
      defineProp(mqlProto, "addEventListener", function (type, listener) {
        if (type === "change") {
          return this.addListener(listener);
        }
      });
      defineProp(mqlProto, "removeEventListener", function (type, listener) {
        if (type === "change") {
          return this.removeListener(listener);
        }
      });
    }
  }

  /* ---------- crypto.randomUUID（需要安全上下文，旧 WebKit 无此方法） ---------- */
  if (typeof window.crypto !== "undefined" && typeof window.crypto.randomUUID !== "function") {
    defineProp(window.crypto, "randomUUID", function randomUUID() {
      var bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      var hex = [];
      for (var i = 0; i < 16; i++) {
        hex.push((bytes[i] + 0x100).toString(16).slice(1));
      }
      return (
        hex.slice(0, 4).join("") +
        "-" +
        hex.slice(4, 6).join("") +
        "-" +
        hex.slice(6, 8).join("") +
        "-" +
        hex.slice(8, 10).join("") +
        "-" +
        hex.slice(10, 16).join("")
      );
    });
  }

  /* ---------- ScrollToOptions（旧 WebKit 的 scrollTo 只接受数字参数） ---------- */
  if (typeof window.scrollTo === "function" && !window.__scrollOptionsPatched) {
    try {
      var supportsScrollOptions = "scrollBehavior" in document.documentElement.style;
      if (!supportsScrollOptions) {
        var normalize = function (target, arg) {
          if (arg && typeof arg === "object") {
            return [
              typeof arg.left === "number" ? arg.left : target.scrollLeft || 0,
              typeof arg.top === "number" ? arg.top : target.scrollTop || 0
            ];
          }
          return null;
        };
        var patch = function (target, name, fallback) {
          var original = target[name];
          if (typeof original !== "function") return;
          target[name] = function (a, b) {
            var normalized = normalize(target, a);
            if (normalized) return original.call(target, normalized[0], normalized[1]);
            return original.call(target, a, b);
          };
        };
        patch(window, "scrollTo");
        patch(window, "scrollBy");
        patch(Element.prototype, "scrollTo");
        patch(Element.prototype, "scrollBy");
        window.__scrollOptionsPatched = true;
      }
    } catch (e) {
      /* 忽略：不支持就算了，不影响主流程 */
    }
  }
})();
`;
