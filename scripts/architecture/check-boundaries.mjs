import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { checkModuleBoundaries, formatBoundaryViolation } from "./module-boundaries.mjs";
import { collectModuleGraph } from "./module-graph.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const [manifest, frontend, graph] = await Promise.all([
    readManifest("package.json"),
    readManifest("frontend/package.json"),
    collectModuleGraph(root)
]);
const violations = checkModuleBoundaries(graph, {
    rootPackages: Object.keys(manifest.dependencies),
    frontendPackages: Object.keys(frontend.dependencies)
});
if (violations.length > 0) {
    for (const violation of violations) {
        console.error(formatBoundaryViolation(root, violation));
    }
    console.error("Límites entre módulos: " + violations.length + " infracciones.");
    process.exitCode = 1;
} else {
    console.log("Límites entre módulos: " + graph.summary.moduleCount + " módulos y " +
        graph.summary.localEdgeCount + " dependencias internas verificadas.");
}

async function readManifest(file) {
    return JSON.parse(await readFile(path.join(root, file), "utf8"));
}
