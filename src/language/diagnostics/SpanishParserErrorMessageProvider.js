import {
    tokenLabel
} from "chevrotain";
import { KEYWORDS, FalseLiteral, NullLiteral, TrueLiteral } from "../../lexer/tokens/Index.js";
import { isLibraryModule, isLibraryType, LibraryModule, MemoryTypeName } from "../../standard-library/LibraryNames.js";

/**
 * Mensajes de reconocimiento destinados al usuario final.
 *
 * La gramática mira varios símbolos adelante, así que Chevrotain ofrece todas
 * las combinaciones posibles y señala la primera. Aquí se busca el símbolo que
 * realmente falla y se resume lo que cabía en ese lugar.
 *
 * @param {{
 *   getTokens: () => readonly any[],
 *   onError: (focus: { token: any, previousToken: any }) => void
 * }} context
 * `onError` recibe el símbolo que el mensaje describe, que es donde debe
 * señalarse el error.
 */
export function createSpanishParserErrorMessageProvider({
    getTokens,
    onError
}) {
    const report = failure => {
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

        buildNotAllInputParsedMessage: ({ firstRedundant, ruleName }) =>
            report({ expected: [], token: firstRedundant, previousToken: null, ruleName }),

        buildNoViableAltMessage: ({ expectedPathsPerAlt, actual, previous, ruleName }) =>
            report({ ...findFailure(expectedPathsPerAlt.flat(), actual, previous), ruleName }),

        buildEarlyExitMessage: ({ expectedIterationPaths, actual, previous, ruleName }) =>
            report({ ...findFailure(expectedIterationPaths, actual, previous), ruleName })
    });
}

const RESERVED_WORDS = new Set([...KEYWORDS, TrueLiteral, FalseLiteral, NullLiteral]);

/** Un símbolo donde la gramática ya no admite nada más; `next` es el que le sigue. */
export function unexpectedContentMessage(token, next = null, previous = null) {
    if (isInclude(token)) {
        return misplacedIncludeMessage(token);
    }

    if (nameOf(token) === "Indent") {
        return "La línea tiene más sangría de la esperada: la anterior no abre un bloque.";
    }

    if (RESERVED_WORDS.has(token.tokenType) && ["Assignment", "LBracket"].includes(nameOf(next))) {
        return reservedWordMessage(token);
    }

    if (!isOnSameLine(previous, token)) {
        return CONTINUES_EXPRESSION.has(nameOf(token))
            ? `Una línea no puede empezar con ${formatActualToken(token)}. ` +
                "Si continúa la expresión anterior, enciérrala toda entre paréntesis."
            : `Se encontró contenido adicional no esperado: ${formatActualToken(token)}.`;
    }

    return startsStatement(token, next)
        ? `Cada instrucción va en su propia línea, y ${formatActualToken(token)} empieza otra.`
        : `Se encontró contenido adicional no esperado: ${formatActualToken(token)}.`;
}

function reservedWordMessage(token) {
    return `${formatActualToken(token)} es una palabra reservada de CLRS y no puede usarse como nombre.`;
}

