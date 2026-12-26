import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { lengthSymbol } from "../../standard-library/LibraryNames.js";
import { Octagon } from "../abstract-domain/Octagon.js";
import {
    addAffine,
    affineKey,
    constantAffine,
    isConstant,
    scaleAffine,
    substituteAffine,
    subtractAffine,
    symbolAffine
} from "../algebra/AffineForm.js";
import { affineBounds, conditionFacts, toAffine } from "./AffineReading.js";
import { factKey, identityRegion, INDEX_SYMBOL, substituteIndex } from "./Facts.js";
import {
    betterLowerBound,
    decideWithBounds,
    negateBound,
    pairLowerBound,
    residualLowerBound,
    scaleLowerBound
} from "./LowerBounds.js";

export const MAX_REGION_CANDIDATES = 32;

const NO_MEASURES = () => false;
const closures = new WeakMap();

// Los contextos son persistentes: las consultas de los testigos, las
// regiones y Houdini pueden compartir el cierre sin volver a calcularlo.
function closure(context) {
    if (!closures.has(context)) {
        closures.set(context, Octagon.from(context.inequalities));
    }
    return closures.get(context);
}

function infeasible(affine, strict) {
    return Number.isFinite(affine.constant) &&
        (affine.constant < 0 || (affine.constant === 0 && strict));
}

// Al proyectar o unir, recuperar también los nombres sustituidos. Por
// ejemplo, si i = n - 1 y j = n, olvidar n aún deja i = j - 1.
function namedClosure(context) {
    const equations = [];
    for (const [name, value] of context.definitions) {
        const difference = subtractAffine(symbolAffine(name), value);
        equations.push({ affine: difference }, { affine: scaleAffine(difference, -1) });
    }
    return closure(context).extend(equations);
}

function retainRelations(context, domain) {
    if (context.unreachable || domain.bottom) return context;
    const known = closure(context);
    const extra = [];
    for (const fact of domain.facts()) {
        const affine = context.substitute(fact.affine);
        if (isConstant(affine) || known.decide(fact.strict ? ">" : ">=", affine) === true) continue;
        extra.push({ ...fact, affine });
        // No expandir cuadráticamente las candidatas a invariante.
        if (extra.length >= 32) break;
    }
    return extra.length ? context.withInequalities(extra) : context;
}

/**
 * Hechos válidos en un punto del programa.
 *
 * Un contexto conserva cuatro clases de hechos:
 *
 * - definiciones `x = e`, con `e` afín y expresada en símbolos que no tienen
 *   definición (por ejemplo `n = Longitud(A)` o, al entrar a un `para`, `i = 0`);
 * - desigualdades `e >= 0` o `e > 0`, que provienen de guardas de ciclos,
 *   condiciones de `si`, avances monótonos e invariantes de ciclo;
 * - orígenes de escalares: `clave` guarda una copia de un elemento de la
 *   entrada cuyo origen (su posición inicial) está entre dos cotas afines;
 * - regiones de arreglos: `∀x ∈ [desde, hasta]: bajo(x) ≤ origen(A[x]) ≤
 *   alto(x)`. Al empezar la función cada arreglo ordenable cumple la
 *   identidad `origen(A[x]) = x` en `[0, Longitud(A) - 1]`.
 *
 * El origen de un valor es independiente de los valores concretos de la
 * entrada: sólo describe cómo la función mueve los elementos. Los testigos
 * ordenados le dan sentido: en el ascendente el valor crece con el origen y
 * en el descendente decrece.
 *
 * Los contextos son inmutables. La propagación en orden de ejecución, la
 * unión de ramas y los invariantes de ciclo están en `FactTransfer.js`.
 *
 * Las decisiones combinan los hechos con el razonamiento «a escala» de las
 * medidas de entrada: una expresión afín sólo en medidas, con coeficientes de
 * un mismo signo, tiende a ±∞ para entradas grandes.
 */
export class FactContext {
    static empty(measures = NO_MEASURES) {
        return measures === NO_MEASURES
            ? EMPTY
            : new FactContext({ measures });
    }

    /**
     * Contexto de código que no se ejecuta (después de `retornar`). Implica
     * cualquier hecho y no aporta a la unión de ramas.
     */
    static unreachable(measures = NO_MEASURES) {
        return new FactContext({ measures, unreachable: true });
    }

