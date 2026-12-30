import path from "node:path";

import { requireFunction, requireObject, requirePort } from "../../src/api/shared/application.js";
import { formatDeveloperError } from "../../src/api/shared/diagnostics.js";
import { NO_TESTS_MESSAGE } from "../../src/api/shared/standard-library.js";
import { TerminalUI, TestResultsPresenter } from "../../src/api/host/execution.js";
import { createVSCodeLocation } from "../adapters/VSCodeLocations.js";
import { SdkProblem } from "../sdk/SdkLocator.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { joinComparedValues } from "./TestMessages.js";
import { TEST_CONTROLLER_LABEL } from "./TestTree.js";

const RUN_PROFILE_LABEL = "Ejecutar";
const DEBUG_PROFILE_LABEL = "Depurar";
const COVERAGE_PROFILE_LABEL = "Cobertura";
// Los demás errores de un archivo suelen ser consecuencia de los primeros.
const MAXIMUM_ERRORS = 10;
const NOT_RUN = "No fue posible ejecutar las pruebas de este archivo.";
const SDK_PROBLEMS = new Set(Object.values(SdkProblem));

/**
 * Ejecuta y depura desde el panel de pruebas. Quien las ejecuta es CLRS SDK, y la salida del panel es
 * la de la terminal: aquí sólo se traduce a la API de VS Code.
 */
export class TestRunController {
    #running = new Set();
    #resources = [];
    #disposed = false;

    constructor({
        vscodeApi, tree, workspace, sdk, runTests, testDebugger, coverageReporter, resultStore, capabilities, developerLogger = console
    }) {
        this.vscode = requireObject(vscodeApi, "vscodeApi");
        this.tree = tree;
        this.workspace = workspace;
        this.sdk = requirePort(sdk, "sdk", ["find", "explain"]);
        this.runTests = requireFunction(runTests, "runTests");
        this.testDebugger = requirePort(testDebugger, "testDebugger", ["debug"]);
        this.coverageReporter = requirePort(coverageReporter, "coverageReporter", ["add", "loadDetails"]);
        this.resultStore = requirePort(resultStore, "resultStore", ["begin", "record", "end"]);
        this.capabilities = requirePort(capabilities, "workspaceCapabilities", ["check"]);
        this.developerLogger = developerLogger;
        this.profile = null;
        this.debugProfile = null;
        this.coverageProfile = null;
    }

