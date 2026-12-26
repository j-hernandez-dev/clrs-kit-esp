import {
    getStandardLibraryDefinition,
    StandardLibrarySymbolicEffect
} from "../../standard-library/StandardLibraryCatalog.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { canonicalCostExpressionKey } from "../algebra/CostExpressionCanonicalizer.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { costExpressionName } from "../algebra/CostExpressionFormatter.js";
import { mapCostParts } from "../algebra/CostExpressionParts.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { InternalCall } from "../algebra/InternalCall.js";
import { orderKey } from "./AsymptoticOrder.js";
import { createAnalysis, isTightOrder } from "./NodeAnalysis.js";
import { NO_WITNESS } from "./WitnessConclusions.js";

/** Orden de cada línea del programa, para mostrarlo junto al código. */

const CONTROL_TYPES = new Set([
    "IfStatement",
    "ElseIfStatement",
    "ElseStatement",
    "WhileStatement",
    "ForStatement"
]);

/**
 * Orden de crecimiento del costo de cada instrucción de una función, o de una
 * instrucción global, en su mejor y su peor ejecución. Lo muestra el costo en
 * línea de las estructuras de control.
 *
 * Las cotas de toda ejecución (`executionBounds.none`) encierran el costo de
 * la línea. El extremo inferior es el mejor caso (Θ) si alguna entrada
 * testigo lo alcanza; si no, sólo es un piso (Ω). El superior es el peor
 * caso (Θ) si alguna entrada testigo no cuesta menos; si no, sólo un techo
 * (O). Los órdenes se expresan con los símbolos de la propia línea (Θ(j) para
 * un ciclo dentro de `para j`): el contexto no los sustituye por sus cotas.
 *
 * Una misma instrucción puede aparecer varias veces en el árbol: al
 * normalizar los retornos tempranos de una recursión, lo que sigue a
 * `si … retornar` se copia en las ramas que no retornan. Las copias comparten
 * la ubicación de su instrucción y se combinan: mínimo de los pisos y máximo
 * de los techos.
 */
export function attachLineOrders(classifier, root, contexts) {
    // El código global no recibe entradas: no hay testigos que las representen.
    const oracles = root.executionOracles ?? [];

    const groups = new Map();
    const collect = nodes => {
        for (const node of nodes ?? []) {
            const bounds = node.executionBounds?.[NO_WITNESS];

            if (
                bounds != null &&
                node.location != null &&
                node.implicit !== true &&
                CONTROL_TYPES.has(node.type)
            ) {
                const key = sourceKey(node);
                const group = groups.get(key) ?? [];

                group.push(node);
                groups.set(key, group);
            }

            collect(node.instructions);
        }
    };
    const context = {
        ...contexts.worst,
        allowedSymbols: null,
        resolveSymbol: () => null,
        // Lo completan los alias de los tamaños (ver `withSizeAliases`).
        scaleSymbols: new Set(contexts.worst.scaleSymbols ?? [])
    };
    const cache = new Map();
    const classify = expression => {
        const key = costKey(expression);

        if (!cache.has(key)) {
            cache.set(
                key,
                createAnalysis(
                    classifier,
                    simplifyCostExpression(
                        withSizeAliases(expression, context)
                    ),
                    context,
                    root.location
                )
            );
        }

        return cache.get(key);
    };

    collect(root.instructions);

    for (const group of groups.values()) {
        const lows = group.map(node => node.executionBounds[NO_WITNESS].low);
        const highs = group.map(node => node.executionBounds[NO_WITNESS].high);
        const low = combine(lows, Cost.minimum);
        const high = combine(highs, Cost.maximum);
        const uniform = costKey(low) === costKey(high);
        const lowAnalysis = classify(low);
        const highAnalysis = uniform ? lowAnalysis : classify(high);
        // Piso y techo del mismo orden ajustado: toda ejecución lo tiene.
        const sameOrder =
            uniform ||
            (
                isTightOrder(lowAnalysis) &&
                isTightOrder(highAnalysis) &&
                orderKey(lowAnalysis.order) === orderKey(highAnalysis.order)
            );
        // Entrada testigo cuyo costo en la línea tiene el orden del extremo:
        // la cota alta de un testigo que llega al piso realiza el mejor
        // caso; la cota baja de uno que llega al techo, el peor.
        const witnessFor = (side, analysis) => {
            if (!isTightOrder(analysis)) {
                return null;
            }

            const target = orderKey(analysis.order);

            for (const oracle of oracles) {
                if (oracle.id === NO_WITNESS) {
                    continue;
                }

                const hit = group.some(node => {
                    const own = node.executionBounds[oracle.id];
                    const ownAnalysis =
                        own == null ? null : classify(own[side]);

                    return isTightOrder(ownAnalysis) &&
                        orderKey(ownAnalysis.order) === target;
                });

                if (hit) {
                    return Object.freeze({
                        id: oracle.id,
                        label: oracle.label
                    });
                }
            }

            return null;
        };
        const bestWitness =
            sameOrder ? null : witnessFor("high", lowAnalysis);
        const worstWitness =
            sameOrder ? null : witnessFor("low", highAnalysis);
        const orders = Object.freeze({
            low,
            high,
            copies: group.length,
            best: lineClaim({
                analysis: lowAnalysis,
                realized: sameOrder || bestWitness != null,
                side: "best",
                fallback: highAnalysis,
                witness: bestWitness
            }),
            worst: lineClaim({
                analysis: highAnalysis,
                realized: sameOrder || worstWitness != null,
                side: "worst",
                witness: worstWitness
            })
        });

        for (const node of group) {
            Object.defineProperty(node, "lineOrders", { value: orders });
        }
    }
}

