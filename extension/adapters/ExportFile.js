import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";

export const PDF_FILE = Object.freeze({ label: "PDF", extension: "pdf" });
export const MARKDOWN_FILE = Object.freeze({ label: "Markdown", extension: "md" });

/**
 * Propone un nombre junto al documento y escribe donde el usuario decida.
 * Devuelve false si cancela o si la ventana que lo pidió ya no está.
 *
 * @param {{ vscodeApi: any, capabilities: object }} host
 * @param {Uint8Array} contents
 * @param {{
 *   documentUri: any, directory?: any, fileName: string, saveLabel: string,
 *   type: { label: string, extension: string }, isCurrent?: () => boolean
 * }} options
 *   `directory` sustituye a la carpeta del documento.
 */
export async function saveExportFile({ vscodeApi, capabilities }, contents, {
    documentUri, directory = null, fileName, saveLabel, type, isCurrent = () => true
}) {
    const { Uri, window, workspace } = vscodeApi;

    capabilities.require(WorkspaceCapability.WRITE_FILES);
    const folder = directory ?? (documentUri.scheme === "file"
        ? Uri.joinPath(documentUri, "..")
        : workspace.workspaceFolders?.[0]?.uri);
    const uri = await window.showSaveDialog({
        saveLabel,
        filters: { [type.label]: [type.extension] },
        ...(folder == null ? {} : { defaultUri: Uri.joinPath(folder, fileName) })
    });

    if (!uri || !isCurrent()) {
        return false;
    }

    // La confianza pudo cambiar con el diálogo abierto.
    capabilities.require(WorkspaceCapability.WRITE_FILES);
    await workspace.fs.writeFile(uri, contents);

    return true;
}
