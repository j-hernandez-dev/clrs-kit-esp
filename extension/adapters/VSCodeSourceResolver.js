import { NodeSourceResolver } from "../../src/api/host/execution.js";
import { sourcePathKey } from "../../src/api/host/language.js";

/**
 * Resolutor de fuentes del editor: un archivo incluido que está abierto se
 * lee de su buffer, aunque tenga cambios sin guardar; los demás, del disco.
 * La identidad de cada archivo la decide el disco (su ruta real).
 */
export class VSCodeSourceResolver {

    constructor({ vscodeApi, diskResolver = new NodeSourceResolver() }) {
        this.vscode = vscodeApi;
        this.diskResolver = diskResolver;
    }

    canonicalize(path) {
        return this.diskResolver.canonicalize(path);
    }

    read(sourceId) {
        const document = this.findOpenDocument(sourceId);

        return document == null
            ? this.diskResolver.read(sourceId)
            : document.getText();
    }

    listDirectory(directory) {
        return this.diskResolver.listDirectory(directory);
    }

    findOpenDocument(sourceId) {
        const key = sourcePathKey(sourceId);

        return (this.vscode.workspace.textDocuments ?? []).find(document =>
            document.isClosed !== true &&
            document.uri?.scheme === "file" &&
            sourcePathKey(document.uri.fsPath) === key
        ) ?? null;
    }
}
