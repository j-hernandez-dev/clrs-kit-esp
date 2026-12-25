import { readRequirementComments } from "./RequirementCommentReader.js";

// Tipos estándar de VS Code: cualquier tema les da un color, también los que
// no definen tokens semánticos.
const TOKEN_TYPES = Object.freeze({
    label: "keyword",
    section: "class",
    symbol: "operator",
    name: "property",
    id: "enumMember",
    result: "string"
});

export const REQUIREMENT_TOKEN_TYPES = Object.freeze(Object.values(TOKEN_TYPES));

/**
 * Tokens semánticos de los comentarios de requisitos, con la forma de
 * `SemanticTokenService`. El texto libre no tiene token y conserva el color de
 * los comentarios, igual que una etiqueta que no se reconoce.
 *
 * @param {string} sourceCode
 */
export function getRequirementTokens(sourceCode) {
    return readRequirementComments(sourceCode).marks.map(({ kind, location }) => Object.freeze({
        type: TOKEN_TYPES[kind],
        modifiers: Object.freeze([]),
        location
    }));
}
