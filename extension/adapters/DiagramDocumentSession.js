import path from "node:path";
import { sourcePathKey } from "../../src/api/host/language.js";

/**
 * Un documento de VS Code y, si se eligió, la parte que se dibuja.
 *
 * El enlace es con el archivo, no con el editor: sigue al que lo muestre, también
 * si se mueve de grupo o de ventana, y al documento nuevo que crea VS Code al
 * volver a abrir un archivo cerrado.
 */
export class DiagramDocumentSession {
    #seenVersion;

    constructor(vscodeApi, editor, { wholeDocument = false } = {}) {
        this.vscode = vscodeApi;
        this.editor = editor;
        this.#setDocument(editor.document);

        const { selection } = editor;

        this.sourceScope = wholeDocument || selection.isEmpty
            ? null
            : alignScope(editor.document.getText(), {
                startOffset: editor.document.offsetAt(selection.start),
                endOffset: editor.document.offsetAt(selection.end)
            });
        this.lastSelection = createSelectionLocation(selection);
    }

    get version() {
        return this.document.version ?? null;
    }

    isWholeDocument() {
        return this.sourceScope == null;
    }

    /** Si el fragmento está hecho de líneas completas: sólo entonces se puede insertar o eliminar en él. */
    isAligned() {
        if (this.sourceScope == null) { return true; }

        const text = this.document.getText();
        const { startOffset, endOffset } = this.#getScope(text);
        const next = text.indexOf("\n", endOffset);

        return text.slice(text.lastIndexOf("\n", startOffset - 1) + 1, startOffset) === "" &&
            text.slice(endOffset, next < 0 ? text.length : next).trim() === "";
    }

    getSource() {
        const text = this.document.getText();

        if (this.sourceScope == null) { return text; }

        const { startOffset, endOffset } = this.#getScope(text);

        return text.slice(startOffset, endOffset);
    }

    /** Lo que hay en el archivo antes y después del fragmento, o null si se dibuja entero. */
    getSurroundings() {
        if (this.sourceScope == null) { return null; }

        const text = this.document.getText();
        const { startOffset, endOffset } = this.#getScope(text);

        return { before: text.slice(0, startOffset), after: text.slice(endOffset) };
    }

    getSourceOrigin() {
        if (this.sourceScope == null) { return { startLine: 1, startColumn: 1 }; }

        const position = this.document.positionAt(this.#getScope(this.document.getText()).startOffset);

        return { startLine: position.line + 1, startColumn: position.character + 1 };
    }

    getSelection() {
        const editor = this.resolveEditor();

        if (editor) { this.lastSelection = createSelectionLocation(editor.selection); }

        return this.lastSelection;
    }

    /** Una traza o una cobertura son de la revisión que se ejecutó. */
    matchesExecutionTrace({ sourcePath, documentVersion } = {}) {
        return Boolean(sourcePath) && pathKey(sourcePath) === pathKey(this.filePath) &&
            (documentVersion == null || documentVersion === this.version);
    }

    matchesSession(other) {
        return other?.documentUri === this.documentUri &&
            this.sourceScope?.startOffset === other.sourceScope?.startOffset &&
            this.sourceScope?.endOffset === other.sourceScope?.endOffset;
    }

    /** Pasa a seguir el editor de otra sesión del mismo documento. */
    adopt(other) {
        this.updateEditor(other.editor);

        return this.updateDocument(other.document);
    }

    /**
     * Un cambio del archivo. Devuelve null si no hay nada nuevo que dibujar, por
     * ejemplo al guardar; `isReopened`, si es otro documento y su cuenta de
     * versiones no se puede comparar con la anterior.
     *
     * @returns {{ isReopened: boolean }|null}
     */
    updateDocument(document, contentChanges = []) {
        if (document?.uri?.toString() !== this.documentUri) { return null; }

        const previous = this.document;
        const isReopened = document !== previous;

        if (!isReopened && document.version === this.#seenVersion) { return null; }

        this.#setDocument(document);

        if (isReopened) {
            // VS Code suele devolver el mismo texto con su misma versión.
            return document.version === previous.version && document.getText() === previous.getText() ? null : { isReopened };
        }

        if (this.sourceScope != null) {
            this.sourceScope = {
                startOffset: transformOffset(this.sourceScope.startOffset, contentChanges, false),
                endOffset: transformOffset(this.sourceScope.endOffset, contentChanges, true)
            };
        }

        return { isReopened };
    }

    updateEditor(editor) {
        if (editor?.document?.uri?.toString() !== this.documentUri) { return false; }

        this.editor = editor;
        this.lastSelection = createSelectionLocation(editor.selection);

        return true;
    }

    /** Vuelve a abrir el archivo, sin mostrarlo. Falla si ya no existe. */
    async reopen() {
        return this.updateDocument(await this.vscode.workspace.openTextDocument(this.document.uri));
    }

    async revealLocation(location) {
        const target = normalizeLocation(location);

        if (target == null) { return false; }

        const { Range, Selection, TextEditorRevealType, window } = this.vscode;
        const range = this.document.validateRange(new Range(
            target.startLine - 1, target.startColumn - 1, target.endLine - 1, target.endColumn - 1
        ));
        const { viewColumn } = this.resolveEditor() ?? {};
        const editor = await window.showTextDocument(this.document, {
            preserveFocus: false, preview: false, ...(viewColumn != null && { viewColumn })
        });

        this.updateEditor(editor);
        editor.selection = new Selection(range.start, range.start);
        editor.revealRange(range, TextEditorRevealType.InCenterIfOutsideViewport);

        return true;
    }

    /** Aplica un plan como una sola edición de VS Code, si el documento sigue siendo el que lo produjo. */
    async applyEdits({ expectedDocumentVersion, sourceOrigin, edits } = {}) {
        const origin = this.getSourceOrigin();

        if (expectedDocumentVersion !== this.version || this.document.isClosed === true ||
            sourceOrigin?.startLine !== origin.startLine || sourceOrigin.startColumn !== origin.startColumn ||
            !Array.isArray(edits) || edits.length === 0) {
            return false;
        }

        const source = this.getSource();
        const base = this.getSurroundings()?.before.length ?? 0;
        const workspaceEdit = new this.vscode.WorkspaceEdit();

        for (const edit of edits) {
            if (!isSourceEdit(edit) || source.slice(edit.startOffset, edit.endOffset) !== edit.expectedText) { return false; }

            workspaceEdit.replace(this.document.uri, new this.vscode.Range(
                this.document.positionAt(base + edit.startOffset), this.document.positionAt(base + edit.endOffset)
            ), edit.newText);
        }

        return this.vscode.workspace.applyEdit(workspaceEdit);
    }

    async save() {
        const initial = this.document;

        if (!initial.isUntitled) { return initial.save(); }

        // workspace.save devuelve la URI realmente guardada por VS Code.
        // El editor activo puede haber cambiado durante el diálogo de Guardar como.
        const uri = await this.vscode.workspace.save(initial.uri);

        if (!uri || uri.scheme !== "file") { return false; }

        const saved = await this.vscode.workspace.openTextDocument(uri);

        if (saved.languageId !== initial.languageId || saved.isUntitled || saved.isClosed) { return false; }

        this.#setDocument(saved);
        this.resolveEditor();

        return true;
    }

    /** El editor donde se ve el documento, o el último en el que se vio. */
    resolveEditor() {
        const isLinked = candidate => candidate?.document?.uri?.toString() === this.documentUri;
        const visible = this.vscode.window.visibleTextEditors ?? [];
        const editor = visible.find(candidate => candidate === this.editor && isLinked(candidate)) ?? visible.find(isLinked) ??
            (isLinked(this.editor) ? this.editor : null);

        if (editor) { this.editor = editor; }

        return editor;
    }

    #setDocument(document) {
        this.document = document;
        this.#seenVersion = document.version;
        this.documentUri = document.uri.toString();
        this.filePath = document.uri.fsPath ?? document.fileName;
        this.fileName = path.basename(this.filePath);
    }

    /** El fragmento, dentro de un documento que pudo volver a abrirse más corto. */
    #getScope(text) {
        const startOffset = Math.min(this.sourceScope.startOffset, text.length);

        return { startOffset, endOffset: Math.max(startOffset, Math.min(this.sourceScope.endOffset, text.length)) };
    }
}

