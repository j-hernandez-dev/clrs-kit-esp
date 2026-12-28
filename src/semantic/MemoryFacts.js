/** Cómo tiene una variable su bloque. */
export const Ownership = Object.freeze({
    MANUAL: "manual", OWNED: "owned", SHARED: "shared", READ_LOAN: "read-loan", WRITE_LOAN: "write-loan", WEAK: "weak"
});

/** Por qué una variable ya no sirve. */
export const EndCause = Object.freeze({ MOVED: "moved", RELEASED: "released", LEFT: "left", RESIZED: "resized", LOAN: "loan" });

/**
 * Lo que se sabe con seguridad de un valor en un punto del programa.
 *
 * @typedef {{
 *   type: any, count: number|null, ownership: string|null, site: any, owner: any,
 *   isNull: boolean, isNullable: boolean,
 *   ended: { cause: string, location: any, isCertain: boolean }|null
 * }} MemoryFact
 * `type`: qué guarda su bloque, el nombre de un tipo o el símbolo de una estructura, o null si no se
 * sabe. `count`: cuántos elementos, si es fijo. `site`: dónde nació el puntero: dos variables con el
 * mismo apuntan al mismo bloque. `owner`: de un préstamo, la variable que tiene el bloque, si se sabe
 * que es su dueña. `ended`: ya no sirve; `isCertain` es falso si pudo valer NULO al terminar.
 */

/** @type {Readonly<MemoryFact>} */
export const UNKNOWN = Object.freeze({
    type: null, count: null, ownership: null, site: null, owner: null, isNull: false, isNullable: true, ended: null
});
/** @type {Readonly<MemoryFact>} */
export const NOTHING = Object.freeze({ ...UNKNOWN, isNull: true });

const KEPT = ["type", "count", "ownership", "site", "owner"];

/** Lo que vale para los dos. De NULO y de un puntero queda lo que se sabe del puntero. */
export function joinFacts(left, right) {
    if (left === right) { return left; }
    if (left.isNull !== right.isNull) {
        const known = left.isNull ? right : left;

        return known.ended === null ? { ...known, isNullable: true } : { ...UNKNOWN, type: known.type };
    }

    const joined = { ...UNKNOWN, isNull: left.isNull, isNullable: left.isNullable || right.isNullable };

    for (const key of KEPT) { joined[key] = left[key] === right[key] ? left[key] : null; }
    if (left.ended !== null && left.ended?.cause === right.ended?.cause) {
        joined.ended = { ...left.ended, isCertain: left.ended.isCertain && right.ended.isCertain };
    }

    return joined;
}

const areSame = (left, right) => left === right || (left.isNull === right.isNull && left.isNullable === right.isNullable &&
    KEPT.every(key => left[key] === right[key]) &&
    left.ended?.cause === right.ended?.cause && left.ended?.isCertain === right.ended?.isCertain);

/** Lo que se sabe de cada variable en un punto. De las que no están no se sabe nada. */
export class MemoryState {
    /** @type {Map<any, MemoryFact>} por su símbolo */
    #facts;
    /** Falso después de `retornar` o de `LanzarError`: lo que sigue no se ejecuta. */
    isReachable;

    constructor(facts = new Map(), isReachable = true) {
        this.#facts = facts;
        this.isReachable = isReachable;
    }

    get(symbol) {
        return this.#facts.get(symbol) ?? UNKNOWN;
    }

    set(symbol, fact) {
        this.#facts.set(symbol, fact);
    }

    copy() {
        return new MemoryState(new Map(this.#facts), this.isReachable);
    }

    /** Pasa a ser como otro. */
    replaceWith(other) {
        this.#facts = new Map(other.#facts);
        this.isReachable = other.isReachable;
    }

    /** Todas las variables que apuntan a ese bloque. */
    updateSite(site, change) {
        for (const [symbol, fact] of this.#facts) {
            if (fact.site === site) { this.#facts.set(symbol, change(fact)); }
        }
    }

    /** Lo que se sabe si se puede llegar aquí por cualquiera de los dos caminos. */
    static join(left, right) {
        if (!left.isReachable) { return right.copy(); }
        if (!right.isReachable) { return left.copy(); }

        const facts = new Map();

        // Una variable que sólo recibió un valor en uno de los caminos no se puede usar después.
        for (const [symbol, fact] of left.#facts) {
            if (right.#facts.has(symbol)) { facts.set(symbol, joinFacts(fact, right.#facts.get(symbol))); }
        }

        return new MemoryState(facts);
    }

    equals(other) {
        return this.isReachable === other.isReachable && this.#facts.size === other.#facts.size &&
            [...this.#facts].every(([symbol, fact]) => other.#facts.has(symbol) && areSame(fact, other.#facts.get(symbol)));
    }
}
