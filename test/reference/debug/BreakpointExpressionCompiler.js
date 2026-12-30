import { describeExpression, NodeTypes, unwrapGroup } from "../../../src/api/shared/syntax.js";
import { decodeLanguageStringLiteral, parseSource } from "../../../src/api/shared/language.js";
import { explainArguments, getStandardLibraryHelp, PURE_MEMORY_FUNCTIONS, PURE_STANDARD_FUNCTIONS } from "../../../src/api/shared/standard-library.js";

const DEBUG_BINDING = "__CLRS_DEBUG_EXPRESSION__";
const SAFE_FUNCTIONS = new Set([...PURE_STANDARD_FUNCTIONS, ...PURE_MEMORY_FUNCTIONS]);
const HIT_CONDITION = /^(?:(>=|<=|>|<|===|==|=|%)\s*)?(\d+)$/u;

/**
 * Convierte la condición, el conteo y el mensaje de un punto de interrupción en
 * los datos que evalúa el programa: ver `buildRuntimeDebugExpressions`.
 */
export class BreakpointExpressionCompiler {

    /**
     * @param {{ condition?: string, hitCondition?: string, logMessage?: string }} breakpoint
     * @param {{ ownFunctions?: ReadonlySet<string>|null }} [options]
     * `ownFunctions`: las que declara el programa. No se pueden llamar, tampoco si
     * se llaman igual que una de la biblioteca: serían la función equivocada.
     * @returns {{ ok: true, value: any }|{ ok: false, error: string }}
     */
    compileBreakpoint({ condition, hitCondition, logMessage } = {}, { ownFunctions = null } = {}) {
        const compile = (source, label) => compileExpression(source, { label, ownFunctions });

        try {
            return {
                ok: true,
                value: {
                    condition: isBlank(condition) ? null : compile(condition, "La condición"),
                    hitCondition: isBlank(hitCondition) ? null : compileHitCondition(hitCondition),
                    logSegments: logMessage ? compileLogMessage(logMessage, compile) : null
                }
            };
        } catch (error) {
            return { ok: false, error: describe(error) };
        }
    }
}

function compileExpression(source, context) {
    let statements;

    try {
        ({ statements } = parseSource(`${DEBUG_BINDING} = ${source}`).ast);
    } catch (error) {
        throw new Error(`${context.label} no es una expresión CLRS válida: ${describe(error)}`);
    }

    if (statements.length !== 1) { throw new Error(`${context.label} debe ser una sola expresión.`); }

    return normalizeExpression(statements[0].right, context);
}

/** El texto y las expresiones entre llaves. Dos llaves seguidas son una llave literal. */
function compileLogMessage(message, compile) {
    const segments = [];
    let text = "";
    const flushText = () => {
        if (text !== "") { segments.push({ type: "text", value: text }); }
        text = "";
    };

    for (let index = 0; index < message.length; index += 1) {
        const character = message[index];

        if (character !== "{" && character !== "}") {
            text += character;
        } else if (message[index + 1] === character) {
            text += character;
            index += 1;
        } else if (character === "}") {
            throw new Error("El logpoint contiene una llave de cierre sin apertura. Usa «}}» para escribir una llave literal.");
        } else {
            const closing = findClosingBrace(message, index + 1);

            if (closing < 0) {
                throw new Error("El logpoint contiene una expresión sin llave de cierre. Usa «{{» para escribir una llave literal.");
            }

            const source = message.slice(index + 1, closing).trim();

            if (source === "") { throw new Error("El logpoint contiene una expresión vacía."); }

            flushText();
            segments.push({ type: "expression", expression: compile(source, "La expresión del logpoint") });
            index = closing;
        }
    }

    flushText();

    return segments;
}

