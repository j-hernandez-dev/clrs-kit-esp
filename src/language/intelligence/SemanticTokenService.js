import { Identifier } from "../../lexer/tokens/Index.js";
import { JAVASCRIPT_GLOBAL_SYMBOLS } from "../../semantic/StandardSymbols.js";
import { isLibraryType } from "../../standard-library/LibraryNames.js";
import { getStandardLibraryHelp } from "../../standard-library/StandardLibraryHelpCatalog.js";
import { DocumentReader } from "./DocumentReader.js";
import { NameKind } from "./SourceReading.js";

/** Los de VS Code, para que cada tema tenga su color. */
export const SemanticTokenType = Object.freeze({
    FUNCTION: "function",
    VARIABLE: "variable",
    PARAMETER: "parameter",
    TYPE: "type",
    STRUCTURE: "struct",
    FIELD: "property",
    METHOD: "method"
});
export const SemanticTokenModifier = Object.freeze({
    DECLARATION: "declaration",
    MODIFICATION: "modification",
    DEFAULT_LIBRARY: "defaultLibrary"
});
export const CLRS_SEMANTIC_TOKEN_TYPES = Object.freeze(Object.values(SemanticTokenType));
export const CLRS_SEMANTIC_TOKEN_MODIFIERS = Object.freeze(Object.values(SemanticTokenModifier));

const TYPES_BY_KIND = Object.freeze({
    [NameKind.FUNCTION]: SemanticTokenType.FUNCTION,
    [NameKind.VARIABLE]: SemanticTokenType.VARIABLE,
    [NameKind.PARAMETER]: SemanticTokenType.PARAMETER,
    [NameKind.STRUCTURE]: SemanticTokenType.STRUCTURE,
    [NameKind.FIELD]: SemanticTokenType.FIELD,
    [NameKind.METHOD]: SemanticTokenType.METHOD
});
const TOKENS_BY_SNAPSHOT = new WeakMap();
const JAVASCRIPT_GLOBALS = new Set(JAVASCRIPT_GLOBAL_SYMBOLS);

/** Qué es cada nombre del documento, para colorearlo. Las ubicaciones empiezan en 1. */
export class SemanticTokenService {

    constructor({ sourceResolver = null, reader = new DocumentReader(sourceResolver) } = {}) {
        this.reader = reader;
    }

    getDocumentTokens({ sourceCode, snapshot = null }) {
        const known = TOKENS_BY_SNAPSHOT.get(snapshot);

        if (known != null) {
            return known;
        }

        const { reading } = this.reader.read({ sourceCode, snapshot });
        const tokens = Object.freeze(reading.tokens
            .filter(({ tokenType }) => tokenType === Identifier)
            .map(token => describeToken(reading, token))
            .filter(token => token != null));

        if (snapshot != null) {
            TOKENS_BY_SNAPSHOT.set(snapshot, tokens);
        }

        return tokens;
    }
}

function describeToken(reading, token) {
    const name = reading.find(token);

    // Un campo o un método lo es aunque ninguna estructura lo tenga todavía.
    if (name == null && reading.isMemberName(token)) {
        return createToken(token, reading.hasArguments(token) ? SemanticTokenType.METHOD : SemanticTokenType.FIELD, []);
    }

    if (name != null) {
        return createToken(token, TYPES_BY_KIND[name.kind],
            name.token === token ? [SemanticTokenModifier.DECLARATION]
                : reading.isAssigned(token) ? [SemanticTokenModifier.MODIFICATION] : []);
    }

    const type = getStandardLibraryHelp(token.image) != null ? SemanticTokenType.FUNCTION
        : isLibraryType(token.image) ? SemanticTokenType.TYPE
        : JAVASCRIPT_GLOBALS.has(token.image) ? SemanticTokenType.VARIABLE : null;

    return type == null ? null : createToken(token, type, [SemanticTokenModifier.DEFAULT_LIBRARY]);
}

function createToken({ image, startLine, startColumn, endLine, endColumn }, type, modifiers) {
    return Object.freeze({
        name: image,
        type,
        modifiers: Object.freeze(modifiers),
        location: Object.freeze({ startLine, startColumn, endLine, endColumn })
    });
}
