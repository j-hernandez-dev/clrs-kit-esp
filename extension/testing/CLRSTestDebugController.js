import {
    createCLRSTestResultFromDebug,
    deriveCLRSTestCaseSeed
} from "../../src/api/host/testing.js";
import {
    requireObject,
    requirePort
} from "../../src/api/shared/application.js";
import {
    CLRSTestResultPresenter
} from "./CLRSTestResultPresenter.js";
import {
    selectCLRSTestTargets
} from "./CLRSTestSelection.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { CLRSTestDebugSession } from "./CLRSTestDebugSession.js";

export const CLRS_TEST_DEBUG_PROFILE_LABEL =
    "Depurar";
export const CLRS_TEST_DEBUG_RUN_NAME =
    "Depurar prueba CLRS";

/**
 * Inicia un caso del Explorador de pruebas mediante el DAP de CLRS. El Host
 * conserva la entrada y la semilla; el TestRun sólo proyecta el resultado.
 */
export class CLRSTestDebugController {

    constructor(options = {}) {
        this.capabilities = requirePort(options.capabilities, "workspaceCapabilities", ["check"]);
        this.vscode = requireObject(
            options.vscodeApi,
            "vscodeApi"
        );
        this.debug = requirePort(
            this.vscode.debug,
            "vscodeApi.debug",
            [
                "startDebugging",
                "stopDebugging",
                "onDidStartDebugSession",
                "onDidTerminateDebugSession"
            ]
        );
        this.discoveryController = requirePort(
            options.discoveryController,
            "testDiscoveryController",
            ["getMetadata"]
        );
        this.discovery = requirePort(
            options.discovery,
            "testDiscovery",
            ["findByDefinitionPath"]
        );
        this.workspace = requirePort(
            options.workspace,
            "testWorkspace",
            [
                "toUri",
                "getWorkspaceFolder",
                "getDocumentVersion"
            ]
        );
        this.executionTraceService = requirePort(
            options.executionTraceService,
            "debugExecutionTraceService",
            ["subscribe"]
        );
        this.resultPresenter = requirePort(
            options.resultPresenter ??
                new CLRSTestResultPresenter({
                    vscodeApi: this.vscode,
                    workspace: this.workspace
                }),
            "testResultPresenter",
            ["present"]
        );
        this.controller = null;
        this.activationSubscription = null;
        this.debugType = String(options.debugType);
        this.now = options.now ?? Date.now;
        this.schedule = options.setTimeout ??
            globalThis.setTimeout;
        this.cancelSchedule = options.clearTimeout ??
            globalThis.clearTimeout;
        this.developerLogger =
            options.developerLogger ?? console;
        this.profile = null;
        this.externalSources = new Map();
        this.active = null;
        this.preparing = false;
        this.nextRunId = 1;
        this.started = false;
        this.disposed = false;

        if (
            this.discoveryController.controller !=
                null
        ) {
            this.activate(
                this.discoveryController.controller
            );
        } else if (
            typeof this.discoveryController
                .onDidActivate === "function"
        ) {
            this.activationSubscription =
                this.discoveryController
                    .onDidActivate(
                        controller => {
                            this.activate(controller);
                        }
                    );
        } else {
            requirePort(
                this.discoveryController.controller,
                "vscodeTestController",
                [
                    "createRunProfile",
                    "createTestRun"
                ]
            );
        }
    }

    start() {
        if (this.disposed) {
            throw new Error(
                "The CLRS test debug controller is disposed."
            );
        }

        this.started = true;

        if (
            this.profile != null ||
            this.controller == null
        ) {
            return this.profile;
        }

        this.profile = this.controller
            .createRunProfile(
                CLRS_TEST_DEBUG_PROFILE_LABEL,
                this.vscode.TestRunProfileKind.Debug,
                async (request, token) => {
                    await this.run(request, token);
                },
                true,
                undefined,
                false
            );
        this.profile.supportsContinuousRun = false;

        return this.profile;
    }

    activate(controller) {
        if (this.disposed) {
            return null;
        }

        const normalized = requirePort(
            controller,
            "vscodeTestController",
            ["createRunProfile", "createTestRun"]
        );

        if (
            this.controller != null &&
            this.controller !== normalized
        ) {
            throw new Error(
                "The CLRS test controller is already active."
            );
        }

        this.controller = normalized;

        return this.started
            ? this.start()
            : null;
    }

    registerExternalSource(source) {
        const normalized = requirePort(
            source,
            "externalTestSource",
            ["prepareDebug"]
        );
        const sourceId = String(normalized.id ?? "").trim();

        if (sourceId.length === 0) {
            throw new TypeError(
                "The external test source identifier is invalid."
            );
        }

        this.externalSources.set(sourceId, normalized);
        return normalized;
    }

    async run(request = {}, token = null) {
        if (this.disposed) {
            return null;
        }

        const controller = this.controller;
        const testRun = controller.createTestRun(
            request,
            CLRS_TEST_DEBUG_RUN_NAME,
            true
        );

        try {
            const targets = selectCLRSTestTargets({
                roots: controller.items,
                included: request.include,
                excluded: request.exclude,
                resolveMetadata: item =>
                    this.discoveryController
                        .getMetadata(item)
            });

            for (const target of targets) {
                testRun.enqueued(target.item);
            }

            const denied = this.capabilities.check(WorkspaceCapability.DEBUG_PROGRAM);
            if (denied) {
                this.#errorTargets(testRun, targets, denied.message);
                return testRun;
            }

            if (targets.length !== 1) {
                this.#errorTargets(
                    testRun,
                    targets,
                    targets.length === 0
                        ? "No hay una prueba CLRS seleccionada para depurar."
                        : "Selecciona un único caso CLRS para depurarlo."
                );
                return testRun;
            }

            const target = targets[0];

            if (
                !target.metadata.runnable ||
                target.metadata.kind !== "case"
            ) {
                this.#errorTargets(
                    testRun,
                    targets,
                    target.item.error ??
                        "La prueba no puede depurarse porque su definición no está disponible."
                );
                return testRun;
            }

