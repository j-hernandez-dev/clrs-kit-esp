/**
 * Lo que contesta `clrs lsp`, como lo espera VS Code. Las posiciones cuentan igual en
 * los dos sitios: cambia la forma de los objetos y el número de cada clase, que en
 * VS Code empieza en cero.
 */

/** Lo que sigue a aceptar una sugerencia. LSP no puede decirlo: es del editor. */
const AFTER = Object.freeze({
    FUNCTION: { command: "editor.action.triggerParameterHints", title: "Mostrar ayuda de parámetros" },
    // Al elegir una carpeta, se siguen ofreciendo sus archivos.
    FOLDER: { command: "editor.action.triggerSuggest", title: "Sugerir" },
    // Escribir el espacio muestra enseguida las etiquetas.
    TAGS: { command: "type", title: "Continuar", arguments: [{ text: " " }] }
});
const FOLDER_KIND = 19;
const TAGS_LABEL = "@etiquetas";

export class LanguageShapes {
    constructor(vscodeApi) {
        this.vscode = vscodeApi;
    }

    // Lugares ------------------------------------------------------------------

    range({ start, end }) {
        return new this.vscode.Range(start.line, start.character, end.line, end.character);
    }

    location({ uri, range }) {
        return new this.vscode.Location(this.vscode.Uri.parse(uri), this.range(range));
    }

    edit({ range, newText }) {
        return new this.vscode.TextEdit(this.range(range), newText);
    }

    workspaceEdit({ changes }) {
        const edit = new this.vscode.WorkspaceEdit();

        for (const [uri, edits] of Object.entries(changes)) {
            for (const { range, newText } of edits) { edit.replace(this.vscode.Uri.parse(uri), this.range(range), newText); }
        }

        return edit;
    }

    // Avisos y correcciones ------------------------------------------------------

    diagnostic({ range, message, severity, code, source, tags, relatedInformation }) {
        const { Diagnostic, DiagnosticRelatedInformation } = this.vscode;
        const item = new Diagnostic(this.range(range), message, severity - 1);

        Object.assign(item, { code, source });
        // La única que se usa es la de lo que sobra. En VS Code tiene el mismo número.
        if (tags != null) { item.tags = tags; }
        if (relatedInformation != null) {
            item.relatedInformation = relatedInformation.map(({ location, message: text }) =>
                new DiagnosticRelatedInformation(this.location(location), text));
        }

        return item;
    }

    /** Un aviso de VS Code, como se le pasa al servidor para pedir su corrección. */
    toProtocolDiagnostic({ range, message, severity, code, source }) {
        return { range: toProtocolRange(range), message, severity: severity + 1, code: code?.value ?? code, source };
    }

    /** `diagnostics` son los que tiene VS Code en ese lugar. */
    codeAction({ title, kind, isPreferred, diagnostics: own, edit, command }, diagnostics) {
        const { CodeAction, CodeActionKind } = this.vscode;
        const action = new CodeAction(title, CodeActionKind.Empty.append(kind));
        const codes = new Set(own.map(({ code }) => code));

        action.isPreferred = isPreferred;
        action.diagnostics = diagnostics.filter(({ code }) => codes.has(code?.value ?? code));
        if (edit != null) { action.edit = this.workspaceEdit(edit); }
        if (command != null) { action.command = command; }

        return action;
    }

    // Lo que se sugiere y se explica ---------------------------------------------

    completion({ label, labelDetails, kind, detail, documentation, sortText, insertText, insertTextFormat, textEdit, additionalTextEdits }) {
        const { CompletionItem, MarkdownString, SnippetString } = this.vscode;
        const item = new CompletionItem(labelDetails == null ? label : { label, ...labelDetails }, kind - 1);
        const isSnippet = insertTextFormat === 2;

        if (detail != null) { item.detail = detail; }
        if (documentation != null) { item.documentation = new MarkdownString(documentation.value); }
        if (sortText != null) { item.sortText = sortText; }
        if (textEdit != null) {
            item.range = this.range(textEdit.range);
            item.insertText = textEdit.newText;
        }
        if (isSnippet) { item.insertText = new SnippetString(insertText); }
        if (additionalTextEdits != null) { item.additionalTextEdits = additionalTextEdits.map(edit => this.edit(edit)); }

        const after = isSnippet ? AFTER.FUNCTION : kind === FOLDER_KIND ? AFTER.FOLDER : label === TAGS_LABEL ? AFTER.TAGS : null;

        if (after != null) { item.command = after; }

        return item;
    }

    hover({ contents, range }) {
        return new this.vscode.Hover(new this.vscode.MarkdownString(contents.value), this.range(range));
    }

    signatureHelp({ signatures, activeSignature, activeParameter }) {
        const { MarkdownString, ParameterInformation, SignatureHelp, SignatureInformation } = this.vscode;
        const help = new SignatureHelp();

        Object.assign(help, { activeSignature, activeParameter });
        help.signatures = signatures.map(({ label, documentation, parameters }) => {
            const signature = new SignatureInformation(label, new MarkdownString(documentation.value));

            signature.parameters = parameters.map(parameter =>
                new ParameterInformation(parameter.label, new MarkdownString(parameter.documentation.value)));

            return signature;
        });

        return help;
    }

    inlayHint({ position, label, kind, tooltip, paddingRight }) {
        const { InlayHint, Position } = this.vscode;

        // Esta clase sí tiene el mismo número en los dos sitios.
        return Object.assign(new InlayHint(new Position(position.line, position.character), label, kind), { tooltip, paddingRight });
    }

    // Esquema, enlaces y llamadas ------------------------------------------------

    symbol({ name, detail, kind, range, selectionRange, children }) {
        const symbol = new this.vscode.DocumentSymbol(name, detail, kind - 1, this.range(range), this.range(selectionRange));

        symbol.children = children.map(child => this.symbol(child));

        return symbol;
    }

    link({ range, target, tooltip }) {
        return Object.assign(new this.vscode.DocumentLink(this.range(range), this.vscode.Uri.parse(target)), { tooltip });
    }

    /** Lleva consigo lo que envió el servidor: hace falta para preguntar por sus llamadas. */
    callItem(item) {
        const { CallHierarchyItem, Uri } = this.vscode;

        return Object.assign(
            new CallHierarchyItem(item.kind - 1, item.name, item.detail, Uri.parse(item.uri), this.range(item.range), this.range(item.selectionRange)),
            { sent: item });
    }

    incomingCall({ from, fromRanges }) {
        return new this.vscode.CallHierarchyIncomingCall(this.callItem(from), fromRanges.map(range => this.range(range)));
    }

    outgoingCall({ to, fromRanges }) {
        return new this.vscode.CallHierarchyOutgoingCall(this.callItem(to), fromRanges.map(range => this.range(range)));
    }
}

export function toProtocolPosition({ line, character }) {
    return { line, character };
}

export function toProtocolRange({ start, end }) {
    return { start: toProtocolPosition(start), end: toProtocolPosition(end) };
}