    /**
     * Construye un contexto a partir de una lista de hechos (ver `facts()`).
     */
    static fromFacts(facts, measures = NO_MEASURES) {
        const definitions = new Map();

        for (const fact of facts) {
            if (fact.kind === "definition") {
                definitions.set(fact.name, fact.value);
            }
        }

        const resolved = resolveDefinitions(definitions);
        const base = new FactContext({ definitions: resolved, measures });
        const inequalities = [];
        const origins = new Map();
        const regions = [];
        const seen = new Set();

        for (const fact of facts) {
            if (fact.kind === "definition") {
                continue;
            }

            const substituted = base.substituteFact(fact);
            const key = factKey(substituted);

            if (seen.has(key)) {
                continue;
            }

            seen.add(key);

            if (substituted.kind === "inequality") {
                if (!isConstant(substituted.affine)) {
                    inequalities.push(substituted);
                } else if (infeasible(substituted.affine, substituted.strict)) {
                    return FactContext.unreachable(measures);
                }
            } else if (substituted.kind === "origin") {
                const previous = origins.get(substituted.name);

                origins.set(substituted.name, {
                    lows: [...(previous?.lows ?? []), ...substituted.lows],
                    highs: [...(previous?.highs ?? []), ...substituted.highs]
                });
            } else if (substituted.kind === "region") {
                regions.push(substituted);
            }
        }

        const result = new FactContext({
            definitions: resolved,
            inequalities,
            origins,
            regions,
            measures
        });
        return inequalities.length > 1 && closure(result).bottom
            ? FactContext.unreachable(measures) : result;
    }

    constructor({
        definitions = new Map(),
        inequalities = [],
        origins = new Map(),
        regions = [],
        measures = NO_MEASURES,
        unreachable = false
    } = {}) {
        this.definitions = definitions;
        this.inequalities = inequalities;
        this.origins = origins;
        this.regions = regions;
        this.measures = measures;
        this.unreachable = unreachable;
        Object.freeze(this);
    }

    with(changes) {
        return new FactContext({
            definitions: this.definitions,
            inequalities: this.inequalities,
            origins: this.origins,
            regions: this.regions,
            measures: this.measures,
            unreachable: this.unreachable,
            ...changes
        });
    }

    /**
     * Agrega la identidad `origen(A[x]) = x` en `[0, Longitud(A) - 1]` para cada
     * arreglo.
     */
    withIdentity(arrays) {
        if (this.unreachable) {
            return this;
        }

        return this.with({
            regions: [
                ...this.regions,
                ...[...arrays].map(identityRegion)
            ]
        });
    }

    /**
     * Forma afín de una expresión del AST, con las definiciones sustituidas,
     * o `null` si no es afín.
     */
    affineOf(node) {
        const affine = toAffine(node);

        return affine == null ? null : this.substitute(affine);
    }

    // Una guarda se puede podar con cotas universales (p. ej. un
    // retorno acotado), nunca por crecer a escala una dimensión.
    comparison(condition) {
        if (condition?.type !== NodeTypes.BINARY_EXPRESSION) return null;
        const left = this.affineOf(condition.left);
        const right = this.affineOf(condition.right);
        return left && right ? this.decide(condition.operator, subtractAffine(left, right), NO_MEASURES) : null;
    }

    substitute(affine) {
        return substituteAffine(affine, this.definitions);
    }

    substituteFact(fact) {
        const substitute = value =>
            value == null ? null : this.substitute(value);

        switch (fact.kind) {
            case "definition":
                return { ...fact, value: substitute(fact.value) };
            case "inequality":
                return { ...fact, affine: substitute(fact.affine) };
            case "origin":
                return {
                    ...fact,
                    lows: fact.lows.map(substitute),
                    highs: fact.highs.map(substitute)
                };
            case "region":
                return {
                    ...fact,
                    from: substitute(fact.from),
                    to: substitute(fact.to),
                    low: substitute(fact.low),
                    high: substitute(fact.high)
                };
            default:
                return fact;
        }
    }

