import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { createIterationAnalysis } from "./IterationAnalysis.js";
import { terminatingAnalysis } from "./TerminationAnalysis.js";
import { stateFacts } from "./StateSpaceFacts.js";
import { frontier } from "./FrontierTraversal.js";
import { dataBand } from "./DataBand.js";
import { primeMultiples } from "./PrimeMultiples.js";
import { euclideanLoopFamilies } from "../recurrence/EuclideanReduction.js";
import { isEntryCopy } from "../ParameterEntryValues.js";

const one = Cost.constant(1);
const exact = count => ({ low: count, high: count, atLeastOne: count.kind !== "constant" || count.value > 0 });

function bounded(loop, variable, limit, kind, evidence) {
    return createIterationAnalysis({
        kind: limit ? "symbolic" : "unknown", variable, boundKind: "upper",
        iterations: limit ?? Cost.unknown("El extremo depende de un valor de entrada sin cota de magnitud."),
        progression: "additive", location: loop.location,
        termination: terminatingAnalysis({
            rankingKind: kind, evidence, location: loop.location
        })
    });
}

function traversal(proof, register, sites) {
    const { loop, scan, size, total, high, evidence } = proof;
    const [cheap, costly] = register(proof);
    if (!total) {
        // Se conserva el techo de CountingArgument; sólo cambia el piso
        // que alcanzan los testigos de matriz vacía y llena.
        sites.set(loop, { counts: new Map([[cheap, exact(one)], [costly, exact(size)]]) });
        return;
    }
    const analysis = bounded(loop, proof.head, size, "remaining-states", evidence);
    const row = bounded(scan, scan.initializer.left.name, total, "remaining-row",
        ["El índice avanza sobre una fila estable, cuya longitud no supera el total de entradas."]);
    sites.set(scan, { analysis: row });
    const work = Object.freeze({
        kind: "amortized-work", rules: Object.freeze(["distinct-rows"]),
        evidence: Object.freeze(evidence), tight: false, low: one, high
    });
    sites.set(loop, {
        analysis, work, counts: new Map([[cheap, exact(one)]]),
        costs: new Map([[cheap, { low: one, high: one }],
            [costly, { low: Cost.sum([one, total]), high }]])
    });
}

// Cada testigo fija UNA familia de entradas. Fuera de su sitio de prueba
// sólo se conservan los hechos universales. No se mezclan los extremos de
// dos tablas ni se elige una fila distinta para cada vuelta.
export function stateSpaceOracles(fn, functions, oracles, sites) {
    if (!fn.parameters?.length ||
        !fn.body.statements.some(s => s.type === T.WHILE_STATEMENT || s.type === T.FOR_STATEMENT)) return oracles;
    const added = [];
    function register(proof) {
        return [proof.cheap, proof.costly].map(label => {
            const id = "state-" + (added.length + 1);
            const base = oracles[0];
            added.push(Object.freeze({
                ...base, id, label,
                evaluate: (condition, context) => proof.guard && condition === proof.guard
                    ? true : base.evaluate(condition, context)
            }));
            return id;
        });
    }
    const [first, result, more] = fn.body.statements.filter(statement => !isEntryCopy(statement));
    const pair = first.type === T.WHILE_STATEMENT && euclideanLoopFamilies(fn, first);
    if (pair) {
        const [cheap, costly] = register(pair);
        if (!more && (!result || (result.type === T.RETURN_STATEMENT &&
            result.expression?.type === T.IDENTIFIER))) sites.set(fn, { euclidean: pair });
        const input = Cost.sum([one, Cost.symbol(pair.divisor)]);
        sites.set(first, {
            counts: new Map([[cheap, exact(one)], [costly, {
                low: Cost.logarithm(input, Cost.constant(16)),
                atLeastOne: true
            }]])
        });
        return Object.freeze([...oracles, ...added]);
    }
    const facts = stateFacts(fn, functions);
    if (!facts) return oracles;
    for (const loop of facts.body) {
        if (added.length >= 8) break;
        if (loop.type === T.WHILE_STATEMENT) {
            const proof = frontier(fn, loop, facts);
            if (proof) traversal(proof, register, sites);
        } else if (loop.type === T.FOR_STATEMENT) {
            const work = primeMultiples(fn, loop, facts);
            if (work) {
                sites.set(loop, { work });
                continue;
            }
            const band = dataBand(loop, facts);
            if (!band) continue;
            const [cheap, costly] = register(band);
            sites.set(band.loop, {
                analysis: bounded(band.loop, band.loop.initializer.left.name, band.limit,
                    "stable-band", band.evidence),
                counts: new Map([[cheap, exact(band.minCount)], [costly, exact(band.maxWitness)]])
            });
        }
    }
    return added.length ? Object.freeze([...oracles, ...added]) : oracles;
}
