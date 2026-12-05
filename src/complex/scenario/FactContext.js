import { NodeTypes } from "../../ast/core/NodeTypes.js";

/**
 * Hechos afines válidos en un punto del programa.
 *
 * Un contexto conserva dos clases de hechos sobre variables escalares y
 * longitudes de arreglos (`LONG(A)`):
 *
 * - definiciones `x = e`, con `e` afín y expresada en símbolos que no tienen
 *   definición (por ejemplo `n = LONG(A)` o, al entrar a un `para`, `i = 0`);
 * - desigualdades `e >= 0` o `e > 0`, que provienen de guardas de ciclos y
 *   condiciones de `si` (en la rama verdadera) y del sentido de avance de un
 *   `para`.
 *
 * El visitante recorre las instrucciones en orden de ejecución: cada
 * asignación o lectura elimina los hechos que mencionan la variable que
 * cambia, y al entrar a un ciclo se eliminan los de toda variable que el
 * ciclo asigna. Los contextos son inmutables.
 *
 * Las decisiones combinan los hechos con el razonamiento «a escala» de las
 * medidas de entrada: una expresión afín sólo en medidas, con coeficientes de
 * un mismo signo, tiende a ±∞ para entradas grandes.
 */
export class FactContext {
    static empty() {
        return EMPTY;
    }

    constructor(definitions = new Map(), inequalities = []) {
        this.definitions = definitions;
        this.inequalities = inequalities;
        Object.freeze(this);
    }

    /**
     * Forma afín de una expresión del AST, con las definiciones sustituidas,
     * o `null` si no es afín.
     */
    affineOf(node) {
        const affine = toAffine(node);

        return affine == null ? null : this.substitute(affine);
    }

    substitute(affine) {
        let result = {
            coefficients: {},
            constant: affine.constant
        };

        for (const [name, coefficient] of Object.entries(affine.coefficients)) {
            const definition = this.definitions.get(name);

            result = addAffine(
                result,
                scaleAffine(
                    definition ?? symbolAffine(name),
                    coefficient
                )
            );
        }

        return normalize(result);
    }

    /**
     * Contexto después de ejecutar `target = expression`.
     */
    assign(target, expression) {
        if (target?.type !== NodeTypes.IDENTIFIER) {
            return this;
        }

        const name = target.name;
        const value = this.affineOf(expression);
        const killed = this.kill([name]);

        if (value == null || name in value.coefficients) {
            return killed;
        }

        const definitions = new Map(killed.definitions);

        definitions.set(name, value);

        return new FactContext(definitions, killed.inequalities);
    }

    /**
     * Elimina los hechos que mencionan alguna de las variables (o la longitud
     * de un arreglo con ese nombre).
     */
    kill(names) {
        const symbols = new Set();

        for (const name of names) {
            symbols.add(name);
            symbols.add(lengthSymbol(name));
        }

        if (symbols.size === 0) {
            return this;
        }

        const mentions = affine =>
            Object.keys(affine.coefficients).some(name => symbols.has(name));
        const definitions = new Map(
            [...this.definitions].filter(([name, value]) =>
                !symbols.has(name) && !mentions(value)
            )
        );
        const inequalities = this.inequalities.filter(
            fact => !mentions(fact.affine)
        );

        return definitions.size === this.definitions.size &&
            inequalities.length === this.inequalities.length
            ? this
            : new FactContext(definitions, inequalities);
    }

    /**
     * Contexto en el que además vale la condición. Sólo se aprovechan las
     * comparaciones afines de una conjunción (y sus negaciones).
     */
    assume(condition) {
        const facts = [];

        collectFacts(condition, false, facts);

        return this.withInequalities(facts);
    }

    /**
     * Agrega `affine >= 0` (o `> 0` si `strict`).
     */
    withInequalities(facts) {
        const useful = facts
            .map(fact => ({
                affine: this.substitute(fact.affine),
                strict: fact.strict
            }))
            .filter(fact => Object.keys(fact.affine.coefficients).length > 0);

        return useful.length === 0
            ? this
            : new FactContext(
                this.definitions,
                [...this.inequalities, ...useful]
            );
    }

    /**
     * Decide `difference ⋈ 0`.
     *
     * @param {string} operator Uno de `<`, `<=`, `>`, `>=`, `==`, `!=`.
     * @param {{ coefficients: object, constant: number }} difference
     * @param {(symbol: string) => boolean} isMeasure Medidas de entrada.
     * @returns {boolean | null}
     */
    decide(operator, difference, isMeasure) {
        const value = this.substitute(difference);
        const lower = this.lowerBound(value, isMeasure);
        const upper = negateBound(
            this.lowerBound(scaleAffine(value, -1), isMeasure)
        );

        return decideWithBounds(operator, lower, upper);
    }

