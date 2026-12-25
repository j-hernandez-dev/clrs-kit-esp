import { NodeTypes } from "../ast/core/NodeTypes.js";
import { CoverageKind } from "../runtime/CoveragePoint.js";
import { isCasesFunction, isTestFile, isTestFunction } from "../standard-library/testing/TestConventions.js";

/**
 * La cobertura de un archivo.
 *
 * @typedef {{
 *   pointId: string, kind: string, name: string|null,
 *   location: { startLine: number, startColumn: number, endLine: number, endColumn: number },
 *   hitCount: number, outcomeCounts: { true: number, false: number }|null
 * }} CoveragePoint `outcomeCounts` son las veces que se cumplió una condición y las que no.
 * @typedef {{
 *   complete: boolean, testCount: number, evidenceTestCount: number, summary: Record<string, number>,
 *   points: readonly CoveragePoint[]
 * }} TestCoverage
 *   `testCount` son las pruebas ejecutadas y `evidenceTestCount`, las que se
 *   pudieron medir. Si falta alguna, un punto sin visitas no significa nada.
 */

/** Qué total y qué cubiertos suma cada clase de punto. Una condición tiene dos resultados. */
const SUMMARY_NAMES = Object.freeze({
    [CoverageKind.STATEMENT]: "Statements",
    [CoverageKind.FUNCTION]: "Functions",
    [CoverageKind.BRANCH]: "BranchOutcomes",
    [CoverageKind.LOOP]: "LoopOutcomes"
});

/**
 * @param {{ points: readonly CoveragePoint[], testCount?: number, evidenceTestCount?: number }} options
 * @returns {Readonly<TestCoverage>}
 */
export function createTestCoverage({ points, testCount = 1, evidenceTestCount = testCount }) {
    return Object.freeze({
        complete: evidenceTestCount === testCount,
        testCount,
        evidenceTestCount,
        summary: summarize(points),
        points: Object.freeze([...points])
    });
}

/** Suma dos coberturas del mismo texto. */
export function mergeTestCoverage(left, right) {
    const points = new Map(left.points.map(point => [point.pointId, point]));

    for (const point of right.points) {
        const previous = points.get(point.pointId);

        points.set(point.pointId, previous == null ? point : Object.freeze({
            ...point,
            hitCount: previous.hitCount + point.hitCount,
            outcomeCounts: point.outcomeCounts == null ? null : Object.freeze({
                true: previous.outcomeCounts.true + point.outcomeCounts.true,
                false: previous.outcomeCounts.false + point.outcomeCounts.false
            })
        }));
    }

    return createTestCoverage({
        points: [...points.values()],
        testCount: left.testCount + right.testCount,
        evidenceTestCount: left.evidenceTestCount + right.evidenceTestCount
    });
}

/**
 * Qué código se mide al ejecutar un archivo de pruebas: el de los archivos que
 * incluye, que es lo que se prueba, y no el de las pruebas.
 *
 * Si no incluye ninguno, las funciones que se prueban están en el mismo
 * archivo: se mide ese, sin las pruebas ni sus datos.
 *
 * @param {{ rootAST: any, sources?: { rootId: string, ids: readonly string[] }|null }} program
 * @returns {(location: any) => boolean}
 */
export function createCoverageFilter({ rootAST, sources = null }) {
    const included = new Set((sources?.ids ?? []).filter(id => id !== sources.rootId && !isTestFile(id)));

    if (included.size > 0) {
        return location => included.has(location?.sourceId);
    }

    const tests = (rootAST?.statements ?? []).filter(node =>
        node.type === NodeTypes.FUNCTION_DECLARATION &&
        (isTestFunction(node.identifier.name) || isCasesFunction(node.identifier.name)));

    return location =>
        location != null &&
        (location.sourceId == null || location.sourceId === sources?.rootId) &&
        !tests.some(node => startsInside(location, node.location));
}

/** Una función termina donde empieza la siguiente, que ya no es suya. */
function startsInside({ startLine: line, startColumn: column }, { startLine, startColumn, endLine, endColumn }) {
    return (line > startLine || (line === startLine && column >= startColumn)) &&
        (line < endLine || (line === endLine && column < endColumn));
}

/**
 * Suma lo que midieron unas pruebas, por archivo.
 *
 * @param {readonly { kind: string, pointId: string, name?: string, location: any, sourcePath: string }[]} points
 * @param {readonly (readonly number[]|null)[]} evidence
 *   Lo de cada prueba: ternas con el punto y sus dos contadores. En una
 *   condición son las veces que se cumplió y las que no. Es null si la prueba
 *   no llegó a terminar.
 * @returns {Map<string, Readonly<TestCoverage>>} por ruta
 */
export function collectTestCoverage(points, evidence) {
    const measured = evidence.filter(counts => counts != null);
    const totals = new Float64Array(points.length * 2);
    const files = new Map();

    if (measured.length === 0) {
        return files;
    }

    for (const counts of measured) {
        for (let index = 0; index < counts.length; index += 3) {
            totals[counts[index] * 2] += counts[index + 1];
            totals[counts[index] * 2 + 1] += counts[index + 2];
        }
    }

    points.forEach(({ kind, pointId, name = null, location, sourcePath }, index) => {
        const [first, second] = [totals[index * 2], totals[index * 2 + 1]];
        const { startLine, startColumn, endLine, endColumn } = location;

        if (!files.has(sourcePath)) { files.set(sourcePath, []); }
        files.get(sourcePath).push(Object.freeze({
            pointId, kind, name,
            location: Object.freeze({ startLine, startColumn, endLine, endColumn }),
            hitCount: first + second,
            outcomeCounts: isCondition(kind) ? Object.freeze({ true: first, false: second }) : null
        }));
    });

    return new Map([...files].map(([sourcePath, filePoints]) => [sourcePath, createTestCoverage({
        points: filePoints, testCount: evidence.length, evidenceTestCount: measured.length
    })]));
}

/** Los archivos en los que una prueba ejecutó algo. */
export function findCoveredFiles(points, counts) {
    const files = new Set();

    for (let index = 0; index < (counts?.length ?? 0); index += 3) {
        files.add(points[counts[index]].sourcePath);
    }

    return files;
}

function isCondition(kind) {
    return kind === CoverageKind.BRANCH || kind === CoverageKind.LOOP;
}

function summarize(points) {
    const summary = { totalPoints: 0, coveredPoints: 0 };

    for (const name of Object.values(SUMMARY_NAMES)) {
        summary[`total${name}`] = 0;
        summary[`covered${name}`] = 0;
    }
    for (const { kind, hitCount, outcomeCounts } of points) {
        const parts = outcomeCounts == null ? [hitCount] : [outcomeCounts.true, outcomeCounts.false];

        summary.totalPoints += 1;
        summary.coveredPoints += hitCount > 0 ? 1 : 0;
        summary[`total${SUMMARY_NAMES[kind]}`] += parts.length;
        summary[`covered${SUMMARY_NAMES[kind]}`] += parts.filter(count => count > 0).length;
    }

    return Object.freeze(summary);
}
