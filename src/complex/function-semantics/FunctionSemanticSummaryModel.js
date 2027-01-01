import {
    applyAbstractFunctionEffect,
    createAbstractValue,
    evaluateAbstractCostExpression,
    joinAbstractValues,
    requireAbstractValue,
    unknownAbstractValue
} from "../abstract-domain/index.js";
import {
    addAffine,
    affineFromCostExpression,
    scaleAffine
} from "../recurrence/AffineExpression.js";
import { FactContext } from "../scenario/FactContext.js";
import { commonReturn, compatibleReturns, constraintFacts, extremumOfReturns } from "./CallBindings.js";
import {
    CostExpressionFactory as Cost
} from "../algebra/CostExpressionFactory.js";
import {
    getStandardLibraryDefinition,
    StandardLibrarySymbolicEffect
} from "../../standard-library/StandardLibraryCatalog.js";
import { CHANGING } from "../../standard-library/ArrayFunctions.js";
import { StandardFunctionName as S, lengthSymbolTarget } from "../../standard-library/LibraryNames.js";
import { constantAffine } from "../algebra/AffineForm.js";
import { exitValueExpression, returnedValueId } from "../algebra/ExitValue.js";
import { calledFunctionName, calledValueName, isUnknownValueName, programPoint } from "../algebra/InternalNameMark.js";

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
        const facts = FactContext.empty().withInequalities((options.constraints ?? []).flatMap(item => constraintFacts(item)));
        return this.resolve(name, args, new Set(), facts, programPoint(options.node)) ??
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
            constraints.flatMap(item => constraintFacts(item))
        );
        const instantiate = affine => {
            let result = constantAffine(affine.constant);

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

        return createAbstractValue({
            expression: exitValueExpression(returnedValueId(name, node?.location), affineToCost(low), affineToCost(high)),
            exact: false
        });
    }

    /** `point`: el punto del programa de la llamada. */
    resolve(name, args, active, facts, point) {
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
        const feasible = compatibleReturns(summary, args, facts);
        if (!feasible.length) return null;
        const returned = feasible.map(item =>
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
                        nextActive,
                        facts,
                        point
                    )
                }
            )
        );

        const common = commonReturn(summary, args, facts, feasible, returned);
        if (common) return common;

        const operation = extremumOfReturns(summary, FactContext.empty());

        if (operation != null) {
            return applyAbstractFunctionEffect(
                { kind: StandardLibrarySymbolicEffect.EXTREMUM, operation },
                returned,
                Cost[operation](returned.map(value => value.expression))
            );
        }

        return joinAbstractValues(
            returned,
            Cost.call(
                calledValueName(name, point),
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
        active,
        facts,
        point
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

        const resolved = this.resolve(calledFunctionName(name), args, active, facts, point);

        // Lo que no se sabe calcular dentro de la función llega distinto por cada llamada.
        return resolved ?? (isUnknownValueName(name)
            ? unknownAbstractValue(Cost.call(calledValueName(name, point), expression.args))
            : null);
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
                return !CHANGING.has(name);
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
            const target = lengthSymbolTarget(name);
            const base = target == null
                ? Cost.symbol(name)
                : Cost.call(S.LENGTH, [Cost.symbol(target)]);

            return value === 1
                ? base
                : Cost.product([Cost.constant(value), base]);
        });

    if (affine.constant !== 0 || terms.length === 0) {
        terms.push(Cost.constant(affine.constant));
    }

    return terms.length === 1 ? terms[0] : Cost.sum(terms);
}
