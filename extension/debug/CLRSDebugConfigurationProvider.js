import path from "node:path";
import { requireFunction, requirePort } from "../../src/api/shared/application.js";
import { isTestFile } from "../../src/api/shared/standard-library.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";

export class CLRSDebugConfigurationProvider {

    constructor(options) {
        this.capabilities = requirePort(options.capabilities, "workspaceCapabilities", ["check"]);
        this.host = options.host;
        this.debugTests = requireFunction(options.debugTests, "debugTests");
        this.presenter = options.presenter;
        this.debugType = options.debugType;
        this.debugName = options.debugName;
    }

    provideDebugConfigurations() {
        if (this.capabilities.check(WorkspaceCapability.DEBUG_PROGRAM)) { return []; }

        const document =
            this.host.getActiveDocument();

        return document
            ? [this.createConfiguration(document)]
            : [];
    }

    resolveDebugConfiguration(
        folder,
        configuration
    ) {
        return this.resolve(configuration);
    }

    resolveDebugConfigurationWithSubstitutedVariables(
        folder,
        configuration
    ) {
        return this.resolve(configuration);
    }

    createConfiguration(document) {
        return {
            type: this.debugType,
            request: "launch",
            name: this.debugName,
            program: document.filePath,
            stopOnEntry: true,
            __clrsDocumentVersion:
                document.version
        };
    }

    resolve(configuration = {}) {
        const denied = this.capabilities.check(WorkspaceCapability.DEBUG_PROGRAM);
        if (denied) {
            this.presenter.error(denied.message);
            return undefined;
        }

        const activeDocument =
            this.host.getActiveDocument();
        const program =
            !configuration.program ||
            configuration.program === "${file}"
                ? activeDocument?.filePath
                : configuration.program;

        if (
            typeof program !== "string" ||
            path.extname(program)
                .toLocaleLowerCase("en") !==
                ".clrs"
        ) {
            this.presenter.error(
                "Selecciona un archivo CLRS válido antes de iniciar la depuración."
            );
            return undefined;
        }

        // F5 en un archivo de pruebas las depura: como programa no haría nada.
        if (isTestFile(program) && configuration.__clrsTests == null) {
            void this.debugTests(program);
            return undefined;
        }

        return {
            ...configuration,
            type: this.debugType,
            request:
                configuration.request ??
                "launch",
            name:
                configuration.name ??
                this.debugName,
            program,
            stopOnEntry:
                configuration
                    .stopOnEntry ?? true,
            __clrsDocumentVersion:
                configuration
                    .__clrsDocumentVersion ??
                (
                    activeDocument
                        ?.filePath === program
                        ? activeDocument.version
                        : null
                )
        };
    }
}
