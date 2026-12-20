import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { comparisonFor, semanticGuard, unwrapGroup } from "./SemanticExpression.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";

/**
 * Vista de pruebas por función. No es un AST ejecutable: cada hecho conserva
 * su sitio original. No se comparte estado entre análisis ni entre documentos.
 */
export function createFunctionIR(fn) {
    const uses = new Map();
    const blocks = [];
    const guards = new WeakMap();
    const copies = new WeakSet();
    const temporaries = [];
    const loops = [];

    // Se cuentan también parámetros, escrituras, índices y usos en otras ramas.
    walk(fn, node => {
        if (node.type === T.IDENTIFIER) {
            uses.set(node.name, (uses.get(node.name) ?? 0) + 1);
        } else if (node.type === T.BLOCK) {
            blocks.push(node.statements);
        }
    });

    for (const statements of blocks) {
        for (const [index, node] of statements.entries()) {
            if (node.type === T.FOR_STATEMENT || node.type === T.WHILE_STATEMENT) {
                loops.push(loopView(node, statements[index - 1]));
                continue;
            }

            const returning = node.type === T.RETURN_STATEMENT;
            if (!returning && node.type !== T.IF_STATEMENT) {
                continue;
            }

            // Una definición y una lectura contiguas en el mismo bloque.
            // Nunca propagar a mientras: el valor se calculó sólo una vez.
            const source = returning ? node.expression : node.condition;
            let value = returning ? unwrapGroup(source) : semanticGuard(source);
            for (let i = index - 1; i >= 0 && value?.type === T.IDENTIFIER; i--) {
                const definition = statements[i];
                if (
                    uses.get(value.name) !== 2 || definition.type !== T.ASSIGNMENT ||
                    definition.left?.type !== T.IDENTIFIER || definition.left.name !== value.name
                ) {
                    break;
                }
                const right = returning ? unwrapGroup(definition.right) : semanticGuard(definition.right);
                if (returning ? right?.type !== T.IDENTIFIER : !isSimpleValue(right)) {
                    break;
                }
                temporaries.push(Object.freeze({ definition, use: value, consumer: node }));
                if (returning) {
                    copies.add(definition);
                } else {
                    guards.set(source, right);
                }
                value = right;
            }
        }
    }

    return Object.freeze({
        loops: Object.freeze(loops),
        temporaries: Object.freeze(temporaries),
        isReturnCopy: assignment => copies.has(assignment),
        guard: source => guards.get(source) ?? semanticGuard(source)
    });
}

function isSimpleValue(source) {
    const node = unwrapGroup(source);
    switch (node?.type) {
        case T.IDENTIFIER:
        case T.NUMBER_LITERAL:
        case T.BOOLEAN_LITERAL:
            return true;
        case T.FUNCTION_CALL:
            return node.identifier?.name === S.LENGTH && node.arguments?.length === 1 &&
                unwrapGroup(node.arguments[0])?.type === T.IDENTIFIER;
        case T.BINARY_EXPRESSION:
            return isSimpleValue(node.left) && isSimpleValue(node.right);
        default:
            return false;
    }
}

function loopView(source, previous) {
    const guard = semanticGuard(source.condition);
    const explicit = source.type === T.FOR_STATEMENT;
    const initializer = explicit ? source.initializer : previous;
    const increment = explicit ? source.increment : source.body?.statements?.at(-1);
    const variable = initializer?.type === T.ASSIGNMENT &&
        initializer.left?.type === T.IDENTIFIER ? initializer.left.name : null;
    const relation = variable == null ? null : comparisonFor(guard, variable);
    if (!explicit && !matchesCountingLoop(source, initializer, increment, variable, relation)) {
        return Object.freeze({ source, guard, counting: null });
    }
    const counting = variable == null ? null : Object.freeze({
        initializer, increment, variable, operator: relation?.operator, bound: relation?.bound
    });
    return Object.freeze({ source, guard, counting });
}

// Reconocer únicamente la expansión de un para con paso unitario.
// Es evidencia sobre la Entrada, no una prueba de terminación del ciclo.
function matchesCountingLoop(loop, initializer, increment, variable, relation) {
    if (
        !relation || !["<=", ">="].includes(relation.operator) ||
        !isSimpleValue(initializer.right) || !isSimpleValue(relation.bound) ||
        increment?.type !== T.ASSIGNMENT || increment.left?.type !== T.IDENTIFIER ||
        increment.left.name !== variable
    ) {
        return false;
    }
    const update = unwrapGroup(increment.right);
    const target = unwrapGroup(update?.left);
    const step = unwrapGroup(update?.right);
    if (
        update?.type !== T.BINARY_EXPRESSION ||
        update.operator !== (relation.operator === "<=" ? "+" : "-") ||
        target?.type !== T.IDENTIFIER || target.name !== variable ||
        step?.type !== T.NUMBER_LITERAL || step.value !== 1
    ) {
        return false;
    }

    const dependencies = new Set();
    walk(relation.bound, node => {
        if (node.type === T.IDENTIFIER) {
            dependencies.add(node.name);
        }
    });
    if (dependencies.has(variable)) {
        return false;
    }
    dependencies.add(variable);
    let stable = true;
    walk(loop.body, node => {
        if (node.type === T.ASSIGNMENT && node !== increment) {
            const target = node.left;
            if (dependencies.has(target?.name ?? target?.identifier?.name)) {
                stable = false;
            }
        } else if (node.type === T.READ_STATEMENT || node.type === T.FUNCTION_CALL && !isSimpleValue(node)) {
            stable = false;
        }
    });
    return stable;
}

function walk(value, visit) {
    if (value == null || typeof value !== "object") {
        return;
    }
    if (Array.isArray(value)) {
        for (const item of value) {
            walk(item, visit);
        }
        return;
    }
    if (value.type != null) {
        visit(value);
    }
    for (const [key, child] of Object.entries(value)) {
        if (key !== "location" && child != null && typeof child === "object") {
            walk(child, visit);
        }
    }
}
