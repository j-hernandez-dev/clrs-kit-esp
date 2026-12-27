import { createTerminalEnvironment } from "../../src/api/host/execution.js";

import { EditorDocument } from "./EditorDocument.js";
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
        this.documentResolver = dependencies.documentResolver;
        this.sessions = new VSCodeExecutionSessions(dependencies);
        this.terminalCloseSubscription = this.vscode.window.onDidCloseTerminal?.(
            terminal => this.sessions.terminalClosed(terminal)
        );
    }

    /** @param {any} [uri] el documento del botón que se pulsó */
    getActiveDocument(uri = null) {
        const editor = this.documentResolver.getTextEditor(uri);

        return editor == null ? null : new EditorDocument(this.vscode, editor.document);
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
        const execution = this.sessions.start(sourcePath, options);

        try {
            const terminal = this.vscode.window.createTerminal({
                name: this.terminalName,
                shellPath: "node",
                shellArgs: [interpreterPath, sourcePath, ...execution.argumentList],
                isTransient: true,
                env: createTerminalEnvironment()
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

    async withExportProgress(operation) {
        return this.vscode.window.withProgress({ location: this.vscode.ProgressLocation.Notification,
            title: "Generando el proyecto JavaScript", cancellable: true }, async (_progress, token) => {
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
