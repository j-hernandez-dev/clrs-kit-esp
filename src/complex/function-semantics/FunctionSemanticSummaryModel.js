import {
    applyAbstractFunctionEffect,
    createAbstractValue,
    evaluateAbstractCostExpression,
    joinAbstractValues,
    requireAbstractValue
} from "../abstract-domain/index.js";
import {
    addAffine,
    affineFromCostExpression,
    scaleAffine
} from "../recurrence/AffineExpression.js";
import { FactContext } from "../scenario/FactContext.js";
import { EXIT_VALUE_CALL } from "../asymptotic/ExitValueElimination.js";
import {
    CostExpressionFactory as Cost
} from "../algebra/CostExpressionFactory.js";
import {
    getStandardLibraryDefinition
} from "../../standard-library/StandardLibraryCatalog.js";

/**
 * Instancia resúmenes semánticos con los valores abstractos reales de cada
 * llamada. El conjunto `active` impide que una recursión, directa o mutua,
 * se convierta erróneamente en un resumen no recursivo.
 */
export class FunctionSemanticSummaryModel {

    constructor(records = []) {
        this.records = Object.freeze(
            records.map(record =>
                Object.freeze({
                    node: record.node,
                    summary: record.summary
                })
            )
        );
        this.summaryByNode = new WeakMap(
            this.records.map(record => [
                record.node,
                record.summary
            ])
        );
        this.summaryByName = new Map(
            this.records.map(record => [
                record.summary.name,
                record.summary
            ])
        );
    }

    get(nodeOrName) {
        return typeof nodeOrName === "string"
            ? this.summaryByName.get(nodeOrName) ?? null
            : this.summaryByNode.get(nodeOrName) ?? null;
    }

    all() {
        return this.records.map(record =>
            record.summary
        );
    }

    resolveCall(name, args, options = {}) {
        return this.resolve(name, args, new Set()) ??
            this.resolveRange(name, args, options);
    }

    /**
     * Una función opaca con rango de retorno conocido devuelve un valor
     * acotado: `salida(id, desde, hasta)`, con las cotas instanciadas con los
     * argumentos. Las variantes con precondición se usan si los hechos del
     * camino de la llamada la demuestran.
     */
    resolveRange(name, args, { node = null, constraints = [] } = {}) {
        const summary = this.get(name);
        const range = summary?.returnRange;

        if (range == null || args.length < summary.parameters.length) {
            return null;
        }

        const argumentAffines = new Map(
            summary.parameters.map((parameter, index) => [
                parameter,
                affineFromCostExpression(args[index].expression)
            ])
        );
        const context = FactContext.empty().withInequalities(
            constraints.flatMap(constraintFacts)
        );
        const instantiate = affine => {
            let result = { coefficients: {}, constant: affine.constant };

            for (const [symbol, coefficient] of Object.entries(affine.coefficients)) {
                const value = argumentAffines.get(symbol);

                if (value == null) {
                    return null;
                }

                result = addAffine(result, scaleAffine(value, coefficient));
            }

            return result;
        };
        const lower = [...range.lower];
        const upper = [...range.upper];

        for (const variant of range.variants ?? []) {
            const holds = variant.requires.every(fact => {
                const instantiated = instantiate(fact.affine);

                return instantiated != null &&
                    context.decide(
                        fact.strict ? ">" : ">=",
                        instantiated
                    ) === true;
            });

            if (holds) {
                lower.push(...variant.lower);
                upper.push(...variant.upper);
            }
        }

        const low = firstInstantiated(lower, instantiate);
        const high = firstInstantiated(upper, instantiate);

        if (low == null || high == null) {
            return null;
        }

        const location = node?.location ?? {};

        return createAbstractValue({
            expression: Cost.call(EXIT_VALUE_CALL, [
                Cost.symbol(
                    `${name}@${location.startLine ?? 0}:${location.startColumn ?? 0}`
                ),
                affineToCost(low),
                affineToCost(high)
            ]),
            exact: false
        });
    }

    resolve(name, args, active) {
        const summary = this.get(name);

        if (
            summary == null ||
            !this.isUsable(summary, active)
        ) {
            return null;
        }

        if (args.length < summary.parameters.length) {
            return null;
        }

        args.forEach(requireAbstractValue);
        const nextActive = new Set(active);
        nextActive.add(name);
        const symbols = new Map(
            summary.parameters.map((parameter, index) => [
                parameter,
                args[index]
            ])
        );
        const returned = summary.returns.map(item =>
            evaluateAbstractCostExpression(
                item.expression,
                {
                    symbols,
                    resolveCall: (
                        callee,
                        callArgs,
                        callExpression
                    ) => this.resolveNestedCall(
                        callee,
                        callArgs,
                        callExpression,
                        nextActive
                    )
                }
            )
        );

        return joinAbstractValues(
            returned,
            Cost.call(
                name,
                args.map(argument =>
                    argument.expression
                )
            )
        );
    }

    resolveNestedCall(
        name,
        args,
        expression,
        active
    ) {
        const definition =
            getStandardLibraryDefinition(name);

        if (definition != null) {
            return applyAbstractFunctionEffect(
                definition.symbolicEffect,
                args,
                expression
            );
        }

        return this.resolve(name, args, active);
    }

    isUsable(summary, active = new Set()) {
        if (
            !summary.transparent ||
            active.has(summary.name)
        ) {
            return false;
        }

        const nextActive = new Set(active);
        nextActive.add(summary.name);

        return summary.dependencies.every(name => {
            if (getStandardLibraryDefinition(name) != null) {
                return true;
            }

            const dependency = this.get(name);

            return dependency != null &&
                this.isUsable(
                    dependency,
                    nextActive
                );
        });
    }
}

function firstInstantiated(bounds, instantiate) {
    for (const bound of bounds) {
        const value = instantiate(bound);

        if (value != null) {
            return value;
        }
    }

    return null;
}

function affineToCost(affine) {
    const terms = Object.entries(affine.coefficients)
        .filter(([, value]) => value !== 0)
        .map(([name, value]) => {
            const symbol = /^LONG\((.+)\)$/u.exec(name);
            const base = symbol == null
                ? Cost.symbol(name)
                : Cost.call("LONG", [Cost.symbol(symbol[1])]);

            return value === 1
                ? base
                : Cost.product([Cost.constant(value), base]);
        });

    if (affine.constant !== 0 || terms.length === 0) {
        terms.push(Cost.constant(affine.constant));
    }

    return terms.length === 1 ? terms[0] : Cost.sum(terms);
}

/**
 * Hechos afines de una restricción de camino (`p < r` da `r - p > 0`).
 */
function constraintFacts(constraint) {
    const left = affineFromCostExpression(constraint.left);
    const right = affineFromCostExpression(constraint.right);

    if (left == null || right == null) {
        return [];
    }

    const difference = addAffine(left, scaleAffine(right, -1));

    switch (constraint.operator) {
        case ">":
            return [{ affine: difference, strict: true }];
        case ">=":
            return [{ affine: difference, strict: false }];
        case "<":
            return [{ affine: scaleAffine(difference, -1), strict: true }];
        case "<=":
            return [{ affine: scaleAffine(difference, -1), strict: false }];
        case "==":
            return [
                { affine: difference, strict: false },
                { affine: scaleAffine(difference, -1), strict: false }
            ];
        default:
            return [];
    }
}
