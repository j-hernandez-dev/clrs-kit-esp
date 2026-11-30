import { writeFileSync } from "node:fs";
import { createTerminalEnvironment } from "../../src/api/host/execution.js";

import { VSCodeExecutionSessions } from "./VSCodeExecutionSessions.js";
import { createJavaScriptProjectOutputLines } from "../presentation/JavaScriptProjectOutput.js";
import {
    createWorkspaceCapabilities,
    WorkspaceCapability
} from "../security/WorkspaceCapabilities.js";

const INTERACTIVE_COMMAND = `node --input-type=commonjs -e "const args=JSON.parse(process.env.CLRS_TERMINAL_ARGUMENTS);delete process.env.CLRS_TERMINAL_ARGUMENTS;process.argv.splice(1,0,...args);import(require('node:url').pathToFileURL(args[0]).href)"`;

export class VSCodeCodeHost {

    constructor(
        vscodeApi,
        options,
        dependencies = {}
    ) {
        this.vscode = vscodeApi;
        this.capabilities = dependencies.capabilities ?? createWorkspaceCapabilities(vscodeApi.workspace);
        this.terminalName =
            options.terminalName;
        this.outputChannelName =
            options.outputChannelName;
        this.outputChannel = null;
        this.documentResolver =
            dependencies.documentResolver ??
            null;
        this.sessions = new VSCodeExecutionSessions(dependencies);
        this.writeTemporaryFile = dependencies.writeFileSync ?? writeFileSync;
        this.terminalCloseSubscription = this.vscode.window.onDidCloseTerminal?.(
            terminal => this.sessions.terminalClosed(terminal)
        );
    }

    getActiveDocument() {
        const initialDocument =
            this.documentResolver
                ?.getDocument?.() ??
            this.vscode.window
                .activeTextEditor?.document;

        if (!initialDocument) {
            return null;
        }

        const resolveDocument = () =>
            this.documentResolver
                ?.getDocument?.() ??
            initialDocument;

        return {
            get filePath() {
                const document =
                    resolveDocument();

                return document.uri.fsPath ??
                    document.fileName;
            },
            get version() {
                return resolveDocument()
                    .version;
            },
            getText: () =>
                resolveDocument().getText(),
            save: async () => {
                if (initialDocument.isUntitled) {
                    await this.vscode.window
                        .showTextDocument(
                            initialDocument,
                            {
                                preview: false,
                                preserveFocus: false
                            }
                        );
                }

                return initialDocument.save();
            }
        };
    }

    getWorkspaceRoot(filePath) {
        if (typeof filePath === "string" && this.vscode.Uri?.file &&
            typeof this.vscode.workspace.getWorkspaceFolder === "function") {
            return this.vscode.workspace
                .getWorkspaceFolder(this.vscode.Uri.file(filePath))
                ?.uri.fsPath ?? null;
        }
        return this.vscode.workspace
            .workspaceFolders?.[0]
            ?.uri.fsPath ?? null;
    }

    runCli(interpreterPath, sourcePath, options = {}) {
        if (options.debug === true) { return this.runDebugCli(interpreterPath, sourcePath, options); }
        this.capabilities.require(WorkspaceCapability.RUN_PROGRAM);

        const execution = this.sessions.start(sourcePath, options);

        try {
            const terminal = this.vscode.window.createTerminal({
                name: this.terminalName,
                isTransient: true,
                env: {
                    ...createTerminalEnvironment(),
                    CLRS_TERMINAL_ARGUMENTS: JSON.stringify([interpreterPath, sourcePath, ...execution.argumentList])
                }
            });
            this.sessions.attachTerminal(execution, terminal);
            terminal.show();
            // Se mantiene la terminal normal y su salida visible al terminar. La
            // orden es constante: rutas/argumentos se transportan como datos.
            terminal.sendText(INTERACTIVE_COMMAND);
        } catch (error) {
            this.sessions.close(execution);
            throw error;
        }

        return this.sessions.snapshot(execution);
    }

    runDebugCli(interpreterPath, sourcePath, options) {
        this.capabilities.require(WorkspaceCapability.DEBUG_PROGRAM);
        const test = normalizeDebugTest(options.test);
        const execution = this.sessions.start(sourcePath, {
            ...options,
            testRunId: test == null ? null : options.testRunId
        });

        try {
            const env = createTerminalEnvironment();
            if (test != null) {
                const inputPath = execution.files.file("input.txt");
                this.writeTemporaryFile(inputPath, test.stdin, { encoding: "utf8", mode: 0o600, flag: "wx" });
                Object.assign(env, {
                    CLRS_TEST_MODE: "1",
                    CLRS_TEST_DEBUG: "1",
                    CLRS_TEST_SEED: String(test.seed),
                    CLRS_TEST_INPUT_FILE: inputPath
                });
            }

            const terminal = this.vscode.window.createTerminal({
                name: this.terminalName,
                shellPath: "node",
                shellArgs: [interpreterPath, sourcePath, ...execution.argumentList],
                isTransient: true,
                env
            });
            this.sessions.attachTerminal(execution, terminal);
            terminal.show();
        } catch (error) {
            this.sessions.close(execution);
            throw error;
        }

        return {
            trace: this.sessions.snapshot(execution),
            controlSession: execution.controlSession
        };
    }

    async writeClipboard(text) {
        await this.vscode.env
            .clipboard.writeText(text);
    }

    async withExportProgress(operation) {
        return this.vscode.window.withProgress({ location: this.vscode.ProgressLocation.Notification,
            title: "Generando proyecto JavaScript y resolviendo su lockfile npm", cancellable: true }, async (_progress, token) => {
            const controller = new AbortController();
            const subscription = token.onCancellationRequested(() => controller.abort());
            if (token.isCancellationRequested) { controller.abort(); }
            try { return await operation(controller.signal); }
            finally { subscription.dispose(); }
        });
    }

    showGeneratedPath(outputPath, project) {
        const channel =
            this.getOutputChannel();

        channel.clear();
        channel.show(true);
        for (const line of createJavaScriptProjectOutputLines(outputPath, project)) {
            channel.appendLine(line);
        }
    }

    stopExecution(sourcePath = null) {
        return this.sessions.stopInteractive(sourcePath);
    }

    getOutputChannel() {
        if (!this.outputChannel) {
            this.outputChannel =
                this.vscode.window
                    .createOutputChannel(
                        this.outputChannelName
                    );
        }

        return this.outputChannel;
    }

    dispose() {
        this.sessions.dispose();
        this.terminalCloseSubscription?.dispose?.();
        this.outputChannel?.dispose?.();
        this.outputChannel = null;
    }
}

function normalizeDebugTest(value) {
    if (value == null) {
        return null;
    }

    if (
        typeof value.stdin !== "string" ||
        !Number.isSafeInteger(value.seed) ||
        value.seed < 0
    ) {
        throw new TypeError(
            "The CLRS debug test configuration is invalid."
        );
    }

    return {
        stdin: value.stdin,
        seed: value.seed
    };
}
