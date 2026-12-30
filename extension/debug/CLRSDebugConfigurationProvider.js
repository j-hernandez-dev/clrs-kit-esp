import path from "node:path";

import { requireFunction, requirePort } from "../../src/api/shared/application.js";
import { isTestFile } from "../../src/api/shared/standard-library.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";

const ACTIVE_FILE = "${file}";

/** Completa y valida lo que escribe una persona en `launch.json`, o lo que falta si no hay ninguno. */
export class CLRSDebugConfigurationProvider {

    constructor(options) {
        this.capabilities = requirePort(options.capabilities, "workspaceCapabilities", ["check"]);
        this.sdk = requirePort(options.sdk, "sdk", ["find", "explain"]);
        this.host = requirePort(options.host, "debugHost", ["getActiveDocument", "getProgramFolder"]);
        this.debugTests = requireFunction(options.debugTests, "debugTests");
        this.presenter = options.presenter;
        this.debugType = options.debugType;
        this.debugName = options.debugName;
    }

    /** Lo que VS Code escribe al crear `launch.json`: sirve para cualquier archivo. */
    provideDebugConfigurations() {
        return this.capabilities.check(WorkspaceCapability.DEBUG_PROGRAM) ? [] : [{
            type: this.debugType,
            request: "launch",
            name: this.debugName,
            program: ACTIVE_FILE,
            stopOnEntry: true
        }];
    }

    /** VS Code todavía no sustituyó las variables: «${workspaceFolder}/a.clrs» aún no es una ruta. */
    async resolveDebugConfiguration(folder, configuration) {
        const { program } = configuration ?? {};

        return typeof program === "string" && program !== ACTIVE_FILE && program.includes("${")
            ? { ...configuration, type: this.debugType }
            : this.resolve(folder, configuration);
    }

    async resolveDebugConfigurationWithSubstitutedVariables(folder, configuration) {
        return this.resolve(folder, configuration);
    }

    /** @returns {Promise<any>} undefined si no se va a depurar: VS Code no dice nada más. */
    async resolve(folder, configuration = {}) {
        const denied = this.capabilities.check(WorkspaceCapability.DEBUG_PROGRAM);

        if (denied) {
            this.presenter.error(denied.message);
            return undefined;
        }

        const program = !configuration.program || configuration.program === ACTIVE_FILE
            ? this.host.getActiveDocument()?.filePath
            : this.#locate(folder, configuration.program);

        if (typeof program !== "string" || path.extname(program).toLowerCase() !== ".clrs") {
            this.presenter.error("Selecciona un archivo CLRS válido antes de iniciar la depuración.");
            return undefined;
        }

        // F5 en un archivo de pruebas las depura: como programa no haría nada.
        if (isTestFile(program) && configuration.__clrsRun == null) {
            void this.debugTests(program, { isDebugging: configuration.noDebug !== true });
            return undefined;
        }

        try {
            await this.sdk.find();
        } catch (error) {
            this.sdk.explain(error);
            return undefined;
        }

        return {
            ...configuration,
            type: this.debugType,
            request: configuration.request ?? "launch",
            name: configuration.name ?? this.debugName,
            program,
            // De donde parten los archivos que use, como al ejecutarlo sin depurar.
            cwd: configuration.cwd ?? this.host.getProgramFolder(program),
            ...(configuration.__clrsRun == null ? { stopOnEntry: configuration.stopOnEntry ?? true } : {})
        };
    }

    /** Una ruta relativa parte de la carpeta abierta, como en los demás archivos de VS Code. */
    #locate(folder, program) {
        const root = folder?.uri?.fsPath;

        return typeof program === "string" && root != null && !path.isAbsolute(program) ? path.join(root, program) : program;
    }
}
