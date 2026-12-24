import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Emula en esbuild sólo el recurso ?raw de Vite. Las páginas de ensayo usan
// así el mismo script del worker que la compilación del Webview.
export const elkWorkerSource = {
    name: "elk-worker-source",
    setup(builder) {
        builder.onLoad({ filter: /elk-worker\.min\.js$/ }, async args => {
            assert.equal(args.suffix, "?raw");
            return { contents: await readFile(args.path, "utf8"), loader: "text" };
        });
    }
};
