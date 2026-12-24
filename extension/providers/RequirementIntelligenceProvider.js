import { requireObject, requirePort } from "../../src/api/shared/application.js";
import { formatDeveloperError } from "../../src/api/shared/diagnostics.js";
import { describeRequirementDocument } from "../adapters/RequirementDocuments.js";
import { createVSCodeLocation, createVSCodeOffsetRange, createVSCodeRange } from "./StaticDiagnosticsProvider.js";

/** Los símbolos de las marcas, el espacio que precede a un valor y el guion de `RF-`. */
export const REQUIREMENT_TRIGGER_CHARACTERS = Object.freeze(["@", "#", "&", " ", "-"]);

/** Adapta la ayuda de los comentarios de requisitos a la API de VS Code. */
export class CLRSRequirementIntelligenceProvider {

    constructor({ vscodeApi, intelligenceService, languageId, developerLogger = console }) {
        this.vscode = requireObject(vscodeApi, "vscodeApi");
        this.intelligenceService = requirePort(intelligenceService, "requirementIntelligenceService", [
            "getCompletions", "getHover", "getDefinitions", "getReferences"
        ]);
        this.languageId = languageId;
        this.developerLogger = developerLogger;
    }

    provideCompletionItems(document, position, _token, context) {
        return this.#provide(document, [], async source => {
            const items = await this.intelligenceService.getCompletions(source, document.offsetAt(position), {
                isExplicit: context?.triggerKind !== this.vscode.CompletionTriggerKind.TriggerCharacter
            });

            return items.map((item, index) => this.#createCompletion(document, item, index));
        });
    }

    provideHover(document, position) {
        return this.#provide(document, null, async source => {
            const hover = await this.intelligenceService.getHover(source, toRequirementPosition(position));

            return hover == null ? null : new this.vscode.Hover(
                hover.kind === "label" ? this.#describeLabel(hover) : this.#describeRequirement(hover),
                createVSCodeRange(this.vscode, document, hover.location)
            );
        });
    }

    provideDefinition(document, position) {
        return this.#provide(document, [], async source =>
            this.#toLocations(document, await this.intelligenceService.getDefinitions(source, toRequirementPosition(position))));
    }

    provideReferences(document, position, context) {
        return this.#provide(document, [], async source =>
            this.#toLocations(document, await this.intelligenceService.getReferences(source, toRequirementPosition(position), {
                includeDeclaration: context?.includeDeclaration === true
            })));
    }

    async #provide(document, fallback, provide) {
        if (document?.languageId !== this.languageId) {
            return fallback;
        }

        try {
            return await provide(describeRequirementDocument(document));
        } catch (error) {
            this.developerLogger.error(formatDeveloperError(error));
            return fallback;
        }
    }

    #createCompletion(document, completion, index) {
        const { CompletionItem, CompletionItemKind, MarkdownString, SnippetString, TextEdit } = this.vscode;
        const item = new CompletionItem(completion.label, {
            label: CompletionItemKind.Keyword,
            section: CompletionItemKind.Class,
            value: CompletionItemKind.Value,
            id: CompletionItemKind.Reference
        }[completion.kind]);

        item.detail = completion.detail;
        item.documentation = new MarkdownString(completion.documentation);
        item.insertText = new SnippetString(completion.insertText);
        item.range = createVSCodeOffsetRange(this.vscode, document, completion.startOffset, completion.endOffset);
        // En el orden del catálogo y antes que los fragmentos de código.
        item.sortText = `0-${String(index).padStart(4, "0")}`;

        if (completion.reindent != null) {
            const { startOffset, endOffset, newText } = completion.reindent;
            item.additionalTextEdits = [
                new TextEdit(createVSCodeOffsetRange(this.vscode, document, startOffset, endOffset), newText)
            ];
        }

        if (completion.suggestNext) {
            // Al escribir el espacio sólo responde este proveedor; pedir la
            // lista con un comando mostraría también los fragmentos de código.
            item.command = { command: "type", title: "Continuar", arguments: [{ text: " " }] };
        }

        return item;
    }

    #describeLabel({ name, title, help, values }) {
        const content = new this.vscode.MarkdownString(`**@${name}** — ${title}\n\n${help}`);

        if (values.length > 0) {
            content.appendMarkdown(`\n\nPor ejemplo: ${values.join(", ")}.`);
        }

        return content;
    }

    /** El texto del usuario se agrega con `appendText`, que no lo interpreta como Markdown. */
    #describeRequirement({ requirement, declarations }) {
        const { id, name, description, fileName, location, implementations, verifications } = requirement;
        const content = new this.vscode.MarkdownString(`**${id.text}** · `);

        content.appendText(name ?? "Sin nombre");
        content.appendMarkdown(`\n\n_${id.type}_ · `);
        content.appendText(`${fileName}, línea ${location.startLine}`);

        for (const block of description) {
            for (const text of block.kind === "list" ? block.items : [block.text]) {
                content.appendMarkdown(block.kind === "list" ? "\n- " : "\n\n");
                content.appendText(text);
            }
        }

        content.appendMarkdown(`\n\nImplementaciones: ${implementations.length} · Pruebas: ${verifications.length}`);

        if (declarations > 1) {
            content.appendMarkdown(`\n\n⚠ Está declarado ${declarations} veces.`);
        }

        return content;
    }

    #toLocations(document, locations) {
        return locations.map(location => createVSCodeLocation(this.vscode, document, location));
    }
}

function toRequirementPosition({ line, character }) {
    return { line: line + 1, column: character + 1 };
}
