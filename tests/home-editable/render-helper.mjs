import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const Module = require("node:module");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith("@/")) {
    const target = resolve(root, "src", request.slice(2));
    return originalResolveFilename.call(this, target, parent, isMain, options);
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

const React = require("react");
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "server-only") return {};
  if (request === "next/image") {
    return {
      __esModule: true,
      default: function StubImage(props) {
        return React.createElement("img", {
          src: typeof props.src === "string" ? props.src : props.src?.src,
          alt: props.alt,
          width: props.width,
          height: props.height,
          className: props.className,
          loading: props.loading ?? (props.priority ? "eager" : "lazy"),
          "data-priority": props.priority ? "true" : undefined,
          "data-testid": props["data-testid"],
        });
      },
    };
  }
  if (request === "next/navigation") {
    return {
      __esModule: true,
      useRouter: () => ({ refresh() {}, push() {}, replace() {} }),
      usePathname: () => "/",
    };
  }
  if (request === "next/link") {
    return {
      __esModule: true,
      default: function StubLink({ href, children, ...rest }) {
        return React.createElement(
          "a",
          { href: typeof href === "string" ? href : String(href), ...rest },
          children,
        );
      },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const compileHook = (mod, filename) => {
  const source = readFileSync(filename, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
    fileName: filename,
  });
  mod._compile(outputText, filename);
};
Module._extensions[".ts"] = compileHook;
Module._extensions[".tsx"] = compileHook;

const { renderToStaticMarkup } = require("react-dom/server");

export function loadComponent(relativePath) {
  return require(resolve(root, relativePath));
}

export function renderToHtml(element) {
  return renderToStaticMarkup(element);
}

export { React };
