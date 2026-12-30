import { requirePort } from "../../../src/api/shared/application.js";
import { LanguageError } from "../../../src/api/shared/diagnostics.js";
import { createVSCodeRange, toLanguagePosition } from "../../../extension/adapters/VSCodeLocations.js";
import { DocumentProvider } from "./DocumentProvider.js";

/** Adapta los planes de cambio de nombre a las ediciones de VS Code. */
export class CLRSRenameProvider extends DocumentProvider {

    constructor(options = {}) {
        super(options);
        this.renameService = requirePort(options.renameService, "renameService", ["prepareRename", "planRename"]);
    }

    prepareRename(document, position) {
        return this.#plan(document, position, request => {
            const { name, location } = this.renameService.prepareRename(request);

            return { range: createVSCodeRange(this.vscode, document, location), placeholder: name };
        });
    }

    provideRenameEdits(document, position, newName) {
        return this.#plan(document, position, request => {
            const plan = this.renameService.planRename({ ...request, newName });
            const workspaceEdit = new this.vscode.WorkspaceEdit();

            for (const { location, newText } of plan.edits) {
                workspaceEdit.replace(document.uri, createVSCodeRange(this.vscode, document, location), newText);
            }

            // Aviso breve, sin interrumpir: los archivos que incluyen a este
            // no se editaron.
            if (plan.notice) {
                this.vscode.window?.setStatusBarMessage?.(plan.notice, 8000);
            }

            return workspaceEdit;
        });
    }

    /** VS Code muestra el mensaje del error; uno interno sólo dice que no se pudo. */
    #plan(document, position, plan) {
        if (!this.isSupported(document)) {
            return null;
        }

        try {
            return plan({
                snapshot: this.documentAnalysisService.analyzeDocument(document),
                position: toLanguagePosition(position)
            });
        } catch (error) {
            if (error instanceof LanguageError && error.audience !== "developer") {
                throw new Error(error.publicMessage, { cause: error });
            }

            this.report(error);
            throw new Error("No fue posible completar el renombrado debido a un error interno.", { cause: error });
        }
    }
}
