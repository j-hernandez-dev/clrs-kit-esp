import { createDisposableGroup } from "../application/DisposableStore.js";
import { isRequirementDocument } from "./RequirementDocuments.js";

const SOURCE_GLOB = "**/*.clrs";

/**
 * Avisa de todo lo que puede cambiar un proyecto de requisitos: lo que se
 * escribe en el editor y los archivos `.clrs` del espacio de trabajo.
 *
 * VS Code no informa de una carpeta movida desde otro programa ni de lo que
 * está fuera del espacio de trabajo. Esos cambios se hacen con otra ventana al
 * frente, así que también se avisa al volver a VS Code.
 */
export class RequirementChangeMonitor {
    #listeners = new Set();
    #resources;

    constructor({ vscodeApi: { workspace, window }, languageId }) {
        const notify = () => {
            for (const listener of this.#listeners) {
                listener();
            }
        };
        const notifyDocument = document => {
            if (isRequirementDocument(document, languageId)) {
                notify();
            }
        };

        this.#resources = createDisposableGroup(scope => {
            scope.add(workspace.onDidOpenTextDocument(notifyDocument));
            scope.add(workspace.onDidChangeTextDocument(({ document }) => notifyDocument(document)));
            scope.add(workspace.onDidSaveTextDocument(notifyDocument));
            scope.add(workspace.onDidCloseTextDocument(notifyDocument));

            const watcher = workspace.createFileSystemWatcher(SOURCE_GLOB);
            scope.add(watcher, watcher.onDidCreate(notify), watcher.onDidChange(notify), watcher.onDidDelete(notify));

            // Mover o borrar una carpeta en el explorador no toca sus archivos uno a uno.
            scope.add(workspace.onDidRenameFiles?.(notify));
            scope.add(workspace.onDidDeleteFiles?.(notify));
            scope.add(window.onDidChangeWindowState?.(({ focused }) => focused && notify()));
        });
    }

    /** @param {() => void} listener @returns {{ dispose(): void }} */
    onDidChange(listener) {
        this.#listeners.add(listener);

        return { dispose: () => this.#listeners.delete(listener) };
    }

    dispose() {
        this.#listeners.clear();
        this.#resources.dispose();
    }
}
