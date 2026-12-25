import { normalizeLocation } from "../runtime/ExecutionTraceProtocol.js";
import { normalizeExecutionFlow } from "../runtime/ExecutionFlowEvent.js";

/**
 * Los pasos de una prueba, resumidos como los entrega su proceso. `sourceNames`
 * nombra los archivos del programa, si son varios.
 *
 * @typedef {import("../runtime/testing/TestStepRecorder.js").TestSteps & { sourceNames: readonly string[]|null }} RecordedSteps
 */

/**
 * Los mismos pasos como los da la traza de un programa: cada uno con su
 * ubicación, el archivo incluido donde ocurre y la función en la que entra o de
 * la que sale.
 *
 * @param {RecordedSteps} recorded
 * @returns {readonly { index: number, location: any, sourceName?: string, flow?: any }[]}
 */
export function readTestSteps({ locations, flows, steps, sourceNames }) {
    const places = locations.map(([startLine, startColumn, endLine, endColumn, sourceIndex]) =>
        normalizeLocation({ startLine, startColumn, endLine, endColumn, sourceIndex }));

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