    /**
     * Lista de hechos del contexto, en la forma que acepta `fromFacts`.
     */
    facts() {
        if (this.unreachable) {
            return [];
        }

        return [
            ...[...this.definitions].map(([name, value]) => ({
                kind: "definition",
                name,
                value
            })),
            ...this.inequalities.map(fact => ({
                kind: "inequality",
                affine: fact.affine,
                strict: fact.strict
            })),
            ...[...this.origins].map(([name, origin]) => ({
                kind: "origin",
                name,
                lows: origin.lows,
                highs: origin.highs
            })),
            ...this.regions
        ];
    }

    /**
     * Cotas del origen del valor de una expresión: un elemento de un arreglo
     * con regiones o un escalar con origen conocido. `null` si no se conoce.
     *
     * Se supone que los índices leídos están dentro del arreglo, como en el
     * resto de los testigos.
     */
    originOf(node) {
        if (this.unreachable) {
            return null;
        }

        let current = node;

        while (current?.type === NodeTypes.GROUP_EXPRESSION) {
            current = current.expression;
        }

        if (current?.type === NodeTypes.IDENTIFIER) {
            return this.origins.get(current.name) ?? null;
        }

        if (
            current?.type !== NodeTypes.ACCESS ||
            current.indexes?.length !== 1
        ) {
            return null;
        }

        const index = this.affineOf(current.indexes[0]);

        return index == null
            ? null
            : this.originAt(current.identifier?.name, index);
    }

    originAt(array, index) {
        const inRange = this.withInequalities([
            { affine: index, strict: false },
            {
                affine: subtractAffine(
                    addAffine(symbolAffine(lengthSymbol(array)), constantAffine(-1)),
                    index
                ),
                strict: false
            }
        ]);
        const lows = [];
        const highs = [];

        for (const region of this.regions) {
            if (
                region.array !== array ||
                !inRange.contains(region, index)
            ) {
                continue;
            }

            if (region.low != null) {
                lows.push(substituteIndex(region.low, index));
            }

            if (region.high != null) {
                highs.push(substituteIndex(region.high, index));
            }
        }

        return lows.length === 0 && highs.length === 0
            ? null
            : { lows, highs };
    }

    contains(region, index) {
        return (
            this.decideRegion(">=", subtractAffine(index, region.from)) === true &&
            this.decideRegion("<=", subtractAffine(index, region.to)) === true
        );
    }

    /**
     * Contexto después de ejecutar `target = expression`.
     */
    assign(target, expression) {
        if (this.unreachable) {
            return this;
        }

        if (target?.type === NodeTypes.ACCESS) {
            const written = this.writeElement(target, expression);

            // Escribir en A[Longitud(A)] o más allá alarga el arreglo: lo que se
            // sabía de su longitud deja de valer.
            return mayGrowArray(this, target)
                ? written.kill([lengthSymbol(target.identifier.name)])
                : written;
        }

        if (target?.type !== NodeTypes.IDENTIFIER) {
            return this;
        }

        const name = target.name;
        const value = this.affineOf(expression);
        const origin = this.originOf(expression);

        // Para x = s·x + e, con s = ±1, el valor anterior es s·(x - e).
        const sign = value?.coefficients[name];
        if (sign === 1 || sign === -1) {
            const shift = subtractAffine(value, scaleAffine(symbolAffine(name), sign));
            return this.renameShift(name, shift, sign);
        }

        const killed = this.kill([name]);

        if (value != null && !(name in value.coefficients)) {
            const definitions = new Map(killed.definitions);

            definitions.set(name, value);

            return killed.with({ definitions });
        }

        if (
            origin != null &&
            ![...origin.lows, ...origin.highs].some(bound =>
                name in bound.coefficients
            )
        ) {
            const origins = new Map(killed.origins);

            origins.set(name, origin);

            return killed.with({ origins });
        }

        // Piso y la división por una constante dan cotas, no una definición.
        // En particular, para un índice descendente se conserva la superior
        // sólo si sigue siendo cierta después de cada vuelta.
        const bounds = value == null ? affineBounds(expression) : null;
        if (bounds) {
            const upper = this.substitute(bounds.upper);
            const lower = this.substitute(bounds.lower);
            const stale = bound => name in bound.coefficients || lengthSymbol(name) in bound.coefficients;
            if (!stale(upper) && !stale(lower)) {
                const variable = symbolAffine(name);
                return killed.withInequalities([
                    { affine: subtractAffine(upper, variable), strict: false },
                    { affine: subtractAffine(variable, lower), strict: false }
                ]);
            }
        }

        return killed;
    }

