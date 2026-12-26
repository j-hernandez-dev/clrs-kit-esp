import { tokenizeWithComments } from "../lexer/Lexer.js";
import { addIndentationTokens } from "../lexer/Indentation.js";
import { parser } from "../parser/Parser.js";
import { ASTBuilder } from "../ast/builders/ASTBuilder.js";
import { validateAST } from "../ast/validation/ASTValidator.js";
import {
    ASTBuildError,
    FrontendError,
    FrontendInputError,
    ParserError
} from "../errors/FrontendErrors.js";
import {
    assignASTSource,
    assignErrorSource,
    readSourceId
} from "./SourceIdentity.js";

/**
 * @typedef {{ sourceId?: string|null, isFragment?: boolean }} FrontendOptions
 * `sourceId` identifica el archivo de origen; sus ubicaciones y errores lo
 * conservan. Sin él, el resultado es el de un programa de un solo archivo.
 * `isFragment`: unas líneas de un programa, con la sangría que tenían en él.
 */

/**
 * Ejecuta exclusivamente las fases léxicas del frontend.
 *
 * @param {string} sourceCode
 * @param {FrontendOptions} [options]
 * @returns {import("chevrotain").IToken[]}
 */
export function tokenizeSource(sourceCode, options = {}) {
    const sourceId = readSourceId(options);

    try {
        return tokenizeLexicalPhases(sourceCode, options.isFragment === true);
    } catch (error) {
        throw assignErrorSource(error, sourceId);
    }
}

function tokenizeLexicalPhases(sourceCode, isFragment) {
    if (typeof sourceCode !== "string") {
        throw new FrontendInputError(
            "El código fuente debe ser una cadena."
        );
    }

    const {
        tokens,
        blockComments
    } = tokenizeWithComments(sourceCode);

    return addIndentationTokens(
        tokens,
        sourceCode,
        { blockComments, isFragment }
    );
}

/**
 * Convierte tokens normalizados en CST y AST.
 *
 * @param {import("chevrotain").IToken[]} tokens
 * @param {FrontendOptions} [options]
 * @returns {{
 *   cst: any,
 *   ast: import("../ast/core/ASTTypes.js").ProgramNode
 * }}
 */
export function buildASTFromTokens(tokens, options = {}) {
    const sourceId = readSourceId(options);

    try {
        return buildSyntaxPhases(tokens, sourceId);
    } catch (error) {
        throw assignErrorSource(error, sourceId);
    }
}

function buildSyntaxPhases(tokens, sourceId) {
    if (!Array.isArray(tokens)) {
        throw new FrontendInputError(
            "Los tokens deben proporcionarse como un arreglo."
        );
    }

    try {
        const { cst, errors } = parseTokens(tokens);

        if (errors.length > 0) {
            throw createParserError(errors);
        }

        const builder = new ASTBuilder();
        const ast = assignASTSource(
            builder.build(cst),
            sourceId
        );

        validateAST(ast);

        return {
            cst,
            ast
        };
    } catch (error) {
        if (error instanceof FrontendError) {
            throw error;
        }

        if (isStackOverflow(error)) {
            throw tooManyLevels(error);
        }

        throw new ASTBuildError(
            error instanceof Error
                ? error.message
                : "The AST could not be built.",
            null,
            { cause: error }
        );
    }
}

/**
 * Frontend compartido por Node.js y el navegador.
 *
 * @param {string} sourceCode
 * @param {FrontendOptions} [options]
 * @returns {{
 *   sourceCode: string,
 *   tokens: import("chevrotain").IToken[],
 *   cst: any,
 *   ast: import("../ast/core/ASTTypes.js").ProgramNode
 * }}
 */
export function parseSource(sourceCode, options = {}) {
    const tokens = tokenizeSource(sourceCode, options);
    const { cst, ast } = buildASTFromTokens(tokens, options);

    return {
        sourceCode,
        tokens,
        cst,
        ast
    };
}

/**
 * Variante sin excepciones para consumidores interactivos.
 *
 * @param {string} sourceCode
 * @param {FrontendOptions} [options]
 * @returns {{
 *   ok: true,
 *   value: ReturnType<typeof parseSource>,
 *   errors: []
 * } | {
 *   ok: false,
 *   value: null,
 *   errors: any[]
 * }}
 */
export function tryParseSource(sourceCode, options = {}) {
    try {
        return {
            ok: true,
            value: parseSource(sourceCode, options),
            errors: []
        };
    } catch (error) {
        return {
            ok: false,
            value: null,
            errors: [
                assignErrorSource(
                    normalizeFrontendError(error),
                    validSourceIdOrNull(options)
                )
            ]
        };
    }
}

/** Un identificador inválido ya se informó como error de entrada. */
function validSourceIdOrNull(options) {
    try {
        return readSourceId(options);
    } catch {
        return null;
    }
}

/**
 * Garantiza que los consumidores reciban un error serializable y con fase.
 *
 * @param {any} error
 * @returns {any}
 */
export function normalizeFrontendError(error) {
    if (error instanceof FrontendError) {
        return error;
    }

    return new ASTBuildError(
        error instanceof Error
            ? error.message
            : "Unknown language frontend error.",
        null,
        { cause: error }
    );
}

/**
 * El parser reúne los errores del programa: sólo lanza uno si se agota la pila,
 * y puede ser cualquier `RangeError`, porque su propio estado queda a medias.
 */
function parseTokens(tokens) {
    try {
        return parser.parse(tokens);
    } catch (error) {
        throw error instanceof RangeError ? tooManyLevels(error) : error;
    }
}

/** Cientos de paréntesis o bloques anidados agotan la pila del análisis. */
function isStackOverflow(error) {
    return error instanceof RangeError && /call stack/iu.test(error.message);
}

function tooManyLevels(cause) {
    return new ParserError(
        "El programa tiene demasiados niveles, uno dentro de otro, para poder analizarlo. Divídelo en variables o funciones.",
        null,
        { cause }
    );
}

function createParserError(errors) {
    const diagnostics = errors.map(error => {
        const token = getRelevantToken(error);

        return {
            message: error.message,
            location: locationFromToken(token),
            ruleStack: error.context?.ruleStack ?? []
        };
    });

    const firstDiagnostic = diagnostics[0];
    const count = diagnostics.length;

    return new ParserError(
        count === 1
            ? firstDiagnostic.message
            : `Se encontraron ${count} errores sintácticos.`,
        firstDiagnostic?.location ?? null,
        {
            diagnostics,
            cause: errors[0]
        }
    );
}

function getRelevantToken(error) {
    const token = error.token;

    if (
        token &&
        Number.isFinite(token.startLine) &&
        Number.isFinite(token.startColumn)
    ) {
        return token;
    }

    return error.previousToken ?? token ?? null;
}

function locationFromToken(token) {
    if (!token) {
        return null;
    }

    return {
        startLine: finiteOrNull(token.startLine),
        startColumn: finiteOrNull(token.startColumn),
        endLine: finiteOrNull(token.endLine ?? token.startLine),
        endColumn: finiteOrNull(token.endColumn ?? token.startColumn)
    };
}

function finiteOrNull(value) {
    return Number.isFinite(value)
        ? value
        : null;
}
