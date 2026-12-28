// Condiciones y mensajes de los puntos de interrupción, dentro del programa.
import { PURE_MEMORY_FUNCTIONS, PURE_STANDARD_FUNCTIONS } from "../../../standard-library/StandardLibraryInvocation.js";
import { buildStandardFunctions } from "./StandardFunctionsSource.js";

/**
 * Evalúa lo que compila `BreakpointExpressionCompiler`, con las mismas reglas de los valores que el programa.
 *
 * @param {string} programKey
 * @param {{ memory?: boolean }} [options] `memory`: el programa puede tener punteros.
 */
export function buildRuntimeDebugExpressions(programKey, { memory = false } = {}) {
    const operators = memory
        ? { subtract: `subtract_${programKey}(left, right)`, equal: `isEqual_${programKey}(left, right)`,
            compare: operator => `compare_${programKey}(left, "${operator}", right)` }
        : { subtract: "left - right", equal: "left === right", compare: operator => `left ${operator} right` };

    return `function currentRuntimeDebugBindings_${programKey}() {
    const bindings = {
        ...readRuntimeGlobalBindings_${programKey}()
    };

    const frame = getRuntimeFrames_${programKey}().at(-1);

    if (frame) {
        Object.assign(
            bindings,
            readRuntimeBindings_${programKey}(
                frame.provider
            ),
            readRuntimeBlockBindings_${programKey}(
                frame.blocks
            ).bindings
        );
    }

    return bindings;
}

function evaluateRuntimeDebugExpression_${programKey}(
    expression,
    bindings
) {
    switch (expression?.type) {
        case "NumberLiteral":
        case "ScientificLiteral":
            return Number(expression.value);

        case "StringLiteral":
            return String(expression.value);

        case "ArrayExpression":
            return (expression.elements ?? [])
                .map(element =>
                    evaluateRuntimeDebugExpression_${programKey}(
                        element,
                        bindings
                    )
                );

        case "BooleanLiteral":
            return expression.value === true ||
                expression.value === "TRUE";

        case "NullLiteral":
            return null;

        case "Identifier":
            if (
                Object.prototype.hasOwnProperty.call(
                    bindings,
                    expression.name
                )
            ) {
                return bindings[expression.name];
            }

            throw new Error(
                "El identificador «" + expression.name +
                "» no está disponible en este ámbito."
            );

        case "Access":
            return readCell_${programKey}(
                evaluateRuntimeDebugExpression_${programKey}(
                    {
                        type: "Identifier",
                        name: expression.name
                    },
                    bindings
                ),
                (expression.indexes ?? []).map(index =>
                    evaluateRuntimeDebugExpression_${programKey}(
                        index,
                        bindings
                    )
                ),
                expression.name
            );

${memory ? `        case "Dereference":
            return readPointer_${programKey}(
                evaluateRuntimeDebugExpression_${programKey}(expression.pointer, bindings),
                expression.name,
                expression.label
            );

        case "FieldAccess": {
            const field = readField_${programKey}(
                evaluateRuntimeFieldOwner_${programKey}(expression.object, bindings),
                expression.field,
                expression.name
            );

            return expression.indexes.length === 0
                ? field
                : readCell_${programKey}(field, evaluateRuntimeIndexes_${programKey}(expression, bindings), expression.name + "." + expression.field);
        }

` : ""}        case "GroupExpression":
            return evaluateRuntimeDebugExpression_${programKey}(
                expression.expression,
                bindings
            );

        case "LogicalNot":
        case "UnaryExpression": {
            const operand =
                evaluateRuntimeDebugExpression_${programKey}(
                    expression.operand,
                    bindings
                );

            switch (expression.operator) {
                case "!":
                case "Not":
                    return !operand;
                case "+":
                    return +operand;
                case "-":
                    return -operand;
                default:
                    throw new Error(
                        "El operador unario «" + expression.operator +
                        "» no está disponible en el depurador."
                    );
            }
        }

        case "LogicalExpression": {
            const left =
                evaluateRuntimeDebugExpression_${programKey}(
                    expression.left,
                    bindings
                );

            if (expression.operator === "&&") {
                return left &&
                    evaluateRuntimeDebugExpression_${programKey}(
                        expression.right,
                        bindings
                    );
            }

            if (expression.operator === "||") {
                return left ||
                    evaluateRuntimeDebugExpression_${programKey}(
                        expression.right,
                        bindings
                    );
            }

            throw new Error(
                "El operador lógico «" + expression.operator +
                "» no está disponible en el depurador."
            );
        }

        case "BinaryExpression": {
            const left =
                evaluateRuntimeDebugExpression_${programKey}(
                    expression.left,
                    bindings
                );
            const right =
                evaluateRuntimeDebugExpression_${programKey}(
                    expression.right,
                    bindings
                );
            const withNull =
                isRuntimeNullLiteral_${programKey}(expression.left) ||
                isRuntimeNullLiteral_${programKey}(expression.right);

            switch (expression.operator) {
                case "+": return add_${programKey}(left, right);
                case "-": return ${operators.subtract};
                case "*": return left * right;
                case "/": return left / right;
                case "%": return left % right;
                case "^": return left ** right;
                // Como en el programa, comparar con NULO incluye lo que no tiene valor.
                case "==": return withNull ? left == right : ${operators.equal};
                case "!=": return withNull ? left != right : ${memory ? `!${operators.equal}` : "left !== right"};
                case "<": return ${operators.compare("<")};
                case "<=": return ${operators.compare("<=")};
                case ">": return ${operators.compare(">")};
                case ">=": return ${operators.compare(">=")};
                default:
                    throw new Error(
                        "El operador «" + expression.operator +
                        "» no está disponible en el depurador."
                    );
            }
        }

        case "FunctionCall":
            return callRuntimeDebugFunction_${programKey}(
                expression.name,
                (expression.arguments ?? []).map(argument =>
                    evaluateRuntimeDebugExpression_${programKey}(
                        argument,
                        bindings
                    )
                )
            );

        default:
            throw new Error(
                "La expresión contiene una construcción no admitida."
            );
    }
}

${memory ? `function evaluateRuntimeIndexes_${programKey}(expression, bindings) {
    return expression.indexes.map(index => evaluateRuntimeDebugExpression_${programKey}(index, bindings));
}

/** Lo que va antes del punto, como en \`emitFieldOwner\`: un elemento de un bloque no es un valor. */
function evaluateRuntimeFieldOwner_${programKey}(expression, bindings) {
    const evaluate = item => evaluateRuntimeDebugExpression_${programKey}(item, bindings);

    if (expression.type === "Dereference") {
        return elementBehind_${programKey}(evaluate(expression.pointer), expression.name, expression.label);
    }

    const { type, name, field, indexes = [] } = expression;

    if (indexes.length === 0) { return evaluate(expression); }

    return elementAt_${programKey}(
        evaluate(type === "Access" ? { type: "Identifier", name } : { ...expression, indexes: [] }),
        evaluateRuntimeIndexes_${programKey}(expression, bindings),
        type === "Access" ? name : name + "." + field
    );
}

` : ""}function isRuntimeNullLiteral_${programKey}(expression) {
    return expression.type === "GroupExpression"
        ? isRuntimeNullLiteral_${programKey}(expression.expression)
        : expression.type === "NullLiteral";
}

function callRuntimeDebugFunction_${programKey}(name, args) {
    const library = runtimeDebugLibrary_${programKey}();

    if (!Object.hasOwn(library, name)) {
        throw new Error(
            "La función «" + name +
            "» no está disponible en expresiones de depuración."
        );
    }

    return library[name](...args);
}

// Las del programa son sólo las que usa; aquí están todas las que no cambian nada.
function runtimeDebugLibrary_${programKey}() {
${indent(buildStandardFunctions(PURE_STANDARD_FUNCTIONS, `values_${programKey}`).source)}
    return { ${PURE_STANDARD_FUNCTIONS.join(", ")}${memory ? `,
        ${PURE_MEMORY_FUNCTIONS.map(name => `${name}: (...args) => memory_${programKey}.functions.${name}(null, args)`).join(`,
        `)}` : ""} };
}

function renderRuntimeLogpoint_${programKey}(
    segments,
    bindings
) {
    return segments.map(segment => {
        if (segment?.type === "text") {
            return String(segment.value ?? "");
        }

        if (segment?.type !== "expression") {
            return "";
        }

        try {
            return toText_${programKey}(
                evaluateRuntimeDebugExpression_${programKey}(
                    segment.expression,
                    bindings
                )
            );
        } catch (error) {
            return "<error: " + String(error?.message ?? error) + ">";
        }
    }).join("");
}

`;
}

function indent(source) {
    return source.replace(/^(?=.)/gmu, "    ");
}