    /**
     * `A[t] = v`: cada región de `A` sigue valiendo si `t` queda fuera de ella
     * o si el origen de `v` respeta sus cotas en `t`. Si no, se recorta
     * el extremo sobrescrito o se descarta la región.
     */
    writeElement(target, expression) {
        const array = target.identifier?.name;

        if (!this.regions.some(region => region.array === array)) {
            return this;
        }

        const index = target.indexes?.length === 1
            ? this.affineOf(target.indexes[0])
            : null;
        const origin = this.originOf(expression);
        const regions = [];
        for (const region of this.regions) {
            if (region.array !== array || (index && (
                this.decideRegion("<", subtractAffine(index, region.from)) === true ||
                this.decideRegion(">", subtractAffine(index, region.to)) === true
            )) || this.respects(region, origin, index)) {
                regions.push(region);
            } else if (index) {
                // Al sobrescribir justo un extremo el resto sigue intacto.
                if (this.decideRegion("==", subtractAffine(index, region.to)) === true) {
                    regions.push({ ...region, to: subtractAffine(index, constantAffine(1)) });
                } else if (this.decideRegion("==", subtractAffine(index, region.from)) === true) {
                    regions.push({ ...region, from: addAffine(index, constantAffine(1)) });
                }
            }
        }

        // Un escalar puede transportar una celda de un índice a otro.
        // Registrar sólo su origen exacto; las escrituras siguientes deben
        // respetar esta región unitaria igual que cualquier otra región.
        if (index && expression?.type === NodeTypes.IDENTIFIER && origin && regions.length < MAX_REGION_CANDIDATES &&
            !mayGrowArray(this, target)) {
            const point = origin.lows.find(low => origin.highs.some(high =>
                this.decideRegion("==", subtractAffine(low, high)) === true));
            if (point) return this.with({ regions: [...regions, {
                kind: "region", array, from: index, to: index, low: point, high: point
            }] });
        }

        return regions.length === this.regions.length && regions.every((region, i) => region === this.regions[i])
            ? this
            : this.with({ regions });
    }

    respects(region, origin, index) {
        if (origin == null) {
            return false;
        }

        const bound = (value, candidates, operator) => {
            if (value == null) {
                return true;
            }

            if (index == null && INDEX_SYMBOL in value.coefficients) {
                return false;
            }

            const at = index == null
                ? value
                : substituteIndex(value, index);

            return candidates.some(candidate =>
                this.decideRegion(operator, subtractAffine(candidate, at)) === true
            );
        };

        return (
            bound(region.low, origin.lows, ">=") &&
            bound(region.high, origin.highs, "<=")
        );
    }

    /**
     * Sustituye el valor anterior en todos los hechos, incluso si el
     * contador se refleja (por ejemplo, una bandera m = 1 - m).
     */
    renameShift(name, shift, sign = 1) {
        const replacement = scaleAffine(subtractAffine(symbolAffine(name), shift), sign);
        const rewrite = value =>
            value == null || !(name in value.coefficients)
                ? value
                : substituteAffine(value, new Map([[name, replacement]]));
        const origins = new Map(
            [...this.origins]
                .filter(([key]) => key !== name)
                .map(([key, origin]) => [
                    key,
                    {
                        lows: origin.lows.map(rewrite),
                        highs: origin.highs.map(rewrite)
                    }
                ])
        );

        return this.with({
            definitions: new Map(
                [...this.definitions].map(([key, value]) => [
                    key,
                    rewrite(value)
                ])
            ),
            inequalities: this.inequalities.map(fact => ({
                ...fact,
                affine: rewrite(fact.affine)
            })),
            origins,
            regions: this.regions.map(region => ({
                ...region,
                from: rewrite(region.from),
                to: rewrite(region.to),
                low: rewrite(region.low),
                high: rewrite(region.high)
            }))
        });
    }

