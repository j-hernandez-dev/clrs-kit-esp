import {
    ApplicationError,
    applicationFailure,
    applicationSuccess,
    requirePort
} from "../../src/api/shared/application.js";
import { isTestFile } from "../../src/api/shared/standard-library.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";

const EXPORT_CANCELLED = "CLRS_JS_EXPORT_CANCELLED";

export class CodeCommandController {

    constructor(options) {
        this.capabilities = requirePort(options.capabilities, "workspaceCapabilities", ["check"]);
        this.host = requirePort(
            options.host,
            "codeHost",
            [
                "getActiveDocument",
                "withExportProgress",
                "showGeneratedPath"
            ]
        );
        this.sdk = requirePort(options.sdk, "sdk", ["find", "explain", "explainIfMissing"]);
        this.runner = requirePort(options.runner, "programRunner", ["run", "stop"]);
        this.presenter = requirePort(
            options.presenter,
            "notificationPresenter",
            ["present", "info"]
        );
        this.generateJavaScriptUseCase =
            requirePort(
                options
                    .generateJavaScriptUseCase,
                "generateJavaScriptUseCase",
                ["execute"]
            );
    }

    /** @param {any} [uri] el documento del botón que se pulsó */
    async runProgram(uri = null) {
        return this.runDocument(this.host.getActiveDocument(uri));
    }

    async runDocument(
        document,
        { isCurrent = () => true } = {}
    ) {
        const denied = this.capabilities.check(WorkspaceCapability.RUN_PROGRAM);
        if (denied) { return this.presentFailure(denied); }

        if (!document) {
            return this.presentFailure(
                ApplicationError
                    .noActiveDocument()
            );
        }

        // Antes de guardar: no se pide un nombre para un programa que no se va a poder ejecutar.
        let sdk;

        try {
            sdk = await this.sdk.find();
        } catch (error) {
            this.sdk.explain(error);
            return applicationFailure(error);
        }

        const saved = await document.save();

        if (saved === false || !isCurrent()) {
            return applicationSuccess({
                cancelled: true
            });
        }

        const launchDenied = this.capabilities.check(WorkspaceCapability.RUN_PROGRAM);
        if (launchDenied) { return this.presentFailure(launchDenied); }
        try {
            await this.runner.run(sdk, document);
        } catch (error) {
            return this.presentFailure(error);
        }
        this.presenter.info(
            isTestFile(document.filePath)
                ? "Ejecutando pruebas."
                : "Ejecutando código."
        );

        return applicationSuccess({
            sdkVersion: sdk.version,
            sourcePath:
                document.filePath
        });
    }

    /** @param {any} [uri] el documento del botón que se pulsó */
    async generateJavaScript(uri = null) {
        const denied = this.capabilities.check(WorkspaceCapability.WRITE_FILES);
        if (denied) { return this.presentFailure(denied); }

        const document = this.host.getActiveDocument(uri);

        if (!document) { return this.presentFailure(ApplicationError.noActiveDocument()); }
        if (document.isUntitled) {
            return this.presentFailure(ApplicationError.invalidRequest(
                "Guarda el programa antes de generar su código JavaScript: el proyecto se crea en su misma carpeta."));
        }

        const sourcePath = document.filePath;
        const sourceCode = document.getText();
        const result = await this.host.withExportProgress(signal => {
            const exportDenied = this.capabilities.check(WorkspaceCapability.WRITE_FILES);

            return exportDenied
                ? applicationFailure(exportDenied)
                : this.generateJavaScriptUseCase.execute({ sourceCode, sourcePath, signal });
        });

        if (result.ok) {
            this.host.showGeneratedPath(result.value.outputPath, result.value);
        } else if (result.errors[0]?.code === EXPORT_CANCELLED) {
            // Lo pidió quien exporta: no es un error.
            this.presenter.info(result.errors[0].publicMessage);
        } else {
            this.presenter.present(result);
        }

        return result;
    }

    stopProgram(sourcePath = null) {
        const stopped =
            this.runner.stop(sourcePath);

        this.presenter.info(
            stopped
                ? "Ejecución de código CLRS detenida."
                : "No hay ninguna ejecución de código CLRS activa."
        );

        return applicationSuccess({
            stopped
        });
    }

    toggleCost(
        viewState,
        codeLensProvider,
        updateDecorations
    ) {
        viewState.showCost =
            !viewState.showCost;

        if (viewState.showCost) { void this.sdk.explainIfMissing(); }

        this.presenter.info(
            viewState.showCost
                ? "Mostrando costo algorítmico."
                : "Ocultando costo algorítmico."
        );
        codeLensProvider.refresh();
        updateDecorations();

        return applicationSuccess({
            showCost: viewState.showCost
        });
    }

    presentFailure(error) {
        const result =
            applicationFailure(error);

        this.presenter.present(result);

        return result;
    }
}