    start() {
        this.#resources.push(this.tree.onDidCreateController(controller => {
            this.profile = controller.createRunProfile(
                RUN_PROFILE_LABEL, this.vscode.TestRunProfileKind.Run, (request, token) => this.run(request, token), true);
            this.debugProfile = controller.createRunProfile(
                DEBUG_PROFILE_LABEL, this.vscode.TestRunProfileKind.Debug,
                (request, token) => this.run(request, token, { isDebugging: true }), true);
            this.coverageProfile = controller.createRunProfile(
                COVERAGE_PROFILE_LABEL, this.vscode.TestRunProfileKind.Coverage,
                (request, token) => this.run(request, token, { measuresCoverage: true }), true);
            this.coverageProfile.loadDetailedCoverage = async (run, file) => this.coverageReporter.loadDetails(run, file);
            this.coverageProfile.loadDetailedCoverageForTest =
                async (run, file, item) => this.coverageReporter.loadDetails(run, file, item);
            this.#resources.push(this.profile, this.debugProfile, this.coverageProfile);
        }));

        return this;
    }

    /** Depura todas las pruebas de un archivo guardado, como el botón del panel. O sólo las ejecuta. */
    async debugFile(filePath, { isDebugging = true } = {}) {
        const { window, Uri, TestRunRequest } = this.vscode;
        const uri = Uri.file(filePath);

        await window.showTextDocument(uri, { preserveFocus: false });
        // Un archivo recién creado puede no estar todavía en el panel.
        await this.tree.update(uri);

        const file = this.tree.getFile(uri);

        if (file == null) {
            void window.showInformationMessage(NO_TESTS_MESSAGE);
            return;
        }
        // Dura lo que dure la depuración.
        void this.run(new TestRunRequest([file.item], undefined, isDebugging ? this.debugProfile : this.profile), undefined, { isDebugging });
    }

    async run(request, token, { isDebugging = false, measuresCoverage = false } = {}) {
        if (this.#disposed) { return; }

        const run = this.tree.controller.createTestRun(request, TEST_CONTROLLER_LABEL, true);
        const abort = new AbortController();
        // Sin la del perfil, la de la propia ejecución: también la detiene el botón del panel.
        const cancellation = token ?? run.token;
        const subscription = cancellation?.onCancellationRequested(() => abort.abort());

        if (cancellation?.isCancellationRequested) { abort.abort(); }
        this.#running.add(abort);

        try {
            const selection = this.tree.select(request);

            // Se ven en espera desde el principio, también las de los últimos archivos.
            for (const { file, tests } of selection) {
                this.tree.listItems(file, tests).forEach(item => run.enqueued(item));
            }
            for (const { file, tests } of selection) {
                if (abort.signal.aborted) { break; }
                await this.#runFile(run, file, tests, abort, { isDebugging, measuresCoverage });
            }
        } finally {
            this.#running.delete(abort);
            subscription?.dispose();
            run.end();
        }
    }

    dispose() {
        this.#disposed = true;
        this.#running.forEach(abort => abort.abort());
        this.#resources.splice(0).reverse().forEach(resource => resource.dispose());
    }

    async #runFile(run, file, tests, abort, { isDebugging, measuresCoverage }) {
        const { signal } = abort;
        const capability = isDebugging ? WorkspaceCapability.DEBUG_PROGRAM : WorkspaceCapability.RUN_TESTS;
        const denied = this.capabilities.check(capability);

        if (denied != null) {
            this.#reject(run, file, [new this.vscode.TestMessage(denied.publicMessage)]);
            return;
        }

        try {
            const sdk = await this.sdk.find();

            // Se ejecuta lo que se ve en el editor, aunque no esté guardado.
            if (await this.tree.update(file.uri) == null) {
                this.#reject(run, file, [new this.vscode.TestMessage("El archivo ya no existe.")]);
                return;
            }

            const versionOf = this.workspace.captureVersions();
            const report = new FileReport({ vscode: this.vscode, tree: this.tree, run, file });
            const sourcePath = file.uri.fsPath;
            const executed = {
                sourcePath,
                documentVersion: versionOf(sourcePath),
                selection: tests == null
                    ? null
                    : [...tests].map(([name, cases]) => ({ name, cases: cases == null ? null : [...cases] }))
            };
            const request = {
                program: sourcePath,
                folder: this.workspace.getWorkingDirectory(file.uri),
                unsaved: this.workspace.listUnsaved(),
                selection: executed.selection,
                measuresCoverage,
                signal,
                onStart: test => report.start(test),
                onResult: result => this.resultStore.record(executed, report.result(result))
            };

            // La confianza pudo cambiar mientras se leía.
            this.capabilities.require(capability);
            this.resultStore.begin(executed);

            const outcome = isDebugging
                ? await this.testDebugger.debug({ ...request, uri: file.uri, run })
                : await this.runTests(sdk, request);

            if (outcome.problems != null) {
                this.#reject(run, file, this.#describeProblems(outcome.problems, file));
                return;
            }

            report.end(outcome, tests);
            if (outcome.isCancelled) {
                // También la detiene quien cierra la sesión de depuración.
                abort.abort();
            } else if (measuresCoverage) {
                // Lo que midió una ejecución a medias no dice qué falta por probar.
                this.coverageReporter.add(run, { points: outcome.points, measurements: report.measurements, versionOf });
            }
        } catch (error) {
            // Cancelar mientras se abre el depurador no es un fallo del archivo.
            if (signal.aborted) { return; }
            if (SDK_PROBLEMS.has(error?.code)) {
                // Los demás archivos fallarían por lo mismo.
                this.sdk.explain(error);
                abort.abort();
            } else {
                this.developerLogger.error(formatDeveloperError(error));
            }
            this.#reject(run, file, [new this.vscode.TestMessage(error?.publicMessage ?? NOT_RUN)]);
        } finally {
            this.resultStore.end({ sourcePath: file.uri.fsPath });
        }
    }

    /** El archivo no se puede ejecutar: es él quien falla, y no cada una de sus pruebas. */
    #reject(run, file, messages) {
        run.errored(file.item, messages);
        run.appendOutput(toTerminal(`${path.basename(file.uri.fsPath)}: ${messages.map(item => item.message).join("\n")}\n\n`),
            undefined, file.item);
    }

    #describeProblems(problems, file) {
        const messages = problems.slice(0, MAXIMUM_ERRORS).map(({ message, location }) => {
            const item = new this.vscode.TestMessage(message);

            if (location != null) { item.location = locate(this.vscode, file, location); }

            return item;
        });

        return messages.length === 0 ? [new this.vscode.TestMessage(NOT_RUN)] : messages;
    }
}