    /**
     * Elimina los hechos que mencionan alguna de las variables (o la longitud
     * de un arreglo con ese nombre). Eliminar la longitud de un arreglo
     * elimina también sus regiones: el arreglo pudo cambiar.
     */
    kill(names) {
        if (this.unreachable) {
            return this;
        }

        const symbols = new Set();

        for (const name of names) {
            symbols.add(name);
            symbols.add(lengthSymbol(name));
        }

        if (symbols.size === 0) {
            return this;
        }

        const mentions = affine =>
            affine != null &&
            Object.keys(affine.coefficients).some(name => symbols.has(name));
        const definitions = new Map(
            [...this.definitions].filter(([name, value]) =>
                !symbols.has(name) && !mentions(value)
            )
        );
        const inequalities = this.inequalities.filter(
            fact => !mentions(fact.affine)
        );
        const origins = new Map(
            [...this.origins].filter(([name, origin]) =>
                !symbols.has(name) &&
                !origin.lows.some(mentions) &&
                !origin.highs.some(mentions)
            )
        );
        const regions = this.regions.filter(region =>
            !symbols.has(lengthSymbol(region.array)) &&
            !mentions(region.from) &&
            !mentions(region.to) &&
            !mentions(region.low) &&
            !mentions(region.high)
        );

        const lost = this.definitions.size - definitions.size +
            this.inequalities.length - inequalities.length;
        if (!lost && origins.size === this.origins.size && regions.length === this.regions.length) {
            return this;
        }
        const remaining = this.with({ definitions, inequalities, origins, regions });
        return lost >= 2
            ? retainRelations(remaining, namedClosure(this).forget(symbols))
            : remaining;
    }

    /**
     * Sin las regiones de arreglos cuyos elementos pudo escribir una llamada.
     */
    withoutRegionsOf(arrays) {
        if (this.unreachable || arrays.size === 0) {
            return this;
        }

        const regions = this.regions.filter(region => !arrays.has(region.array));

        return regions.length === this.regions.length
            ? this
            : this.with({ regions });
    }

    /**
     * Contexto en el que además vale la condición. Sólo se aprovechan las
     * comparaciones afines de una conjunción (y sus negaciones).
     */
    assume(condition) {
        return this.withInequalities(conditionFacts(condition));
    }

    /**
     * Agrega `affine >= 0` (o `> 0` si `strict`).
     */
    withInequalities(facts) {
        if (this.unreachable) {
            return this;
        }

        const useful = [];
        for (const fact of facts) {
            const affine = this.substitute(fact.affine);
            if (!isConstant(affine)) {
                useful.push({ kind: "inequality", affine, strict: fact.strict });
            } else if (infeasible(affine, fact.strict)) {
                return FactContext.unreachable(this.measures);
            }
        }
        if (!useful.length) return this;
        const next = this.with({ inequalities: [...this.inequalities, ...useful] });
        return closure(next).bottom ? FactContext.unreachable(this.measures) : next;
    }

    /**
     * Decide `difference ⋈ 0`.
     *
     * @param {string} operator Uno de `<`, `<=`, `>`, `>=`, `==`, `!=`.
     * @param {{ coefficients: object, constant: number }} difference
     * @param {(symbol: string) => boolean} [isMeasure] Medidas de entrada.
     * @param {1 | 2} [depth] Cuántos hechos se pueden combinar.
     * @returns {boolean | null}
     */
    decide(operator, difference, isMeasure = this.measures, depth = 1) {
        if (this.unreachable) {
            return null;
        }

        const value = this.substitute(difference);
        const opposite = scaleAffine(value, -1);
        const decideWith = (measures, together) => {
            const lower = this.lowerBound(value, measures, together);
            const upper = negateBound(this.lowerBound(opposite, measures, together));

            return {
                truth: decideWithBounds(operator, lower, upper),
                atScale: lower?.value === Infinity || upper?.value === -Infinity
            };
        };
        // Mirar cada hecho cuesta, y combinarlos de dos en dos, más: sólo si hace falta.
        let { truth, atScale } = decideWith(isMeasure, 0);

        for (let together = 1; truth == null && together <= depth && this.inequalities.length > 0; together++) {
            ({ truth, atScale } = decideWith(isMeasure, together));
        }

        // `n + 1 > 0` vale para toda medida; `n > 5`, sólo cuando crece.
        if (truth != null && atScale && isMeasure.decided != null) {
            const names = Object.keys(value.coefficients).filter(name => !isMeasure.decided.has(name));

            if (names.length > 0 && decideWith(isMeasure.fromZero, depth).truth !== truth) {
                names.forEach(name => isMeasure.decided.add(name));
            }
        }

        return truth;
    }