/**
 * `Longitud(A)` se escribe con su alias de tamaño (`n`), como en la conclusión
 * de la función. Así `max(0, Longitud(A) - 1 - i)` es el segmento `n - i`. Si `A` es
 * un parámetro, el alias crece con la entrada igual que él: `n > 1` no condiciona
 * el orden de una línea, como tampoco el de la función.
 */
function withSizeAliases(expression, context, local = true) {
    const map = node => withSizeAliases(node, context, local);

    switch (expression?.kind) {
        case CostExpressionKind.CALL: {
            // Ancho de la fila actual sólo para una ejecución de la línea.
            // Dentro de Σ cambia con i y no puede salir como un factor fijo.
            if (local && expression.name === InternalCall.ROW_WIDTH && expression.args[0]?.kind === "symbol" &&
                ["symbol", "difference"].includes(expression.args[1]?.kind)) {
                return Cost.symbol(costExpressionName(expression));
            }
            const effect =
                getStandardLibraryDefinition(expression.name)
                    ?.symbolicEffect ?? null;

            if (effect?.kind === StandardLibrarySymbolicEffect.SIZE) {
                const order = context.resolveSize?.(expression) ?? null;
                const names = Object.keys(order?.terms?.[0]?.polynomial ?? {});

                if (
                    order?.known === true &&
                    order.terms.length === 1 &&
                    names.length === 1 &&
                    order.terms[0].polynomial[names[0]] === 1
                ) {
                    if (expression.args.every(({ name }) => context.scaleSymbols.has(name))) {
                        context.scaleSymbols.add(names[0]);
                    }

                    return Cost.symbol(names[0]);
                }
            }

            return mapCostParts(expression, map);
        }
        case CostExpressionKind.SUMMATION:
            return Cost.summation(
                expression.index,
                map(expression.lower),
                map(expression.upper),
                withSizeAliases(expression.term, context, false),
                expression.step
            );
        default:
            return mapCostParts(expression, map);
    }
}

function sourceKey(node) {
    const location = node.location;

    return `${node.type}@${location.startLine}:${location.startColumn}`;
}

function combine(expressions, join) {
    const unique = new Map(
        expressions.map(expression => [costKey(expression), expression])
    );

    return unique.size === 1
        ? [...unique.values()][0]
        : join([...unique.values()]);
}

function costKey(expression) {
    return canonicalCostExpressionKey(simplifyCostExpression(expression));
}

/**
 * Afirmación sobre un extremo: Θ si el orden es ajustado y alguna entrada lo
 * alcanza; si no, Ω para el piso del mejor caso y O para el techo del peor.
 * Un piso sin orden ajustado no dice nada: el mejor caso tampoco supera el
 * techo, así que se informa ese O.
 */
function lineClaim({
    analysis,
    realized,
    side,
    fallback = null,
    witness = null
}) {
    const known = analysis?.order?.known === true;
    const tight = known && analysis.boundKind === "tight";

    if (side === "best" && !tight) {
        return fallback?.order?.known === true
            ? claimFrom(fallback, "O", null)
            : unknownClaim(analysis);
    }

    if (!known) {
        return unknownClaim(analysis);
    }

    const operator = tight && realized
        ? "Θ"
        : side === "best"
            ? "Ω"
            : "O";

    return claimFrom(analysis, operator, operator === "Θ" ? witness : null);
}

function claimFrom(analysis, operator, witness) {
    return Object.freeze({
        operator,
        notation: analysis.notation.replace(/^O/u, operator),
        conditions: Object.freeze([...(analysis.assumptions ?? [])]),
        code: null,
        witness
    });
}

function unknownClaim(analysis) {
    return Object.freeze({
        operator: null,
        notation: "?",
        conditions: Object.freeze([]),
        code: analysis?.code ?? null,
        witness: null
    });
}
