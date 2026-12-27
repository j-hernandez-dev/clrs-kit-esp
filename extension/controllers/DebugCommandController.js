import {
    ApplicationError,
    applicationFailure,
    applicationSuccess,
    requireFunction,
    requirePort
} from "../../src/api/shared/application.js";
import { isTestFile } from "../../src/api/shared/standard-library.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";

export class DebugCommandController {

    constructor(options) {
        this.capabilities = requirePort(options.capabilities, "workspaceCapabilities", ["check"]);
        this.host = requirePort(
            options.host,
            "debugHost",
            [
                "getActiveDocument",
                "getWorkspaceFolder",
                "startDebugging"
            ]
        );
        this.debugTests = requireFunction(options.debugTests, "debugTests");
        this.presenter = requirePort(
            options.presenter,
            "notificationPresenter",
            ["present", "info"]
        );
        this.debugType = options.debugType;
        this.debugName = options.debugName;
    }

    /** @param {any} [uri] el documento del botón que se pulsó */
    async startDebugging(uri = null) {
        const denied = this.capabilities.check(WorkspaceCapability.DEBUG_PROGRAM);
        if (denied) { return this.presentFailure(denied); }

        const document = this.host.getActiveDocument(uri);

        if (!document) {
            return this.presentFailure(
                ApplicationError.invalidRequest(
                    "Abre un archivo CLRS antes de iniciar la depuración."
                )
            );
        }

        const saved = await document.save();

        if (saved === false) {
            return applicationSuccess({
                cancelled: true
            });
        }

        const launchDenied = this.capabilities.check(WorkspaceCapability.DEBUG_PROGRAM);
        if (launchDenied) { return this.presentFailure(launchDenied); }

        if (isTestFile(document.filePath)) {
            await this.debugTests(document.filePath);
            return applicationSuccess({ started: true });
        }

        const configuration = {
            type: this.debugType,
            request: "launch",
            name: this.debugName,
            program: document.filePath,
            stopOnEntry: true,
            __clrsDocumentVersion:
                document.version
        };
        const started =
            await this.host.startDebugging(
                this.host.getWorkspaceFolder(
                    document
                ),
                configuration
            );

        if (!started) {
            return this.presentFailure(
                ApplicationError.invalidRequest(
                    "VS Code no pudo iniciar la sesión de depuración CLRS."
                )
            );
        }

        this.presenter.info(
            "Sesión de depuración CLRS iniciada."
        );

        return applicationSuccess({
            started,
            configuration
        });
    }

    presentFailure(error) {
        const result =
            applicationFailure(error);

        this.presenter.present(result);

        return result;
    }
}
