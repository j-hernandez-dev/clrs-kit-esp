/* global PROBE_TREES */
import { DiagramModelProjector } from "../../../src/diagram/model/DiagramModelProjector.js";
import { PROGRAMS } from "./probe-programs.js";

/** El modelo de uno de los programas. Su árbol, que lee CLRS SDK, lo pone `verify-webview-render.mjs` al preparar la página. */
export function createProbeModel(name) {
    return new DiagramModelProjector().build(PROBE_TREES[name], { sourceCode: PROGRAMS[name] });
}
