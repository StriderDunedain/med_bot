// Match Wrangler's text-module imports in Node's test runner.
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
registerHooks({
  load(url, context, next) {
    if (!url.endsWith("/gif_links.txt")) return next(url, context);
    return {
      shortCircuit: true,
      format: "module",
      source:
        "export default " + JSON.stringify(readFileSync(new URL(url), "utf8")),
    };
  },
});
