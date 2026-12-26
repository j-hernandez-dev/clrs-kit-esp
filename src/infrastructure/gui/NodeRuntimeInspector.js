import { GuiDependencyError, checkGuiCancellation } from "./GuiDependencyError.js";
import { checkGuiRuntimeCompatibility } from "../../runtime/gui/GuiEnvironmentProbe.js";
import { resolveNodeExecutable, resolveNpmCli } from "../process/NodeToolchain.js";

export class NodeRuntimeInspector {
    constructor(processAdapter, command = "node", options = {}) {
        this.process = processAdapter;
        this.command = command;
        this.resolveExecutable = options.resolveExecutable ?? resolveNodeExecutable;
        this.own = options.own ?? process;
    }

    async inspect({ signal } = {}) {
        checkGuiCancellation(signal);
        try {
            const environment = this.process.environment ?? process.env;
            const command = await this.resolveExecutable(this.command, { environment });
            checkGuiCancellation(signal);
            const runtime = await this.isOwn(command, environment) ? describeRuntime(this.own) : await this.ask(command, signal);
            const compatibility = checkGuiRuntimeCompatibility({ versions: { node: runtime?.version },
                platform: runtime?.platform, arch: runtime?.arch });
            if (!compatibility.ok || runtime.electron !== false || !/^[0-9]+$/u.test(runtime.abi ?? "")
                || typeof runtime.executable !== "string" || !isFullyQualified(runtime.executable)) {
                throw new Error("El binario no corresponde a un runtime Node compatible.");
            }
            const executable = await this.resolveExecutable(runtime.executable, { environment });
            checkGuiCancellation(signal);
            return Object.freeze({ ...runtime, executable });
        } catch (error) {
            checkGuiCancellation(signal);
            throw new GuiDependencyError("CLRS_GUI_DEP_NODE_UNSUPPORTED", error);
        }
    }

    /** El Node elegido suele ser el que ya ejecuta este código: no hace falta iniciar otro para preguntarle. */
    async isOwn(command, environment) {
        if (this.own.versions.electron) { return false; }
        return command === await this.resolveExecutable(this.own.execPath, { environment }).catch(() => null);
    }

    async ask(command, signal) {
        const result = await this.process.run(command, ["-p", `JSON.stringify((${describeRuntime.toString()})(process))`], { signal });
        if (result.code !== 0) { throw new Error("Node no inició."); }
        return JSON.parse(result.stdout);
    }
}

function describeRuntime({ execPath, versions, platform, arch }) {
    return { executable: execPath, version: versions.node, abi: versions.modules, platform, arch, electron: !!versions.electron };
}

function isFullyQualified(value) {
    return process.platform === "win32" ? /^(?:[A-Za-z]:[\\/]|\\\\)/u.test(value) : value.startsWith("/");
}

/** Usa el CLI JavaScript de npm con el Node seleccionado, también en Windows. */
export async function findNpmCli(runtime, environment = process.env) {
    try { return await resolveNpmCli(runtime.executable, environment); }
    catch (error) { throw new GuiDependencyError("CLRS_GUI_DEP_NPM_NOT_FOUND", error); }
}
