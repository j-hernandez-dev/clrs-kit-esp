import { normalizeExecutionFlow } from "../runtime/ExecutionFlowEvent.js";

/**
 * Los pasos de una prueba, resumidos: un ciclo repite las mismas líneas miles de veces.
 *
 * Cada ubicación es `[línea, columna, línea final, columna final]` y, si es de un archivo incluido, su índice en `sourceNames`. Un
 * paso es la posición de su ubicación en `locations`. Si además entra o sale de una función, o es de un programa gráfico, es
 * `[ubicación, flujo, contexto, marco, marco que llamó]`, donde -1 es «sin ubicación» y 0, «sin marco».
 *
 * @typedef {{
 *   locations: readonly (readonly number[])[],
 *   flows: readonly { kind: string, functionName?: string, reason?: string }[],
 *   steps: readonly (number | readonly number[])[],
 *   isTruncated: boolean, sourceNames: readonly string[]|null
 * }} RecordedSteps
 */

/**
 * Los mismos pasos como los de un programa: cada uno con su ubicación, el archivo incluido donde ocurre y la función en la que
 * entra o de la que sale.
 *
 * @param {RecordedSteps} recorded
 * @returns {readonly import("../runtime/ExecutionTraceService.js").ExecutionStep[]}
 */
export function readTestSteps({ locations, flows, steps, sourceNames }) {
    const places = locations.map(([startLine, startColumn, endLine, endColumn, sourceIndex]) =>
        ({ startLine, startColumn, endLine, endColumn, ...(sourceIndex === undefined ? {} : { sourceIndex }) }));

    return steps.map((step, index) => {
        const [position, flow, contextId, frameId, parentFrameId] = typeof step === "number" ? [step] : step;
        const location = places[position] ?? null;
        const sourceName = sourceNames?.[location?.sourceIndex];

        return {
            index,
            location,
            ...(sourceName == null ? {} : { sourceName }),
            ...(flow == null ? {} : { flow: normalizeExecutionFlow({ ...flows[flow], contextId, frameId, parentFrameId }) })
        };
    });
}