function normalizeExpression(node, context) {
    const normalize = child => normalizeExpression(child, context);
    const { type } = node ?? {};

    switch (type) {
        case NodeTypes.NUMBER_LITERAL:
        case NodeTypes.SCIENTIFIC_LITERAL:
        case NodeTypes.BOOLEAN_LITERAL:
        case NodeTypes.NULL_LITERAL:
            return { type, value: node.value };
        case NodeTypes.STRING_LITERAL:
            return { type, value: decodeLanguageStringLiteral(node.value) };
        case NodeTypes.ARRAY_EXPRESSION:
            return { type, elements: (node.elements ?? []).map(normalize) };
        case NodeTypes.IDENTIFIER:
            return { type, name: node.name };
        case NodeTypes.ACCESS:
            return { type, name: node.identifier?.name, indexes: (node.indexes ?? []).map(normalize) };
        // `name`, `label` y `field`: cómo se escribió cada cosa, para los mensajes del programa.
        case NodeTypes.DEREFERENCE:
            return { type, pointer: normalize(node.pointer), name: describeExpression(unwrapGroup(node.pointer)), label: describeExpression(node) };
        case NodeTypes.FIELD_ACCESS:
            return {
                type, object: normalize(unwrapGroup(node.object)), name: describeExpression(node.object), field: node.field.name,
                indexes: node.indexes.map(normalize)
            };
        case NodeTypes.METHOD_CALL:
            throw new Error(`${context.label} no puede llamar a «${node.method.name}», porque es un método de tu programa: ejecutarlo podría cambiarlo.`);
        case NodeTypes.GROUP_EXPRESSION:
            return { type, expression: normalize(node.expression) };
        case NodeTypes.LOGICAL_NOT:
        case NodeTypes.UNARY:
            return { type, operator: node.operator, operand: normalize(node.operand) };
        case NodeTypes.BINARY_EXPRESSION:
        case NodeTypes.LOGICAL_EXPRESSION:
            return { type, operator: node.operator, left: normalize(node.left), right: normalize(node.right) };
        case NodeTypes.FUNCTION_CALL: {
            const name = node.identifier?.name ?? "desconocida";

            if (context.ownFunctions?.has(name)) {
                throw new Error(`${context.label} no puede llamar a «${name}», porque es una función de tu programa: ejecutarla podría cambiarlo.`);
            }
            if (!SAFE_FUNCTIONS.has(name)) {
                throw new Error(`${context.label} sólo puede llamar funciones estándar sin efectos secundarios; «${name}» no está permitida.`);
            }

            const values = node.arguments ?? [];
            const problem = explainArguments(getStandardLibraryHelp(name), values.length);

            if (problem !== null) { throw new Error(`${context.label} no se puede evaluar. ${problem}`); }

            return { type, name, arguments: values.map(normalize) };
        }
        default:
            throw new Error(`${context.label} contiene una construcción que el depurador no puede evaluar.`);
    }
}

function compileHitCondition(source) {
    const [, operator = "=", digits] = HIT_CONDITION.exec(String(source).trim()) ?? [];

    if (digits == null) {
        throw new Error("El conteo de impactos debe usar N, = N, > N, >= N, < N, <= N o % N.");
    }

    const value = Number(digits);

    if (!Number.isSafeInteger(value)) { throw new Error("El conteo de impactos está fuera del rango admitido."); }
    if (operator === "%" && value === 0) { throw new Error("El divisor del conteo de impactos debe ser mayor que cero."); }

    return { operator, value };
}

/** La llave que cierra una expresión, sin contar las de sus cadenas. */
function findClosingBrace(source, start) {
    const string = /"(?:[^"\\]|\\.)*"/uy;

    for (let index = start; index < source.length; index += 1) {
        string.lastIndex = index;

        const length = string.exec(source)?.[0].length;

        if (length != null) {
            index += length - 1;
        } else if (source[index] === "}") {
            return index;
        }
    }

    return -1;
}

function isBlank(value) {
    return value == null || String(value).trim() === "";
}

function describe(error) {
    return String(error?.publicMessage ?? error?.message ?? error).replace(/\s+/gu, " ").trim();
}