    /**
     * Mejor cota inferior conocida: `{ value, strict }` significa
     * `expresión > value` (estricta) o `expresión >= value`.
     */
    lowerBound(affine, isMeasure) {
        let best = scaleLowerBound(affine, isMeasure, false);

        for (const fact of this.inequalities) {
            const residual = addAffine(
                affine,
                scaleAffine(fact.affine, -1)
            );
            const candidate = scaleLowerBound(
                residual,
                isMeasure,
                fact.strict
            );

            best = betterLowerBound(best, candidate);
        }

        return best;
    }
}

const EMPTY = new FactContext();

/**
 * Variables escalares (y arreglos completos) que asigna un fragmento del AST.
 */
export function assignedVariables(node) {
    const names = new Set();

    walk(node, current => {
        if (
            current.type === NodeTypes.ASSIGNMENT &&
            current.left?.type === NodeTypes.IDENTIFIER
        ) {
            names.add(current.left.name);
        }

        if (current.type === NodeTypes.READ_STATEMENT) {
            for (const target of current.targets ?? current.variables ?? []) {
                if (target?.type === NodeTypes.IDENTIFIER) {
                    names.add(target.name);
                } else if (target?.type === NodeTypes.ACCESS) {
                    // Leer un elemento puede extender el arreglo.
                    const name = target.identifier?.name;

                    if (name != null) {
                        names.add(lengthSymbol(name));
                    }
                }
            }
        }
    });

    return names;
}

/**
 * Arreglos cuya longitud puede cambiar en el fragmento: arreglos locales que
 * reciben elementos (pueden crecer) y arreglos pasados a otra función.
 */
export function resizedArrays(node, parameterArrays, readOnlyCalls) {
    const names = new Set();

    walk(node, current => {
        if (
            current.type === NodeTypes.ASSIGNMENT &&
            current.left?.type === NodeTypes.ACCESS
        ) {
            const name = current.left.identifier?.name;

            if (name != null && !parameterArrays.has(name)) {
                names.add(name);
            }
        }

        if (
            current.type === NodeTypes.FUNCTION_CALL &&
            !readOnlyCalls.has(current.identifier?.name)
        ) {
            for (const argument of current.arguments ?? []) {
                if (argument?.type === NodeTypes.IDENTIFIER) {
                    names.add(argument.name);
                }
            }
        }
    });

    return names;
}

/**
 * Símbolos cuyos hechos deja de valer un fragmento: variables que asigna y
 * longitudes de arreglos que pueden cambiar.
 */
export function changedSymbols(node, parameterArrays, readOnlyCalls) {
    return new Set([
        ...assignedVariables(node),
        ...[...resizedArrays(node, parameterArrays, readOnlyCalls)]
            .map(lengthSymbol)
    ]);
}

export function lengthSymbol(name) {
    return `LONG(${name})`;
}

export function subtractAffine(left, right) {
    return addAffine(left, scaleAffine(right, -1));
}

export function scaleAffine(affine, factor) {
    return {
        coefficients: Object.fromEntries(
            Object.entries(affine.coefficients).map(([name, value]) => [
                name,
                value * factor
            ])
        ),
        constant: affine.constant * factor
    };
}

/**
 * Forma afín sin sustituir definiciones: literales, variables, `LONG(X)`,
 * sumas, restas, negaciones y productos por constantes.
 */
export function toAffine(node) {
    switch (node?.type) {
        case NodeTypes.NUMBER_LITERAL: {
            const value = Number(node.value);

            return Number.isFinite(value)
                ? { coefficients: {}, constant: value }
                : null;
        }
        case NodeTypes.IDENTIFIER:
            return symbolAffine(node.name);
        case NodeTypes.GROUP_EXPRESSION:
            return toAffine(node.expression);
        case NodeTypes.UNARY: {
            const operand = toAffine(node.operand ?? node.argument);

            if (operand == null) {
                return null;
            }

            if (node.operator === "-") {
                return scaleAffine(operand, -1);
            }

            return node.operator === "+" ? operand : null;
        }
        case NodeTypes.FUNCTION_CALL: {
            const argument = node.arguments?.[0];

            return node.identifier?.name === "LONG" &&
                node.arguments?.length === 1 &&
                argument?.type === NodeTypes.IDENTIFIER
                ? symbolAffine(lengthSymbol(argument.name))
                : null;
        }
        case NodeTypes.BINARY_EXPRESSION: {
            const left = toAffine(node.left);
            const right = toAffine(node.right);

            if (left == null || right == null) {
                return null;
            }

            if (node.operator === "+") {
                return addAffine(left, right);
            }

            if (node.operator === "-") {
                return subtractAffine(left, right);
            }

            if (node.operator === "*") {
                if (isConstant(left)) {
                    return scaleAffine(right, left.constant);
                }

                if (isConstant(right)) {
                    return scaleAffine(left, right.constant);
                }
            }

            return null;
        }
        default:
            return null;
    }
}

export function isConstant(affine) {
    return Object.keys(affine.coefficients).length === 0;
}

