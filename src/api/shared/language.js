// Entrada común al frontend del lenguaje.
export {
    buildASTFromTokens,
    parseSource,
    tokenizeSource,
    tryParseSource
} from "../../language/LanguageFrontend.js";
export { decodeLanguageStringLiteral } from "../../language/StringLiteralSemantics.js";
