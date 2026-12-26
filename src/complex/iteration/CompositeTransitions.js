import { FactContext } from "../scenario/FactContext.js";
import { addAffine, constantAffine, scaleAffine, subtractAffine } from "../algebra/AffineForm.js";
import { nameTable } from "../algebra/NameTable.js";

// Presupuesto de búsqueda, no de ejecución. Nunca se certifica un
// subconjunto de los caminos de un horizonte incompleto.
const MAX_STEPS = 4;
const MAX_FRONTIER = 64;
const MAX_EDGES = 256;
const ONE = constantAffine(1);

// Para e % 2 == 0, sólo importan los coeficientes impares de e. La
// constante indica si se invierte la paridad. Una expresión fraccionaria
// o que depende de símbolos ajenos a la medida no elimina caminos.
function conflictingParity(facts, integers) {
    const known = new Map([["[]", false]]);
    for (const { affine, odd } of facts) {
        if (odd == null || !Number.isSafeInteger(affine.constant)) continue;
        const terms = Object.entries(affine.coefficients);
        if (!terms.every(([name, k]) => integers.has(name) && Number.isSafeInteger(k))) continue;
        const key = JSON.stringify(terms.filter(([, k]) => k % 2 !== 0).map(([name]) => name).sort());
        const parity = odd !== (affine.constant % 2 !== 0);
        if (known.has(key) && known.get(key) !== parity) return true;
        known.set(key, parity);
    }
    return false;
}

export function transitionContext(guardFacts, path, integers = null) {
    if (integers && conflictingParity(path.facts, integers)) return FactContext.unreachable();
    const facts = path.facts.filter(fact => !fact.distinct && fact.odd == null);
    const context = FactContext.empty().withInequalities([...guardFacts, ...facts]);
    // Una desigualdad != no implica un orden. Sólo descartar el camino
    // cuando los hechos restantes obligan a la igualdad.
    return path.facts.some(fact => fact.distinct && context.decide("==", fact.affine) === true)
        ? FactContext.unreachable()
        : context;
}

// El dominio relacional representa ±x y ±x±y. Tras varias divisiones
// por dos, quitar denominadores binarios sin redondear la desigualdad.
function atMostZero(context, difference) {
    const terms = [difference.constant, ...Object.values(difference.coefficients)];
    for (let scale = 1; scale <= 2 ** MAX_STEPS; scale *= 2) {
        if (terms.every(term => Number.isSafeInteger(term * scale))) {
            return context.decide("<=", scaleAffine(difference, scale)) === true;
        }
    }
    return false;
}

function descent(candidate, paths, postValue) {
    let halves = true;
    let decreases = true;
    for (const { path, context } of paths) {
        const after = postValue(candidate, path.state)?.hi;
        if (!after) return null;
        halves &&= atMostZero(context, subtractAffine(after, scaleAffine(candidate, 0.5)));
        decreases &&= atMostZero(context, addAffine(subtractAffine(after, candidate), ONE));
        if (!halves && !decreases) return null;
    }
    return halves ? "halving" : "additive";
}

// Los símbolos siguen siendo los del comienzo del bloque. La frontera
// comienza en CUALQUIER cabecera admisible, no en la primera vuelta real.
// El cuerpo se interpreta con el estado final del prefijo; al volver a la
// cabecera interesa sólo la parte que aún satisface la guarda.
export function composedBound({ candidates, continuing, contexts, guardFacts, advance, postValue }) {
    const integers = new Set(candidates.flatMap(measure => Object.keys(measure.coefficients)));
    let frontier = continuing.filter((_, index) => !contexts[index].unreachable);
    let edges = 0;
    const widths = [frontier.length];

    for (let steps = 2; steps <= MAX_STEPS; steps++) {
        const next = [];
        for (const prefix of frontier) {
            const paths = advance(prefix);
            if (!paths || (edges += paths.length) > MAX_EDGES) return null;
            for (const path of paths) {
                if (path.outcome !== "continue") continue;
                const context = transitionContext(guardFacts, path, integers);
                if (context.unreachable) continue;
                next.push({ path, context });
                if (next.length > MAX_FRONTIER) return null;
            }
        }
        if (!next.length) return null;
        widths.push(next.length);

        for (const measure of candidates) {
            const kind = descent(measure, next, postValue);
            if (!kind) continue;
            const composition = Object.freeze({
                kind: "composed-transition",
                steps,
                widths: Object.freeze(widths),
                measure: Object.freeze({
                    constant: measure.constant,
                    coefficients: Object.freeze(nameTable(measure.coefficients))
                }),
                decrease: kind,
                evidence: `En toda secuencia factible de ${steps} vueltas que continúan, ` +
                    (kind === "halving"
                        ? "la holgura queda a lo más en la mitad."
                        : "la holgura disminuye al menos una unidad.")
            });
            return { kind, measure, composition };
        }
        frontier = next.map(item => item.path);
    }
    return null;
}
