import { requireObject, requirePort } from "../../src/api/shared/application.js";
import {
    collectTestCoverage, CoverageKind, findCoveredFiles, mergeTestCoverage
} from "../../src/api/host/testing.js";

// Lo que se cumplió y lo que no, en cada tipo de condición.
const OUTCOMES = Object.freeze({
    [CoverageKind.BRANCH]: ["sí", "no"],
    [CoverageKind.LOOP]: ["continúa", "termina"]
});

/**
 * Lleva la cobertura de una ejecución al editor y al diagrama.
 *
 * Varios archivos de pruebas pueden probar el mismo programa: lo que miden se
 * suma. El detalle de cada archivo, y el de una prueba concreta, sólo se
 * calcula si VS Code lo pide.
 *
 * @typedef {{ item: any, counts: readonly number[]|null }} Measurement lo que midió una prueba
 * @typedef {{
 *   run: any, version: number, coverage: any, fileCoverage: any,
 *   tests: Map<any, () => any>
 * }} FileEntry `tests` da la cobertura de cada prueba que pasó por el archivo.
 */
export class TestCoverageReporter {
    // Por ejecución, sus archivos; y por archivo de VS Code, su entrada.
    #runs = new WeakMap();
    #entries = new WeakMap();

    constructor({ vscodeApi, coverageStore }) {
        this.vscode = requireObject(vscodeApi, "vscodeApi");
        this.coverageStore = requirePort(coverageStore, "coverageStore", ["publish"]);
    }

    /**
     * @param {any} run
     * @param {{
     *   points: readonly any[], measurements: readonly Measurement[], versionOf: (sourcePath: string) => number
     * }} evidence
     * `versionOf` da la versión del documento que se ejecutó.
     */
    add(run, { points, measurements, versionOf }) {
        const files = this.#runs.get(run) ?? new Map();
        const missing = measurements.filter(({ counts }) => counts == null).length;
        const visited = measurements.map(({ counts }) => findCoveredFiles(points, counts));

        this.#runs.set(run, files);

        for (const [sourcePath, coverage] of collectTestCoverage(points, measurements.map(({ counts }) => counts))) {
            const version = versionOf(sourcePath);
            const previous = files.get(sourcePath);
            // Si el archivo cambió a media ejecución, lo anterior mide otro texto.
            const entry = previous?.version === version
                ? previous
                : { run, version, coverage: null, fileCoverage: null, tests: new Map() };

            entry.coverage = entry.coverage == null
                ? coverage
                : mergeTestCoverage(entry.coverage, coverage);
            measurements.forEach(({ item, counts }, index) => {
                if (visited[index].has(sourcePath)) {
                    entry.tests.set(item, () => collectTestCoverage(points, [counts]).get(sourcePath));
                }
            });
            files.set(sourcePath, entry);
            this.#publish(run, sourcePath, entry);
        }

        if (missing > 0) {
            run.appendOutput(missing === 1
                ? "Cobertura parcial: una prueba no se pudo medir.\r\n\r\n"
                : `Cobertura parcial: ${missing} pruebas no se pudieron medir.\r\n\r\n`);
        } else if (points.length === 0) {
            run.appendOutput("Sin cobertura: el archivo sólo tiene pruebas y no incluye el programa que prueba.\r\n\r\n");
        }
    }

    /** Lo que pide VS Code al abrir un archivo con cobertura. Con `item`, sólo lo de esa prueba. */
    loadDetails(run, fileCoverage, item = null) {
        const entry = this.#entries.get(fileCoverage);

        if (entry?.run !== run) {
            return [];
        }

        const coverage = item == null
            ? entry.coverage
            : [...entry.tests].find(([test]) => test === item || test.id === item.id)?.[1]();

        return (coverage?.points ?? []).map(point => this.#createDetail(point));
    }

    #publish(run, sourcePath, entry) {
        const { points } = entry.coverage;
        const { TestCoverageCount } = this.vscode;
        const functions = points.filter(({ kind }) => kind === CoverageKind.FUNCTION);
        const statements = points.filter(({ kind }) => kind !== CoverageKind.FUNCTION);
        const outcomes = points.flatMap(({ outcomeCounts }) => outcomeCounts == null ? [] : [outcomeCounts.true, outcomeCounts.false]);
        const count = values => new TestCoverageCount(values.filter(value => value > 0).length, values.length);
        const hits = list => list.map(({ hitCount }) => hitCount);

        const statementCoverage = count(hits(statements));
        // Sin condiciones o sin funciones no hay nada que contar.
        const branchCoverage = outcomes.length === 0 ? undefined : count(outcomes);
        const declarationCoverage = functions.length === 0 ? undefined : count(hits(functions));
        const includesTests = [...entry.tests.keys()];

        entry.fileCoverage ??= new this.vscode.FileCoverage(this.vscode.Uri.file(sourcePath), statementCoverage);
        Object.assign(entry.fileCoverage, { statementCoverage, branchCoverage, declarationCoverage, includesTests });
        this.#entries.set(entry.fileCoverage, entry);
        run.addCoverage(entry.fileCoverage);

        this.coverageStore.publish({ sourcePath, documentVersion: entry.version, coverage: entry.coverage });
    }

    #createDetail({ kind, name, location, hitCount, outcomeCounts }) {
        const { Range, DeclarationCoverage, StatementCoverage, BranchCoverage } = this.vscode;
        const [line, column] = [location.startLine - 1, location.startColumn - 1];

        if (kind === CoverageKind.FUNCTION) {
            // El nombre basta: el color de cada línea lo dan sus instrucciones.
            return new DeclarationCoverage(name, hitCount, new Range(line, column, line, column + name.length));
        }

        const range = new Range(line, column, location.endLine - 1, location.endColumn);

        return new StatementCoverage(hitCount, range, outcomeCounts == null ? undefined : [
            new BranchCoverage(outcomeCounts.true, range, OUTCOMES[kind][0]),
            new BranchCoverage(outcomeCounts.false, range, OUTCOMES[kind][1])
        ]);
    }
}