/**
 * Lo que se seleccionó, sin líneas vacías en los extremos, con la sangría de la
 * primera y el comentario que acompañe a la última: elegir un ciclo desde su
 * primera letra es elegir sus líneas.
 */
function alignScope(text, { startOffset, endOffset }) {
    const selected = text.slice(startOffset, endOffset);

    if (selected.trim() === "") { return { startOffset, endOffset }; }

    const first = startOffset + selected.length - selected.trimStart().length;
    const last = startOffset + selected.trimEnd().length;
    const lineStart = text.lastIndexOf("\n", first - 1) + 1;
    const comment = /^[^\S\r\n]*(?:\/\/[^\r\n]*|\/\*[^\r\n]*?\*\/)(?=[^\S\r\n]*(?:\r?\n|$))/u.exec(text.slice(last));

    return {
        startOffset: text.slice(lineStart, first).trim() === "" ? lineStart : startOffset,
        endOffset: last + (comment?.[0].length ?? 0)
    };
}

function createSelectionLocation(selection) {
    const active = selection?.active;

    return active == null ? null : {
        startLine: active.line + 1, startColumn: active.character + 1,
        endLine: active.line + 1, endColumn: active.character + 1
    };
}

/** Un extremo del fragmento después de unos cambios. Lo que se escribe justo en él queda dentro. */
function transformOffset(offset, contentChanges, isEnd) {
    let delta = 0;

    for (const { rangeOffset, rangeLength, text } of contentChanges.toSorted((left, right) => left.rangeOffset - right.rangeOffset)) {
        const end = rangeOffset + rangeLength;

        if (offset < rangeOffset) { break; }

        if (offset > end || (offset === end && rangeLength > 0)) {
            delta += text.length - rangeLength;
        } else {
            return rangeOffset + delta + (isEnd ? text.length : 0);
        }
    }

    return Math.max(0, offset + delta);
}

function normalizeLocation({ startLine, startColumn, endLine, endColumn } = {}) {
    const isPosition = value => Number.isInteger(value) && value > 0;

    return !isPosition(startLine) || !isPosition(startColumn) ? null : {
        startLine, startColumn,
        endLine: isPosition(endLine) ? endLine : startLine,
        endColumn: isPosition(endColumn) ? endColumn : startColumn
    };
}

function isSourceEdit({ startOffset, endOffset, newText, expectedText }) {
    return Number.isInteger(startOffset) && startOffset >= 0 && Number.isInteger(endOffset) && endOffset >= startOffset &&
        typeof newText === "string" && typeof expectedText === "string";
}

function pathKey(value) {
    return sourcePathKey(path.resolve(String(value)));
}