function startsStatement(token, next) {
    return ["If", "While", "For", "Scan", "Print", "Return"].includes(nameOf(token)) ||
        (nameOf(token) === "Identifier" && ["Assignment", "LParen", "LBracket"].includes(nameOf(next)));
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
    const position = tokens.indexOf(token);
    const next = position === -1 ? null : tokens[position + 1] ?? null;
    // El final de una línea no ocupa lugar en el texto: se señala lo último escrito.
    const describe = (message, target = token) => ({
        message,
        token: isWritten(target) ? target : null,
        previousToken: lastWritten(tokens, position) ?? previousToken
    });

    if (isInclude(token)) {
        return describe(misplacedIncludeMessage(token));
    }

    if (ruleName === "includeStatement" && nameOf(token) !== "Assignment") {
        return describe(
            "Después de «incluir» se esperaba la ruta del archivo " +
            `entre comillas dobles, pero se encontró ${formatActualToken(token)}.`
        );
    }

    const names = new Set(expected.map(type => type.name));
    const first = firstOfLine(tokens, position);

    if (ruleName === "structureDeclaration" || ruleName === "structureField") {
        return describe(...explainStructure(token, names, tokens, position));
    }

    const misread = explainDeclaration(first, tokens);

    if (misread !== null) { return describe(misread, first); }

    const arrow = nameOf(token) === "GreaterThan" ? position - 1 : position;
    const [dash, head, field] = tokens.slice(arrow, arrow + 3);

    // `x->clave`
    if (nameOf(dash) === "Minus" && nameOf(head) === "GreaterThan" && dash.endOffset + 1 === head.startOffset && nameOf(field) === "Identifier") {
        const owner = tokens[arrow - 1];

        return describe(`El campo de una estructura va después de un punto: «${nameOf(owner) === "Identifier" ? owner.image : "x"}.${field.image}».`, dash);
    }

    if (nameOf(first) === "Identifier" && tokens[position - 1] === first) {
        const message = nameOf(token) === "EndOfLine" ? explainLonelyName(first, tokens, position)
            : nameOf(token) === "Colon" ? explainMisplacedField(first, tokens) : null;

        if (message !== null) { return describe(message, first); }
    }

    if (nameOf(token) === "Colon" && names.has("RParen") && nameOf(previousToken) === "Identifier") {
        return describe(`«${previousToken.image}» no lleva tipo: sólo lo llevan los campos de una estructura.`);
    }

    if (names.has("Identifier") && nameOf(previousToken) === "Dot" && !RESERVED_WORDS.has(token.tokenType)) {
        return describe(`Después de «.» va el nombre de un campo o de un método, pero se encontró ${formatActualToken(token)}.`);
    }

    if (names.has("Assignment") && nameOf(token) === "EndOfLine" && nameOf(tokens[position - 2]) === "Dot") {
        const text = tokens.slice(tokens.indexOf(first), position).map(({ image }) => image).join("");

        return describe(nameOf(next) === "Indent"
            ? `Si «${text}» es un método, faltan sus paréntesis: «${text}()».`
            : `«${text}» solo no es una instrucción. Para llamar a un método faltan sus paréntesis: «${text}()».`, first);
    }

    // `(*p).clave = 5` empieza así, pero también una expresión partida en dos líneas.
    if (names.size === 1 && names.has("Dot") && nameOf(first) === "LParen") {
        return describe(
            "Una línea que empieza con «(» no es una instrucción. " +
            "Si continúa la expresión anterior, enciérrala toda entre paréntesis.",
            first
        );
    }

    if (ruleName === "LValue" && names.size === 1 && names.has("Dot")) {
        return describe("Un valor se guarda en una variable, en una posición o en un campo.", previousToken);
    }

    if (COMPARISONS.has(nameOf(token)) && !names.has("NumberLiteral") && followsComparison(tokens, position)) {
        return describe("Las comparaciones no se encadenan. Únelas con «y», por ejemplo: a < b y b < c.");
    }

    // `leer = 1`: el nombre es la palabra anterior.
    if (nameOf(token) === "Assignment" && RESERVED_WORDS.has(previousToken?.tokenType)) {
        return describe(reservedWordMessage(previousToken), previousToken);
    }

    if (nameOf(token) === "Assignment" && USES_VALUE.has(nameOf(first))) {
        return describe("«=» asigna un valor a una variable. Para comparar se usa «==».");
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

    // El programa, el bloque o la línea terminaba aquí: sobra lo que sigue.
    if (names.size === 0 || names.has("Dedent") || names.has("EndOfLine")) {
        return nameOf(token) === "Indent"
            ? { message: unexpectedContentMessage(token), token, previousToken }
            : describe(unexpectedContentMessage(token, next, tokens[position - 1] ?? null));
    }

    if (nameOf(token) === "Not" && names.has("NumberLiteral")) {
        return describe("«no» se aplica a toda la comparación. Para usarlo dentro de otra operación, enciérralo entre paréntesis.");
    }

    if (RESERVED_WORDS.has(token.tokenType) && names.has("Identifier")) {
        return describe(reservedWordMessage(token));
    }

    // `*p = 5` empieza así, pero también una expresión partida en dos líneas.
    if (names.has("Assignment") && nameOf(first) === "Multiply") {
        return describe(
            "Una línea que empieza con «*» guarda un valor donde apunta un puntero, como «*p = 5». " +
            "Si continúa la expresión anterior, enciérrala toda entre paréntesis."
        );
    }

    const summary = summarizeExpected(expected, names, previousToken);
    const after = expected.length > 1 && isWritten(previousToken)
        ? `Después de ${formatActualToken(previousToken)} se esperaba`
        : "Se esperaba";

    return describe(
        `${after} ${summary}, pero se encontró ${formatActualToken(token)}.`
    );
}

/** Una instrucción que empieza con el tipo de una variable, o con una palabra antes del nombre de una estructura; si no, null. */
function explainDeclaration(first, tokens) {
    const start = tokens.indexOf(first);
    const [second, third, fourth, fifth] = tokens.slice(start + 1, start + 5);
    const names = [first, second, third, fourth, fifth].map(nameOf);

    if (names[0] !== "Identifier") { return null; }

    // `Entero32 x = 5` o `Nodo *x = …`. Un producto no recibe un valor.
    const isPointer = names[1] === "Multiply";
    const [variable, after] = isPointer ? [third, names[3]] : [second, names[2]];

    if (nameOf(variable) === "Identifier" && after === "Assignment" && (!isPointer || namesType(first, tokens))) {
        return `Una variable se crea sólo con su nombre, sin nada delante: «${variable.image} = …».`;
    }

    return names[1] === "Identifier" && names[2] === "EndOfLine" && names[3] === "Indent" && nameOf(tokens[start + 5]) === "Colon"
        ? `Una estructura se declara sólo con su nombre: «${second.image}».` : null;
}

/** Un tipo de la memoria, o una estructura de este archivo: su nombre solo en una línea y, debajo, un campo. */
const namesType = ({ image }, tokens) => isLibraryType(image) || tokens.some((token, index) => token.image === image &&
    ["EndOfLine", "Indent", "Identifier", "Colon"].every((name, distance) => nameOf(tokens[index + 1 + distance]) === name));

const FIELD_EXAMPLE = `clave: ${MemoryTypeName.INTEGER_32}`;

/** Qué falla dentro de una estructura, y el símbolo que hay que señalar. */
function explainStructure(token, names, tokens, position) {
    const field = firstOfLine(tokens, position);
    const start = tokens.indexOf(field);
    const isFirst = nameOf(tokens[start - 1]) === "Indent";
    const next = tokens[position + 1];

    if (RESERVED_WORDS.has(token.tokenType) && nameOf(next) === "Colon") {
        return [reservedWordMessage(token)];
    }

    if (names.has("Colon") && nameOf(token) === "EndOfLine") {
        return [`Falta el tipo del campo «${field.image}», por ejemplo «${field.image}: ${MemoryTypeName.INTEGER_32}».`, field];
    }

    if (names.has("Colon") && nameOf(token) === "Identifier") {
        return [isLibraryType(field.image)
            ? `El nombre de un campo va antes de su tipo: «${token.image}: ${field.image}».`
            : "Entre el nombre de un campo y su tipo va «:», como en " +
                `«${field.image}: ${isLibraryType(token.image) ? token.image : MemoryTypeName.INTEGER_32}».`];
    }

    if (names.has("Colon") && nameOf(token) === "Assignment" && nameOf(next) === "Identifier" && isLibraryType(next.image)) {
        return [`Entre el nombre de un campo y su tipo va «:», como en «${field.image}: ${next.image}».`];
    }

    if (names.has("Colon") && nameOf(token) === "Comma") {
        return [`Cada campo va en su propia línea, con su tipo, como «${field.image}: ${MemoryTypeName.INTEGER_32}».`];
    }

    // Una estructura que empieza con otra cosa es una función sin sus paréntesis.
    if (isFirst && !names.has("EndOfLine") && (names.has("Colon") || token === field)) {
        const header = tokens[start - 3];

        return [missingParenthesesMessage(header), header];
    }

    if (names.has("Identifier") && nameOf(tokens[position - 1]) === "Colon") {
        const example = nameOf(token) === "Multiply" ? MemoryTypeName.POINTER : MemoryTypeName.INTEGER_32;

        return [`Después de «:» va el tipo del campo, como en «${field.image}: ${example}», ` +
            `pero se encontró ${formatActualToken(token)}.`];
    }

    if (names.has("EndOfLine")) {
        switch (nameOf(token)) {
            case "LBracket":
                return [`Un campo no puede ser un arreglo. Usa un «${MemoryTypeName.POINTER}» a un bloque, que se reserva aparte.`];
            case "Assignment":
                return ["Un campo no lleva un valor inicial: se le asigna después de reservar la estructura."];
            default:
                return [`Cada campo va en su propia línea, como «${FIELD_EXAMPLE}».`];
        }
    }

    return [nameOf(token) === "Indent"
        ? unexpectedContentMessage(token)
        : `Dentro de una estructura sólo van sus campos, como «${FIELD_EXAMPLE}». Lo demás va fuera, sin esta sangría.`];
}

/** Un nombre solo en su línea. */
function explainLonelyName(name, tokens, position) {
    const isHeader = nameOf(tokens[position + 1]) === "Indent";

    if (isHeader && nameOf(tokens[position + 3]) === "Colon") {
        return `La estructura «${name.image}» debe declararse en el nivel principal del archivo, sin sangría.`;
    }

    return isHeader
        ? missingParenthesesMessage(name)
        : `«${name.image}» solo no es una instrucción. Para llamar a una función faltan sus paréntesis: «${name.image}()».` +
            (name.startColumn === 1 && mayHaveStructures(tokens)
                ? ` Para declarar una estructura faltan debajo sus campos, como «${FIELD_EXAMPLE}».` : "");
}

function missingParenthesesMessage(name) {
    return `Si «${name.image}» es una función, faltan sus paréntesis: «${name.image}()».`;
}

/** `clave: Entero32` donde no hay una estructura. */
function explainMisplacedField(field, tokens) {
    const [name, open, close, , indent] = tokens.slice(tokens.indexOf(field) - 5, tokens.indexOf(field));

    return nameOf(indent) === "Indent" && nameOf(name) === "Identifier" && nameOf(open) === "LParen" && nameOf(close) === "RParen"
        ? `Una estructura se declara sin paréntesis: «${name.image}».`
        : `«${field.image}» parece un campo, y sólo se declara dentro de una estructura: ` +
            "el nombre de ésta solo en su línea y, debajo con sangría, sus campos.";
}

/** Si el archivo incluye la biblioteca de memoria, u otro archivo que puede incluirla. */
function mayHaveStructures(tokens) {
    return tokens.some((token, index) => {
        const path = isInclude(token) ? tokens[index + 1]?.image?.slice(1, -1) : null;

        return path === LibraryModule.MEMORY || (path != null && !isLibraryModule(path));
    });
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
    "TrueLiteral", "FalseLiteral", "NullLiteral", "LBracket", "Identifier", "LParen", "Multiply"
]);
/** Instrucciones que calculan un valor: ahí `=` se escribió por `==`. */
const USES_VALUE = new Set(["If", "Else", "While", "Print", "Return"]);
const COMPARISONS = new Set([
    "Equal", "NotEqual", "LessThan", "GreaterThan", "LessOrEqual", "GreaterOrEqual"
]);
const BINARY_OPERATORS = new Set([
    "Power", "Multiply", "Divide", "Mod", "Plus", "Minus", ...COMPARISONS, "And", "Or"
]);