function symbolAffine(name) {
    return { coefficients: { [name]: 1 }, constant: 0 };
}

function addAffine(left, right) {
    const coefficients = { ...left.coefficients };

    for (const [name, value] of Object.entries(right.coefficients)) {
        coefficients[name] = (coefficients[name] ?? 0) + value;
    }

    return normalize({
        coefficients,
        constant: left.constant + right.constant
    });
}

function normalize(affine) {
    return {
        coefficients: Object.fromEntries(
            Object.entries(affine.coefficients).filter(
                ([, value]) => value !== 0
            )
        ),
        constant: affine.constant
    };
}

/**
 * Cota inferior de una expresión que sólo depende de medidas: su constante si
 * no tiene símbolos, +∞ a escala si todos sus coeficientes son positivos.
 * Cualquier otro símbolo impide acotarla.
 */
function scaleLowerBound(affine, isMeasure, strict) {
    const coefficients = Object.entries(affine.coefficients);

    if (coefficients.length === 0) {
        return { value: affine.constant, strict };
    }

    if (
        coefficients.every(([name, value]) =>
            value > 0 && isMeasure(name)
        )
    ) {
        return { value: Infinity, strict: true };
    }

    return null;
}

function betterLowerBound(left, right) {
    if (left == null) {
        return right;
    }

    if (right == null) {
        return left;
    }

    if (left.value !== right.value) {
        return left.value > right.value ? left : right;
    }

    return left.strict ? left : right;
}

function negateBound(bound) {
    return bound == null
        ? null
        : { value: -bound.value, strict: bound.strict };
}

/**
 * `lower` = { value, strict }: x > value o x >= value.
 * `upper` = { value, strict }: x < value o x <= value.
 */
function decideWithBounds(operator, lower, upper) {
    const positive = lower != null &&
        (lower.value > 0 || (lower.value === 0 && lower.strict));
    const nonNegative = lower != null && lower.value >= 0;
    const negative = upper != null &&
        (upper.value < 0 || (upper.value === 0 && upper.strict));
    const nonPositive = upper != null && upper.value <= 0;

    switch (operator) {
        case ">":
            return positive ? true : nonPositive ? false : null;
        case ">=":
            return nonNegative ? true : negative ? false : null;
        case "<":
            return negative ? true : nonNegative ? false : null;
        case "<=":
            return nonPositive ? true : positive ? false : null;
        case "==":
            return positive || negative
                ? false
                : nonNegative && nonPositive
                    ? true
                    : null;
        case "!=":
            return positive || negative
                ? true
                : nonNegative && nonPositive
                    ? false
                    : null;
        default:
            return null;
    }
}

const NEGATED = Object.freeze({
    "<": ">=",
    "<=": ">",
    ">": "<=",
    ">=": "<",
    "==": "!=",
    "!=": "=="
});

function collectFacts(node, negated, facts) {
    switch (node?.type) {
        case NodeTypes.GROUP_EXPRESSION:
            collectFacts(node.expression, negated, facts);
            return;
        case NodeTypes.LOGICAL_NOT:
            collectFacts(node.operand, !negated, facts);
            return;
        case NodeTypes.LOGICAL_EXPRESSION:
            // (a y b) da ambos hechos; no (a o b) da no a y no b.
            if (
                (node.operator === "&&" && !negated) ||
                (node.operator === "||" && negated)
            ) {
                collectFacts(node.left, negated, facts);
                collectFacts(node.right, negated, facts);
            }
            return;
        case NodeTypes.BINARY_EXPRESSION: {
            const operator = negated
                ? NEGATED[node.operator]
                : node.operator;
            const left = toAffine(node.left);
            const right = toAffine(node.right);

            if (operator == null || left == null || right == null) {
                return;
            }

            // Todo hecho se expresa como `e >= 0` o `e > 0`.
            const difference = subtractAffine(left, right);

            switch (operator) {
                case ">":
                    facts.push({ affine: difference, strict: true });
                    break;
                case ">=":
                    facts.push({ affine: difference, strict: false });
                    break;
                case "<":
                    facts.push({
                        affine: scaleAffine(difference, -1),
                        strict: true
                    });
                    break;
                case "<=":
                    facts.push({
                        affine: scaleAffine(difference, -1),
                        strict: false
                    });
                    break;
                case "==":
                    facts.push(
                        { affine: difference, strict: false },
                        {
                            affine: scaleAffine(difference, -1),
                            strict: false
                        }
                    );
                    break;
                default:
                    break;
            }
            return;
        }
        default:
            return;
    }
}

function walk(value, visitor) {
    if (Array.isArray(value)) {
        value.forEach(item => walk(item, visitor));
        return;
    }

    if (value == null || typeof value !== "object") {
        return;
    }

    if (typeof value.type === "string") {
        visitor(value);
    }

    for (const [key, item] of Object.entries(value)) {
        if (key !== "location" && item != null && typeof item === "object") {
            walk(item, visitor);
        }
    }
}
