import { watchSourceFile } from "../../../extension/adapters/SourceFileWatcher.js";

/**
 * Mantiene al día los análisis de los documentos que incluyen otros
 * archivos: avisa al servicio de análisis cuando un archivo incluido cambia
 * en un buffer abierto o en el disco, también fuera del workspace.
 */
export class IncludeDependencyMonitor {

    constructor({ vscodeApi, documentAnalysisService }) {
        this.vscode = vscodeApi;
        this.documentAnalysisService = documentAnalysisService;
        this.watchers = new Map();
        this.disposables = [];
        this.disposed = false;
    }

    start() {
        const { workspace } = this.vscode;
        const fromDocument = document => {
            if (document?.uri?.scheme === "file") {
                this.invalidate(document.uri.fsPath);
            }
        };

        this.disposables.push(
            workspace.onDidChangeTextDocument(event => fromDocument(event.document)),
            // Al cerrarse sin guardar, el contenido vuelve a ser el del disco.
            workspace.onDidCloseTextDocument(fromDocument),
            this.documentAnalysisService.onDidChangeDependencies(paths => this.watch(paths))
        );
        this.watch(this.documentAnalysisService.dependencies);

        return this;
    }

    invalidate(path) {
        if (!this.disposed) {
            this.documentAnalysisService.invalidateSource(path);
        }
    }

    /** Un vigilante por archivo; también los que aún no existen. */
    watch(paths) {
        if (this.disposed) {
            return;
        }

        const wanted = new Set(paths);

        for (const [path, watcher] of this.watchers) {
            if (!wanted.has(path)) {
                watcher.dispose();
                this.watchers.delete(path);
            }
        }

        for (const path of wanted) {
            if (!this.watchers.has(path)) {
                this.watchers.set(path, watchSourceFile(this.vscode, path, () => this.invalidate(path)));
            }
        }
    }

    dispose() {
        if (this.disposed) {
            return;
        }

        this.disposed = true;

        for (const watcher of this.watchers.values()) {
            watcher.dispose();
        }

        this.watchers.clear();

        for (const disposable of this.disposables.reverse()) {
            disposable.dispose();
        }

        this.disposables = [];
    }
}