            if (this.active != null || this.preparing) {
                this.#errorTargets(
                    testRun,
                    targets,
                    "Ya hay una prueba CLRS en depuración."
                );
                return testRun;
            }

            let prepared;

            this.preparing = true;
            try {
                prepared = await this.#prepareTarget(
                    target.metadata
                );
            } catch (error) {
                this.#report(error);
                this.#errorTargets(
                    testRun,
                    targets,
                    error?.publicMessage ??
                        "La suite ya no está disponible."
                );
                return testRun;
            } finally {
                this.preparing = false;
            }

            if (this.disposed) {
                testRun.skipped(target.item);
                return testRun;
            }

            const launchDenied = this.capabilities.check(WorkspaceCapability.DEBUG_PROGRAM);
            if (launchDenied) {
                this.#errorTargets(testRun, targets, launchDenied.message);
                return testRun;
            }

            const { suite, testCase } = prepared;

            testRun.started(target.item);

            const seed = deriveCLRSTestCaseSeed(
                0,
                suite.id,
                testCase.id
            );
            const startedAt = this.now();
            const outcome = await this.#startDebugging({
                suite,
                testCase,
                seed,
                token
            });
            const result = createCLRSTestResultFromDebug({
                outcome,
                suite,
                testCase,
                seed,
                durationMs: elapsed(
                    startedAt,
                    this.now
                )
            });

            this.resultPresenter.present({
                testRun,
                item: target.item,
                testCase,
                result,
                programPath:
                    suite.programPath
            });
        } catch (error) {
            this.#report(error);

            const targets = selectCLRSTestTargets({
                roots: controller.items,
                included: request.include,
                excluded: request.exclude,
                resolveMetadata: item =>
                    this.discoveryController
                        .getMetadata(item)
            });

            this.#errorTargets(
                testRun,
                targets,
                "No fue posible iniciar la depuración de la prueba CLRS.",
                { started: true }
            );
        } finally {
            testRun.end();
        }

        return testRun;
    }

    dispose() {
        if (this.disposed) {
            return;
        }

        this.disposed = true;
        this.active?.cancel();
        this.externalSources.clear();
        this.activationSubscription?.dispose?.();
        this.activationSubscription = null;
        this.profile?.dispose();
        this.profile = null;
        this.controller = null;
    }

    async #prepareTarget(metadata) {
        if (
            metadata.sourceId != null &&
            metadata.sourceId !== "declarative"
        ) {
            const source = this.externalSources.get(
                metadata.sourceId
            );

            if (source == null) {
                throw publicError(
                    "La fuente de pruebas ya no está disponible."
                );
            }

            return source.prepareDebug({
                sourceKey: metadata.sourceKey,
                caseId: metadata.caseId
            });
        }

        const entry = this.discovery
            .findByDefinitionPath(
                metadata.definitionPath
            );
        const testCase = entry?.suite?.cases.find(
            candidate =>
                candidate.id === metadata.caseId
        );

        if (
            entry?.status !== "ready" ||
            entry.suite == null ||
            testCase == null
        ) {
            throw publicError(
                entry?.issue?.message ??
                    "La suite ya no está disponible."
            );
        }

        return Object.freeze({
            suite: entry.suite,
            testCase
        });
    }

    #startDebugging({ suite, testCase, seed, token }) {
        const runId = `clrs-test-debug-${this.nextRunId++}`;
        const folder = this.workspace.getWorkspaceFolder(suite.programPath);
        const configuration = {
            type: this.debugType,
            request: "launch",
            name: `Depurar prueba CLRS: ${testCase.name}`,
            program: suite.programPath,
            stopOnEntry: true,
            __clrsDocumentVersion: this.workspace.getDocumentVersion(suite.programPath),
            __clrsTestRunId: runId,
            __clrsTest: {
                suiteId: suite.id,
                caseId: testCase.id,
                stdin: testCase.input.stdin,
                seed
            }
        };
        const session = new CLRSTestDebugSession({
            debug: this.debug,
            traces: this.executionTraceService,
            schedule: this.schedule,
            cancelSchedule: this.cancelSchedule,
            onError: error => this.#report(error),
            onFinish: () => {
                if (this.active === session) { this.active = null; }
            }
        });
        this.active = session;
        return session.start({ token, folder, configuration });
    }

    #errorTargets(
        testRun,
        targets,
        message,
        options = {}
    ) {
        for (const target of targets) {
            if (options.started !== true) {
                testRun.started(target.item);
            }

            testRun.errored(
                target.item,
                new this.vscode.TestMessage(message)
            );
        }
    }

    #report(error) {
        try {
            this.developerLogger.error?.(
                "CLRS test debugging failed.",
                error
            );
        } catch {
            // El registro técnico no altera la sesión ni el TestRun.
        }
    }
}

function elapsed(startedAt, now) {
    const duration = Number(now()) - Number(startedAt);

    return Number.isFinite(duration) && duration >= 0
        ? Math.floor(duration)
        : 0;
}

function publicError(publicMessage) {
    const error = new Error(publicMessage);

    error.publicMessage = publicMessage;
    return error;
}
