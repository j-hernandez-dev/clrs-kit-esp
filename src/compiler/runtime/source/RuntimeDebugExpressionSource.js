// Condiciones y mensajes de los puntos de interrupción, dentro del programa.
import { PURE_STANDARD_FUNCTIONS } from "../../../standard-library/StandardLibraryInvocation.js";
import { buildStandardFunctions } from "./StandardFunctionsSource.js";

/** Evalúa lo que compila `BreakpointExpressionCompiler`, con las mismas reglas de los valores que el programa. */
export function buildRuntimeDebugExpressions(programKey) {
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

        case "GroupExpression":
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
                case "-": return left - right;
                case "*": return left * right;
                case "/": return left / right;
                case "%": return left % right;
                case "^": return left ** right;
                // Como en el programa, comparar con NULO incluye lo que no tiene valor.
                case "==": return withNull ? left == right : left === right;
                case "!=": return withNull ? left != right : left !== right;
                case "<": return left < right;
                case "<=": return left <= right;
                case ">": return left > right;
                case ">=": return left >= right;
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

function isRuntimeNullLiteral_${programKey}(expression) {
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
    return { ${PURE_STANDARD_FUNCTIONS.join(", ")} };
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