/** Agrupa lo que se esperaba: «una expresión», «un operador o «)»»… */
function summarizeExpected(expected, names, previousToken) {
    const groups = [];
    let grouped = new Set();

    if (names.has("NumberLiteral") && names.has("Identifier")) {
        groups.push("una expresión");
        grouped = EXPRESSION_STARTS;
    } else if (names.has("Multiply") && names.has("Identifier")) {
        // Dónde se guarda un valor: casi siempre, una variable.
        grouped = new Set(["Multiply", "LParen"]);
    } else if (names.has("Multiply") && names.has("Plus")) {
        groups.push("un operador");
        // La gramática solo admite índices después de un identificador.
        grouped = nameOf(previousToken) === "Identifier"
            ? BINARY_OPERATORS
            : new Set([...BINARY_OPERATORS, "LBracket"]);
    }

    // El punto de un campo sólo sirve con la biblioteca de memoria: no se propone.
    return joinAlternatives([
        ...groups,
        ...expected
            .filter(type => !grouped.has(type.name) && (type.name !== "Dot" || expected.length === 1))
            .map(formatExpectedToken)
    ]);
}

/** ¿Hay ya una comparación en la misma expresión, antes de esta posición? */
function followsComparison(tokens, position) {
    for (let index = position - 1, depth = 0; index >= 0 && depth >= 0; index -= 1) {
        const name = nameOf(tokens[index]);

        if (["RParen", "RBracket"].includes(name)) {
            depth += 1;
        } else if (["LParen", "LBracket"].includes(name)) {
            depth -= 1;
        } else if (depth === 0 && COMPARISONS.has(name)) {
            return true;
        } else if (depth === 0 && (["And", "Or", "Comma", "Assignment", "EndOfLine"].includes(name))) {
            return false;
        }
    }

    return false;
}

/** El símbolo con el que empieza la instrucción de una posición. */
function firstOfLine(tokens, position) {
    let index = position;

    while (index > 0 && !["EndOfLine", "Indent", "Dedent"].includes(nameOf(tokens[index - 1]))) {
        index -= 1;
    }

    return tokens[index] ?? null;
}

/** El último símbolo del texto antes de una posición. */
function lastWritten(tokens, position) {
    return tokens.slice(0, position === -1 ? tokens.length : position).findLast(isWritten) ?? null;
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

/** Operadores y separadores que no pueden empezar una línea. */
const CONTINUES_EXPRESSION = new Set([...BINARY_OPERATORS, "Comma"]);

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
    if (["EndOfLine", "Indent", "Dedent"].includes(nameOf(token))) {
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
    return Boolean(token?.image) && !["EOF", "EndOfLine", "Indent", "Dedent"].includes(nameOf(token));
}

function isOnSameLine(previous, token) {
    return isWritten(previous) && isWritten(token) && previous.endLine === token.startLine;
}
