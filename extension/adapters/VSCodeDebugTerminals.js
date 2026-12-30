import { createTerminalEnvironment } from "../../src/api/host/execution.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { VSCodeExecutionSessions } from "./VSCodeExecutionSessions.js";

/** Abre una terminal para cada programa que se depura. */
export class VSCodeDebugTerminals {
    constructor(vscodeApi, { capabilities, terminalName, ...sessions }) {
        this.vscode = vscodeApi;
        this.capabilities = capabilities;
        this.terminalName = terminalName;
        this.sessions = new VSCodeExecutionSessions(sessions);
        this.subscription = vscodeApi.window.onDidCloseTerminal?.(terminal => this.sessions.terminalClosed(terminal));
    }

    launch(interpreterPath, sourcePath, options = {}) {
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

    dispose() {
        this.sessions.dispose();
        this.subscription?.dispose?.();
    }
}
