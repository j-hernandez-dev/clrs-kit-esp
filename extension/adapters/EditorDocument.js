/** Un documento que se ejecuta, se depura o se exporta. Al guardarlo por primera vez pasa a ser su archivo. */
export class EditorDocument {

    constructor(vscodeApi, document) {
        this.vscode = vscodeApi;
        this.document = document;
    }

    get uri() { return this.document.uri; }
    get filePath() { return this.document.uri.fsPath; }
    get version() { return this.document.version; }
    get isUntitled() { return this.document.isUntitled === true; }

    getText() {
        return this.document.getText();
    }

    /** @returns {Promise<boolean>} false si no se guardó */
    async save() {
        if (this.isUntitled) {
            const { window } = this.vscode;
            // Desde el inicio guiado puede no verse el programa que se va a guardar. Si se ve al lado, ahí se queda.
            const viewColumn = window.visibleTextEditors.find(({ document }) => document === this.document)?.viewColumn;

            await window.showTextDocument(this.document, { viewColumn, preview: false, preserveFocus: false });
        }

        const saved = await saveDocument(this.vscode, this.document);

        this.document = saved ?? this.document;

        return saved != null;
    }
}

/**
 * Guarda un documento y devuelve el que queda abierto, o null si no se guardó.
 *
 * Con uno sin archivo, `document.save()` cierra su editor y no dice qué nombre se
 * eligió. `workspace.save` deja abierto el archivo nuevo y devuelve su dirección.
 */
export async function saveDocument({ workspace }, document) {
    if (!document.isUntitled) { return await document.save() ? document : null; }

    const uri = await workspace.save(document.uri);

    return uri?.scheme === "file" ? workspace.openTextDocument(uri) : null;
}
