import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const rootDir = process.cwd();

export async function resolve(specifier, context, nextResolve) {
  let target = specifier;

  if (specifier.startsWith("@/")) {
    target = path.join(rootDir, "src", specifier.slice(2));
  } else if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    context.parentURL?.startsWith("file://")
  ) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    target = path.resolve(parentDir, specifier);
  }

  if (target !== specifier || (!path.extname(target) && target.startsWith(rootDir))) {
    const candidates = [
      target,
      `${target}.ts`,
      `${target}.tsx`,
      `${target}.mjs`,
      `${target}.js`,
      path.join(target, "index.ts"),
      path.join(target, "index.js"),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return nextResolve(pathToFileURL(candidate).href, context);
      }
    }
  }

  return nextResolve(specifier, context);
}
