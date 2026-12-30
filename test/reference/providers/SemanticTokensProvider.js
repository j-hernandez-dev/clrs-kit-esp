import { requirePort } from "../../../src/api/shared/application.js";
import { CLRS_SEMANTIC_TOKEN_MODIFIERS, CLRS_SEMANTIC_TOKEN_TYPES } from "../../../src/api/host/language.js";
import { getRequirementTokens, REQUIREMENT_TOKEN_TYPES } from "../../../src/api/host/requirements.js";
import { getTestTagTokens } from "../../../src/api/host/testing.js";
import { DocumentProvider } from "./DocumentProvider.js";

const TOKEN_TYPES = Object.freeze([...new Set([...CLRS_SEMANTIC_TOKEN_TYPES, ...REQUIREMENT_TOKEN_TYPES])]);

/**
 * Convierte los tokens neutrales al formato delta de VS Code. Reúne los del
 * código, los de los comentarios de requisitos y los de las etiquetas de las
 * pruebas, que nunca se solapan y comparten sus tipos.
 */
export class CLRSSemanticTokensProvider extends DocumentProvider {

    constructor(options = {}) {
        super(options);
        this.semanticTokenService = requirePort(
            options.semanticTokenService, "semanticTokenService", ["getDocumentTokens"]);
        this.legend = new this.vscode.SemanticTokensLegend([...TOKEN_TYPES], [...CLRS_SEMANTIC_TOKEN_MODIFIERS]);
    }

    provideDocumentSemanticTokens(document) {
        const builder = new this.vscode.SemanticTokensBuilder(this.legend);

        for (const { type, modifiers, location } of this.respond(document, [], snapshot => {
            const sourceCode = document.getText();

            return [
                ...this.semanticTokenService.getDocumentTokens({ sourceCode, snapshot }),
                ...getRequirementTokens(sourceCode),
                ...getTestTagTokens(sourceCode)
            ];
        })) {
            const index = TOKEN_TYPES.indexOf(type);

            if (index >= 0) {
                builder.push(
                    location.startLine - 1,
                    location.startColumn - 1,
                    location.endColumn - location.startColumn + 1,
                    index,
                    modifierMask(modifiers)
                );
            }
        }

        return builder.build();
    }
}

function modifierMask(modifiers) {
    return modifiers
        .map(modifier => CLRS_SEMANTIC_TOKEN_MODIFIERS.indexOf(modifier))
        .filter(index => index >= 0)
        .reduce((mask, index) => mask | (1 << index), 0);
}
