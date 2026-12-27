import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { SemanticError } from "../errors/SemanticError.js";
import { VALUE_RULES } from "../language/ValueRules.js";
import { ValueType } from "./ValueTypes.js";

const { NUMBER, STRING, BOOLEAN, NULL, ARRAY, FUNCTION, UNKNOWN, POINTER } = ValueType;
const KINDS = [[NUMBER, "number"], [STRING, "string"], [BOOLEAN, "boolean"], [NULL, "null"], [FUNCTION, "function"]];

/**
 * Busca los usos de `nombre[índice]` que fallarían siempre: algo que nunca es un
 * arreglo o un índice que nunca es válido. Lo demás se comprueba al ejecutar.
 *
 * @param {import("./ValueTypes.js").ValueTypes} types
 * @param {(error: SemanticError) => void} report
 */
export function checkIndexing(types, report) {
    for (const { node, parent } of types.accesses) {
        const isWrite = (parent?.type === N.ASSIGNMENT && parent.left === node) || parent?.type === N.READ_STATEMENT;
        const error = types.getSymbol(node.identifier) == null
            ? null
            : checkTarget(node, types, isWrite) ?? checkIndexes(node, types);

        if (error != null) {
            report(error);
        }
    }
}

function checkTarget(node, types, isWrite) {
    const { identifier, indexes } = node;

    for (const [depth, type] of targetTypes(node, types).entries()) {
        const writes = isWrite && depth === indexes.length - 1;

        if (type !== 0 && (type & (ARRAY | UNKNOWN | POINTER | (writes ? 0 : STRING))) === 0) {
            const kinds = KINDS.filter(([bit]) => (type & bit) !== 0).map(([, kind]) => kind);
            const name = depth === 0 ? identifier.name : `${identifier.name}[${describeIndex(indexes[0])}]`;

            return SemanticError.invalidIndexing(node, VALUE_RULES.explainTarget(name, describedKinds(kinds), isWrite), {
                reason: "target", identifier: identifier.name
            });
        }
    }

    return null;
}

/** Las clases de valor sobre las que actúa cada índice: la variable, su fila y lo que haya más adentro. */
function targetTypes({ identifier, indexes }, types) {
    return indexes.map((_, depth) => depth === 0 ? types.typeOf(identifier) : depth === 1 ? types.typeOfItems(identifier) : UNKNOWN);
}

/** Una posición sin valor es NULO: si puede tener otra cosa, es de eso de lo que hay que hablar. */
function describedKinds(kinds) {
    return kinds.length > 1 ? kinds.filter(kind => kind !== "null") : kinds;
}

function checkIndexes(node, types) {
    const { identifier, indexes } = node;
    const targets = targetTypes(node, types);

    for (const [depth, index] of indexes.entries()) {
        const type = types.typeOf(index);
        const value = constantNumber(index);

        // Una cadena puede ser una propiedad de un objeto de JavaScript, como en `process["platform"]`.
        if (type === STRING && (targets[depth] & UNKNOWN) !== 0) {
            continue;
        }

        const sample = type !== 0 && (type & (NUMBER | UNKNOWN)) === 0
            ? (type & ARRAY) !== 0 ? [] : SAMPLES.find(([bit]) => (type & bit) !== 0)[1]
            : value;

        // Un puntero que no está al principio del bloque también retrocede: `p[-1]`.
        if (Number.isInteger(sample) && types.mayBePointer(targets[depth])) {
            continue;
        }

        if (sample !== undefined && !VALUE_RULES.isIndex(sample)) {
            return SemanticError.invalidIndexing(index, VALUE_RULES.explainIndex(identifier.name, literalText(index) ?? sample), {
                reason: "index", identifier: identifier.name
            });
        }
    }

    return null;
}

/** Un valor de cada clase, para explicar un índice que no es un número. */
const SAMPLES = [[STRING, ""], [BOOLEAN, true], [NULL, null], [FUNCTION, () => {}]];

function literalText(node) {
    return node.type === N.STRING_LITERAL ? node.value : undefined;
}

function constantNumber(node) {
    switch (node.type) {
        case N.NUMBER_LITERAL:
        case N.SCIENTIFIC_LITERAL:
            return Number(node.value);
        case N.GROUP_EXPRESSION:
            return constantNumber(node.expression);
        case N.UNARY: {
            const value = constantNumber(node.operand);

            return value === undefined ? undefined : node.operator === "-" ? -value : value;
        }
        default:
            return undefined;
    }
}

function describeIndex(node) {
    return node.type === N.IDENTIFIER ? node.name : constantNumber(node) ?? "…";
}
