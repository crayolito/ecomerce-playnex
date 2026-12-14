import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));

const stubUrl = pathToFileURL(join(scriptDir, "server-only-empty.mjs")).href;

const headersStubUrl = pathToFileURL(
  join(scriptDir, "next-headers-stub.mjs"),
).href;

// `next` no publica `exports`: en Node un `import "next/server"` no resuelve y hay que
// apuntar al archivo. Next lo resuelve con su bundler, así que el .js es el mismo módulo.
const nextServerUrl = pathToFileURL(
  join(scriptDir, "../node_modules/next/server.js"),
).href;

const nextCacheUrl = pathToFileURL(
  join(scriptDir, "next-cache-stub.mjs"),
).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") {
    return { shortCircuit: true, url: stubUrl };
  }
  if (specifier === "next/headers") {
    return { shortCircuit: true, url: headersStubUrl };
  }
  if (specifier === "next/cache") {
    return { shortCircuit: true, url: nextCacheUrl };
  }
  if (specifier === "next/server") {
    return { shortCircuit: true, url: nextServerUrl };
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !/\.[cm]?[jt]sx?$/.test(specifier)
  ) {
    try {
      return await nextResolve(`${specifier}.ts`, context);
    } catch {
      // fall through
    }
    // Barrels de feature (features/x/index.ts): el bundler de Next resuelve
    // directorios → index.ts; en Node strip-types hay que hacerlo a mano.
    try {
      return await nextResolve(`${specifier}/index.ts`, context);
    } catch {
      // fall through
    }
  }
  return nextResolve(specifier, context);
}