    /**
     * Lo mismo entre posiciones de un arreglo. No se anota: sólo sirve para seguir
     * de dónde viene cada elemento de un arreglo ordenado.
     */
    decideRegion(operator, difference) {
        return this.decide(operator, difference, this.measures?.unrecorded ?? this.measures);
    }

    /**
     * Mejor cota inferior conocida: `{ value, strict }` significa
     * `expresión > value` (estricta) o `expresión >= value`.
     *
     * @param {0 | 1 | 2} [together] Cuántos hechos se combinan además del cierre.
     */
    lowerBound(affine, isMeasure = this.measures, together = 1) {
        let best = scaleLowerBound(affine, isMeasure);
        if (this.inequalities.length) {
            best = betterLowerBound(best, closure(this).lowerBound(affine));
        }

        // Conservar el razonamiento afín anterior también para hechos
        // no octagonales (tres variables, coeficientes distintos, etc.).
        if (together >= 1) {
            for (const fact of this.inequalities) {
                best = betterLowerBound(best, residualLowerBound(affine, isMeasure, fact));
            }
        }

        return together >= 2
            ? betterLowerBound(best, pairLowerBound(affine, isMeasure, this.inequalities))
            : best;
    }

    /**
     * Contexto equivalente sin regiones vacías ni repetidas.
     *
     * No se descartan regiones implicadas por otras: una región más débil o
     * más pequeña puede sobrevivir a una escritura que invalida a las que la
     * implican. Un rango vacío, en cambio, lo sigue siendo después de
     * cualquier instrucción.
     */
    minimized() {
        if (this.unreachable || this.regions.length === 0) {
            return this;
        }

        const seen = new Set();
        const kept = this.regions.filter(region => {
            const key = factKey(region);

            if (
                seen.has(key) ||
                this.decideRegion(">", subtractAffine(region.from, region.to)) === true
            ) {
                return false;
            }

            seen.add(key);

            return true;
        });

        return kept.length === this.regions.length
            ? this
            : this.with({ regions: kept });
    }

    /**
     * Si el hecho vale en todo estado descrito por el contexto.
     */
    entails(fact) {
        if (this.unreachable) {
            return true;
        }

        switch (fact.kind) {
            case "definition":
                return this.decide(
                    "==",
                    subtractAffine(symbolAffine(fact.name), fact.value)
                ) === true;
            case "inequality":
                return this.decide(
                    fact.strict ? ">" : ">=",
                    fact.affine
                ) === true;
            case "origin": {
                const origin = this.origins.get(fact.name);

                return origin != null &&
                    fact.lows.every(low =>
                        origin.lows.some(candidate =>
                            this.decideRegion(">=", subtractAffine(candidate, low)) === true
                        )
                    ) &&
                    fact.highs.every(high =>
                        origin.highs.some(candidate =>
                            this.decideRegion("<=", subtractAffine(candidate, high)) === true
                        )
                    );
            }
            case "region":
                return this.covers(fact);
            default:
                return false;
        }
    }

    /**
     * Una región se implica si las regiones del contexto la cubren por
     * tramos consecutivos y en cada tramo sus cotas son al menos tan
     * estrechas.
     */
    covers(target) {
        let start = target.from;

        for (let step = 0; step <= this.regions.length; step++) {
            if (this.decideRegion(">", subtractAffine(start, target.to)) === true) {
                return true;
            }

            // Si el tramo restante es vacío, el hecho vale trivialmente; basta
            // con comprobarlo cuando no lo es.
            const remaining = this.withInequalities([{
                affine: subtractAffine(target.to, start),
                strict: false
            }]);
            let advanced = null;

            for (const region of this.regions) {
                if (
                    region.array !== target.array ||
                    remaining.decideRegion("<=", subtractAffine(region.from, start)) !== true ||
                    remaining.decideRegion(">=", subtractAffine(region.to, start)) !== true
                ) {
                    continue;
                }

                const finishes =
                    remaining.decideRegion("<=", subtractAffine(target.to, region.to)) === true;
                const end = finishes ? target.to : region.to;

                if (!remaining.boundsHold(target, region, start, end)) {
                    continue;
                }

                if (finishes) {
                    return true;
                }

                advanced = addAffine(region.to, constantAffine(1));
                break;
            }

            if (advanced == null) {
                return false;
            }

            start = advanced;
        }

        return false;
    }