/** Lleva los resultados de un archivo al panel, según llegan. */
class FileReport {
    #item = null;
    // Los casos que se ejecutaron de cada prueba.
    #cases = new Map();
    #measurements = [];

    constructor({ vscode, tree, run, file }) {
        this.vscode = vscode;
        this.tree = tree;
        this.run = run;
        this.file = file;
        this.presenter = new TestResultsPresenter({
            logger: { log: text => run.appendOutput(toTerminal(`${text}\n`), undefined, this.#item ?? undefined) },
            terminalUI: new TerminalUI({ stream: {}, ansiEnabled: true, liveUpdatesEnabled: false })
        });
        this.presenter.begin(path.basename(file.uri.fsPath));
    }

    /** Lo que midió cada prueba, si se midió. */
    get measurements() {
        return this.#measurements;
    }

    start(test) {
        const item = this.#find(test);

        if (item != null) { this.run.started(item); }
    }

    /** @returns {any} el mismo resultado, con el lugar de la prueba si no se sabe dónde ocurrió */
    result(result) {
        const item = this.#find(result);

        if (result.status !== "passed" && result.location == null) {
            result = { ...result, location: this.#locateTest(item) };
        }
        this.#item = item;
        this.presenter.result(result);
        this.#item = null;
        if (item == null) { return result; }
        this.#measurements.push({ item, counts: result.coverage });

        switch (result.status) {
            case "passed":
                this.run.passed(item, result.durationMs);
                break;
            case "skipped":
                this.run.skipped(item);
                break;
            case "failed":
                this.run.failed(item, this.#createMessage(result), result.durationMs);
                break;
            default:
                this.run.errored(item, this.#createMessage(result), result.durationMs);
        }

        return result;
    }

    end(outcome, tests) {
        this.presenter.end(outcome);

        for (const [name, items] of this.#cases) {
            const wasComplete = tests == null || tests.get(name) === null;

            // Pudo cambiar de nombre en el editor mientras se ejecutaba.
            if (wasComplete && !outcome.isCancelled && this.file.tests.has(name)) {
                this.tree.keepCases(this.file.tests.get(name), items);
            }
        }
    }

    #locateTest(item) {
        const { start, end } = item?.range ?? { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };

        return {
            sourcePath: this.file.uri.fsPath, sourceName: null,
            startLine: start.line + 1, startColumn: start.character + 1, endLine: end.line + 1, endColumn: end.character
        };
    }

    /** Null si la prueba desapareció del archivo mientras se ejecutaba. */
    #find({ name, caseIndex, caseName }) {
        const test = this.file.tests.get(name);

        if (test == null || caseIndex == null) {
            return test ?? null;
        }

        const items = this.#cases.get(name) ?? [];
        const item = this.tree.ensureCase(test, caseIndex, caseName);

        if (!items.includes(item)) { items.push(item); }
        this.#cases.set(name, items);

        return item;
    }

    #createMessage({ message, location }) {
        // El editor sólo muestra la primera línea junto al código: que tenga los dos valores.
        const item = new this.vscode.TestMessage(joinComparedValues(message));

        item.location = locate(this.vscode, this.file, location);

        return item;
    }
}

/** Una ubicación del lenguaje: en ese archivo o en uno que incluye. */
function locate(vscode, file, { sourcePath, ...location }) {
    return createVSCodeLocation(vscode, {
        uri: file.uri,
        // Sin el documento abierto, VS Code ajusta el rango a sus líneas.
        lineCount: Number.MAX_SAFE_INTEGER,
        lineAt: () => ({ text: { length: Number.MAX_SAFE_INTEGER } })
    }, { ...location, sourceId: sourcePath });
}

function toTerminal(text) {
    return text.replace(/\r?\n/gu, "\r\n");
}
