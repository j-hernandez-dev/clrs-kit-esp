import {
    tokenLabel
} from "chevrotain";

/**
 * Mensajes de reconocimiento destinados al usuario final.
 *
 * La gramática mira varios símbolos adelante, así que Chevrotain ofrece todas
 * las combinaciones posibles y señala la primera. Aquí se busca el símbolo que
 * realmente falla y se resume lo que cabía en ese lugar.
 *
 * @param {{
 *   getTokens: () => readonly any[],
 *   isSpeculative: () => boolean,
 *   onError: (focus: { token: any, previousToken: any }) => void
 * }} context
 * `isSpeculative` indica que el parser solo está probando una alternativa: ese
 * error se descarta y no vale la pena describirlo. `onError` recibe el símbolo
 * que el mensaje describe, que es donde debe señalarse el error.
 */
export function createSpanishParserErrorMessageProvider({
    getTokens,
    isSpeculative,
    onError
}) {
    const report = failure => {
        if (isSpeculative()) {
            return "";
        }

        const { message, token, previousToken } =
            describeFailure(failure, getTokens());

        onError({ token, previousToken });

        return message;
    };

    return Object.freeze({
        buildMismatchTokenMessage: ({ expected, actual, previous, ruleName }) =>
            report({
                expected: [expected],
                token: actual,
                previousToken: previous,
                ruleName
            }),

        buildNotAllInputParsedMessage: ({ firstRedundant }) =>
            unexpectedContentMessage(firstRedundant),

        buildNoViableAltMessage: ({ expectedPathsPerAlt, actual, previous }) =>
            report(findFailure(expectedPathsPerAlt.flat(), actual, previous)),

        buildEarlyExitMessage: ({ expectedIterationPaths, actual, previous }) =>
            report(findFailure(expectedIterationPaths, actual, previous))
    });
}

/** Un símbolo donde la gramática ya no admite nada más. */
export function unexpectedContentMessage(token) {
    if (isInclude(token)) {
        return misplacedIncludeMessage(token);
    }

    return nameOf(token) === "Indent"
        ? "La línea tiene más sangría de la esperada: la anterior no abre un bloque."
        : `Se encontró contenido adicional no esperado: ${formatActualToken(token)}.`;
}

/**
 * Avanza mientras alguna alternativa coincida: el primer símbolo que ninguna
 * admite es el que falla, y las que llegaron hasta ahí dicen qué se esperaba.
 */
function findFailure(paths, actual, previous) {
    let candidates = paths;
    let index = 0;

    while (index < actual.length - 1) {
        const matching = candidates.filter(path =>
            path.length > index + 1 && path[index] === actual[index].tokenType
        );

        if (matching.length === 0) {
            break;
        }

        candidates = matching;
        index += 1;
    }

    return {
        expected: [...new Set(candidates.map(path => path[index]))],
        token: actual[index],
        previousToken: index === 0 ? previous : actual[index - 1]
    };
}

function describeFailure({ expected, token, previousToken, ruleName = null }, tokens) {
    const describe = message => ({ message, token, previousToken });

    if (isInclude(token)) {
        return describe(misplacedIncludeMessage(token));
    }

    if (ruleName === "includeStatement") {
        return describe(
            "Después de «incluir» se esperaba la ruta del archivo " +
            `entre comillas dobles, pero se encontró ${formatActualToken(token)}.`
        );
    }

    const opening = findUnclosedOpening(expected, token, tokens);

    if (opening) {
        return {
            message: nameOf(opening) === "LParen"
                ? "Falta cerrar el paréntesis «(»."
                : "Falta cerrar el corchete «[».",
            token: opening,
            previousToken
        };
    }

    const names = new Set(expected.map(type => type.name));

    // El bloque o la línea terminaba aquí: sobra lo que sigue.
    if (
        names.has("Dedent") ||
        (names.has("Indent") && isOnSameLine(previousToken, token))
    ) {
        return describe(unexpectedContentMessage(token));
    }

    const summary = summarizeExpected(expected, names, previousToken);
    const after = expected.length > 1 && isWritten(previousToken)
        ? `Después de ${formatActualToken(previousToken)} se esperaba`
        : "Se esperaba";

    return describe(
        `${after} ${summary}, pero se encontró ${formatActualToken(token)}.`
    );
}

const CLOSING_BY_OPENING = Object.freeze({ LParen: "RParen", LBracket: "RBracket" });

/**
 * La apertura que espera su cierre en `token` y no lo tiene en el resto del
 * archivo. Si el símbolo es otro cierre, el problema es que no corresponde.
 */