    /**
     * Las cotas de `region` son al menos tan estrechas como las de `target`
     * en `[from, to]`. Las cotas son afines en el índice, así que basta con
     * comprobar los extremos.
     */
    boundsHold(target, region, from, to) {
        const holds = (outer, inner, sign) => {
            if (outer == null) {
                return true;
            }

            if (inner == null) {
                return false;
            }

            const difference = scaleAffine(
                subtractAffine(outer, inner),
                sign
            );

            return [from, to].every(point =>
                this.decideRegion(">=", substituteIndex(difference, point)) === true
            );
        };

        return (
            holds(target.high, region.high, 1) &&
            holds(target.low, region.low, -1)
        );
    }
}

const EMPTY = new FactContext();

/**
 * Hechos implicados por todos los contextos alcanzables (unión de ramas).
 */
export function joinContexts(contexts, measures = NO_MEASURES) {
    return joinReachable(contexts, measures).minimized();
}

function joinReachable(contexts, measures) {
    const reachable = contexts.filter(context => !context.unreachable);

    if (reachable.length === 0) {
        return FactContext.unreachable(contexts[0]?.measures ?? measures);
    }

    if (reachable.length === 1) {
        return reachable[0];
    }

    const candidates = [];
    const seen = new Set();

    for (const context of reachable) {
        for (const fact of context.facts()) {
            const key = factKey(fact);

            if (!seen.has(key)) {
                seen.add(key);
                candidates.push(fact);
            }
        }
    }

    const common = FactContext.fromFacts(
        candidates.filter(fact =>
            reachable.every(context => context.entails(fact))
        ),
        reachable[0].measures
    );
    return retainRelations(common, Octagon.join(reachable.map(namedClosure)));
}

/**
 * Deja cada definición en símbolos sin definición. Las que no se resuelven
 * (ciclos) se descartan.
 */
function resolveDefinitions(definitions) {
    let current = new Map(definitions);

    for (let round = 0; round <= definitions.size; round++) {
        let changed = false;
        const next = new Map();

        for (const [name, value] of current) {
            const substituted = substituteAffine(value, current);

            if (affineKey(substituted) !== affineKey(value)) {
                changed = true;
            }

            next.set(name, substituted);
        }

        current = next;

        if (!changed) {
            break;
        }
    }

    return new Map(
        [...current].filter(([name, value]) =>
            !(name in value.coefficients) &&
            Object.keys(value.coefficients).every(symbol =>
                !current.has(symbol)
            )
        )
    );
}

/**
 * La escritura `A[e] = v` puede alargar `A`: el runtime agranda un arreglo
 * al escribir en `A[Longitud(A)]` o más allá. Sólo se descarta si el contexto
 * demuestra `e < Longitud(A)`. Un índice negativo no cambia la longitud, así que
 * basta la cota superior. Las escrituras en una fila (`A[i][j]`) no cambian
 * la longitud de `A`.
 */
export function mayGrowArray(context, target, receiver = null) {
    const name = receiver ?? target?.identifier?.name;

    if (
        target?.type !== NodeTypes.ACCESS ||
        name == null ||
        context.unreachable
    ) {
        return false;
    }

    if (receiver == null && (target.indexes?.length ?? 0) !== 1) {
        return false;
    }

    const index = context.affineOf(target.indexes.at(-1));

    // El cierre encadena índices; profundidad 2 conserva el respaldo afín.
    return index == null ||
        context.decide(
            "<",
            subtractAffine(index, symbolAffine(lengthSymbol(name))),
            context.measures,
            2
        ) !== true;
}
