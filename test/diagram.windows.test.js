import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { SdkTrace } from "../extension/sdk/SdkTrace.js";
import { highlightDiagramExecution } from "../frontend/src/interaction/DiagramDomInteraction.js";
import { createDiagramPlaybackTrace, findDiagramExecutionNode } from "../src/diagram/execution/DiagramExecutionProjection.js";
import { findDiagramNodeAtLocation, getDiagramNodes } from "../src/diagram/model/DiagramLocations.js";
import { build } from "../src/diagram/model/DiagramVisitor.js";
import { ExecutionTraceService } from "../src/runtime/ExecutionTraceService.js";
import { createDiagramView } from "./support/DiagramViewDouble.js";
import { parseSource } from "./support/ProgramReader.js";

/** Un programa con ventanas en su diagrama: qué figura se señala mientras se ejecuta, espera a la persona o falla. */

const PROGRAM = path.resolve("/p/ventana.clrs");
const SOURCE = [
    "incluir \"clrs.lib.gui\"", //                            1
    "Copiar(valor)", //                                       2
    "    retornar valor", //                                  3
    "Cambiar(id, texto)", //                                  4
    "    copia = Copiar(texto)", //                           5
    "    ruta = ElegirArchivo(\"f\", \"v\")", //               6
    "Principal()", //                                         7
    "    VentanaAplicacion(\"v\", \"Traza\")", //             8
    "    Mostrar(\"v\")" //                                   9
].join("\n");
const PLACES = [[7, 1], [8, 5], [9, 5], [4, 1], [5, 5], [2, 1], [3, 5], [6, 5]].map(([line, column]) => [0, line, column, line, 60]);
const OPENING = [0, [0, "enter", 0, "Principal", 1, null], 1, 2, [0, "return", 0, "Principal", 1, null], [null, "idle", 0]];
const ANSWERING = [[3, "enter", 1, "Cambiar", 2, null], 4, [5, "enter", 1, "Copiar", 3, 2], 6, [4, "return", 1, "Copiar", 3, 2], 7, [7, "wait", 1, "ElegirArchivo"]];
const CLASS = "clrs-diagram-execution-";

/** Una vista con las figuras del diagrama, que recuerda sus clases y sus atributos. */
function createView(diagram) {
    return createDiagramView({ nodes: new Map(getDiagramNodes(diagram).map(({ id }) => {
        const classes = new Set(["node"]);
        const attributes = new Map();

        return [id, {
            attributes,
            setAttribute: (name, value) => attributes.set(name, value), removeAttribute: name => attributes.delete(name),
            classList: {
                add: (...names) => names.forEach(name => classes.add(name)), remove: (...names) => names.forEach(name => classes.delete(name)),
                contains: name => classes.has(name)
            }
        }];
    })) });
}

/** Señala en la vista el último de los pasos que contó el SDK. */
function play(diagram, steps) {
    const service = new ExecutionTraceService();
    const traceId = service.start({ sourcePath: PROGRAM });
    const trace = new SdkTrace(event => service.accept(traceId, event));

    trace.start({ files: [PROGRAM] });
    trace.addSteps({ places: PLACES, steps, isTruncated: false });

    const view = createView(diagram);
    const playback = createDiagramPlaybackTrace(diagram, service.getSnapshot());
    const nodes = playback.steps.map(step => findDiagramExecutionNode(diagram, step));

    for (let activeIndex = 0; activeIndex < nodes.length; activeIndex += 1) {
        highlightDiagramExecution({ view, diagram, steps: playback.steps, resolvedNodes: nodes, activeIndex, status: "running" });
    }

    const active = highlightDiagramExecution({
        view, diagram, steps: playback.steps, resolvedNodes: nodes, activeIndex: nodes.length - 1, status: "running", presentationState: playback.presentationState
    });
    const marked = state => getDiagramNodes(diagram).filter(({ id }) => view.findNode(id).classList.contains(CLASS + state)).map(({ label }) => label);

    return { nodes, active, marked };
}

test("con la ventana abierta y nada que ejecutar no se señala ninguna figura, y se ven las que se recorrieron", () => {
    const diagram = build(parseSource(SOURCE).ast);
    const before = JSON.stringify(diagram);
    const { nodes, active, marked } = play(diagram, OPENING);

    assert.equal(active, null);
    assert.deepEqual(marked("active"), []);
    // También la llamada a Principal, que nadie escribió.
    assert.ok(nodes.some(({ synthetic, reference }) => synthetic && reference?.name === "Principal"));
    assert.deepEqual(marked("visited").sort(), ["Fin", "Inicio", "Mostrar(\"v\")", "Principal()", "Principal()", "VentanaAplicacion(\"v\", \"Traza\")"]);
    assert.equal(JSON.stringify(diagram), before);
});

test("al contestar un evento se señala el diálogo que espera, y cada llamada vuelve a donde se hizo", () => {
    const diagram = build(parseSource(SOURCE).ast);
    const { nodes, active, marked } = play(diagram, [...OPENING, ...ANSWERING]);

    assert.equal(active.label, "ruta = ElegirArchivo(\"f\", \"v\")");
    assert.deepEqual([marked("waiting"), marked("live")], [[active.label], []]);
    assert.deepEqual(nodes.slice(-6).map(({ label }) => label),
        ["Fin", "Cambiar(id, texto)", "copia = Copiar(texto)", "Copiar(valor)", "Retornar valor", active.label]);
});

test("esperar, fallar y limpiar cambian el estado de la figura sin tocar su trazo", () => {
    const diagram = build(parseSource("Principal()\n    Ventana(\"v\", \"Ejemplo\")").ast);
    const view = createView(diagram);
    const location = { startLine: 2, startColumn: 5 };
    const { attributes, classList } = view.findNode(findDiagramNodeAtLocation(diagram, location).id);
    const steps = [{ location, flow: { kind: "wait", contextId: 1 } }];

    highlightDiagramExecution({ view, diagram, steps, activeIndex: 0, status: "running" });
    assert.equal(attributes.get("data-clrs-contour"), "execution-waiting");
    assert.ok(classList.contains(`${CLASS}waiting`));

    highlightDiagramExecution({ view, diagram, steps, activeIndex: 0, status: "error" });
    assert.equal(attributes.get("data-clrs-contour"), "execution-error");
    assert.ok(classList.contains(`${CLASS}error`) && !classList.contains(`${CLASS}waiting`));

    highlightDiagramExecution({ view, diagram });
    assert.deepEqual([...attributes], []);
    assert.equal(classList.contains(`${CLASS}active`), false);
});