function findUnclosedOpening(expected, token, tokens) {
    const closings = Object.values(CLOSING_BY_OPENING);

    if (closings.includes(nameOf(token))) {
        return null;
    }

    const position = tokens.indexOf(token);
    const end = position === -1 ? tokens.length : position;
    const open = [];

    for (let index = 0; index < end; index += 1) {
        trackGroup(open, tokens[index]);
    }

    const opening = open.at(-1);

    if (
        !opening ||
        !expected.some(type => type.name === CLOSING_BY_OPENING[nameOf(opening)])
    ) {
        return null;
    }

    for (let index = end; index < tokens.length; index += 1) {
        trackGroup(open, tokens[index]);

        if (!open.includes(opening)) {
            return null;
        }
    }

    return opening;
}

function trackGroup(open, token) {
    const name = nameOf(token);

    if (Object.hasOwn(CLOSING_BY_OPENING, name)) {
        open.push(token);
    } else if (open.length > 0 && CLOSING_BY_OPENING[nameOf(open.at(-1))] === name) {
        open.pop();
    }
}

const EXPRESSION_STARTS = new Set([
    "Not", "Minus", "Plus", "ScientificLiteral", "NumberLiteral", "StringLiteral",
    "TrueLiteral", "FalseLiteral", "NullLiteral", "LBracket", "Identifier", "LParen"
]);
const BINARY_OPERATORS = new Set([
    "Power", "Multiply", "Divide", "Mod", "Plus", "Minus", "Equal", "NotEqual",
    "LessThan", "GreaterThan", "LessOrEqual", "GreaterOrEqual", "And", "Or"
]);

/** Agrupa lo que se esperaba: «una expresión», «un operador o «)»»… */
function summarizeExpected(expected, names, previousToken) {
    const groups = [];
    let grouped = new Set();

    if (names.has("NumberLiteral") && names.has("Identifier")) {
        groups.push("una expresión");
        grouped = EXPRESSION_STARTS;
    } else if (names.has("Multiply") && names.has("Plus")) {
        groups.push("un operador");
        // La gramática solo admite índices después de un identificador.
        grouped = nameOf(previousToken) === "Identifier"
            ? BINARY_OPERATORS
            : new Set([...BINARY_OPERATORS, "LBracket"]);
    }

    return joinAlternatives([
        ...groups,
        ...expected
            .filter(type => !grouped.has(type.name))
            .map(formatExpectedToken)
    ]);
}

function joinAlternatives(items) {
    return items.length === 1
        ? items[0]
        : `${items.slice(0, -1).join(", ")} o ${items.at(-1)}`;
}

function isInclude(token) {
    return token?.tokenType?.name === "Include";
}

/**
 * «incluir» solo inicia reglas en la cabecera. En la columna 1 aparece
 * después del cuerpo; más adentro, dentro de una función, un bloque o una
 * expresión.
 */
function misplacedIncludeMessage(token) {
    return token.startColumn === 1
        ? "«incluir» debe ir en la cabecera del archivo, antes de cualquier otra instrucción."
        : "«incluir» solo puede ir en la cabecera del archivo; no puede usarse dentro de una función, un bloque ni una expresión.";
}

const DESCRIBED_TOKENS = Object.freeze({
    EOF: "el fin del archivo",
    Indent: "un bloque con sangría",
    Identifier: "un identificador",
    StringLiteral: "una cadena"
});

function formatExpectedToken(tokenType) {
    return DESCRIBED_TOKENS[tokenType.name] ?? `«${tokenLabel(tokenType)}»`;
}

const MAX_IMAGE_LENGTH = 40;

function formatActualToken(token) {
    // La sangría solo cambia al empezar otra línea.
    if (["Indent", "Dedent"].includes(nameOf(token))) {
        return "el final de la línea";
    }

    if (!isWritten(token)) {
        return "el final del archivo";
    }

    return token.image.length > MAX_IMAGE_LENGTH
        ? `«${token.image.slice(0, MAX_IMAGE_LENGTH)}…»`
        : `«${token.image}»`;
}

function nameOf(token) {
    return token?.tokenType?.name ?? null;
}

/** Es un símbolo del programa, no uno agregado por el compilador. */
function isWritten(token) {
    return Boolean(token?.image) && !["EOF", "Indent", "Dedent"].includes(nameOf(token));
}

function isOnSameLine(previous, token) {
    return isWritten(previous) && isWritten(token) && previous.endLine === token.startLine;
}
