import { nameTable } from "../algebra/NameTable.js";

/**
 * Octágonos sobre escalares numéricos: ±x ±y ≥ c (o > c).
 * Cada par de filas representa +x, -x. La celda [i,j] acota por debajo
 * v[i] - v[j]; su espejo [j^1,i^1] representa la misma desigualdad.
 * Una celda ausente no aporta información. El cierre no usa hipótesis
 * asintóticas ni redondea una desigualdad estricta al entero siguiente.
 */
const MAX_SYMBOLS = 16;
const MAX_FACTS = 128;

// Rejilla diádica: sólo operamos con sumas y mitades representables.
// Si un resultado sale del presupuesto se omite, nunca se redondea.
const representable = value => Number.isSafeInteger(value * 65536);
const zero = Object.freeze({ value: 0, strict: false });
const stronger = (a, b) => a != null && (b == null ||
    a.value > b.value || (a.value === b.value && a.strict && !b.strict));
const impossible = bound => stronger(bound, zero);
const sameBound = (a, b) => a === b ||
    a != null && b != null && a.value === b.value && a.strict === b.strict;

function sum(a, b, divisor = 1) {
    const value = (a.value + b.value) / divisor;
    return representable(a.value + b.value) && representable(value)
        ? { value, strict: a.strict || b.strict }
        : null;
}

function shape(affine) {
    if (!affine || !representable(affine.constant)) return null;
    const terms = Object.entries(affine.coefficients);
    if (terms.length !== 1 && terms.length !== 2) return null;
    const scale = Math.abs(terms[0][1]);
    if (![1, 2].includes(scale) || terms.some(([, c]) => Math.abs(c) !== scale)) return null;
    const [x, a] = terms[0];
    const [y, b] = terms[1] ?? terms[0];
    // Una cota unaria se expresa como (+x) - (-x) ≥ 2c.
    const factor = (terms.length === 1 ? 2 : 1) / scale;
    const value = -affine.constant * factor;
    return representable(value) ? { x, y, a, b, factor, value } : null;
}

function close(rows) {
    const size = rows.length;
    for (let k = 0; k < size; ++k) {
        for (let i = 0; i < size; ++i) {
            const left = rows[i][k];
            if (!left || i === k) continue;
            for (let j = 0; j < size; ++j) {
                const right = rows[k][j];
                if (!right || j === k) continue;
                const bound = sum(left, right);
                if (stronger(bound, rows[i][j])) {
                    if (i === j) return false;
                    rows[i][j] = bound;
                }
            }
        }
    }
    // Cierre fuerte: de 2x ≥ a y -2y ≥ b se sigue x-y ≥ (a+b)/2.
    for (let i = 0; i < size; ++i) {
        const left = rows[i][i ^ 1];
        if (!left) continue;
        for (let j = 0; j < size; ++j) {
            const right = rows[j ^ 1][j];
            if (!right) continue;
            const bound = sum(left, right, 2);
            if (stronger(bound, rows[i][j])) {
                if (i === j) return false;
                rows[i][j] = bound;
            }
        }
    }
    return true;
}

function matrix(size) {
    return Array.from({ length: size }, (_, i) => {
        const row = Array(size).fill(null);
        row[i] = zero;
        return row;
    });
}

export class Octagon {
    #rows;
    #names;

    constructor(names, rows, bottom = false) {
        this.#names = names;
        this.#rows = rows;
        this.bottom = bottom;
        Object.freeze(this);
    }

    static empty() {
        return TOP;
    }

    static from(facts) {
        return TOP.extend(facts);
    }

    extend(facts) {
        if (this.bottom || facts.length > MAX_FACTS) return this;
        const names = [...this.#names];
        const edges = [];
        for (const { affine, strict } of facts) {
            const term = shape(affine);
            if (!term) continue;
            for (const name of [term.x, term.y]) {
                if (!names.includes(name)) names.push(name);
            }
            if (names.length > MAX_SYMBOLS) return this;
            const i = 2 * names.indexOf(term.x) + Number(term.a < 0);
            const j = 2 * names.indexOf(term.y) + Number(term.b > 0);
            const bound = { value: term.value, strict: Boolean(strict) };
            if (stronger(bound, this.#rows[i]?.[j])) edges.push({ i, j, bound });
        }
        if (!edges.length) return this;
        const rows = matrix(2 * names.length);
        this.#rows.forEach((row, i) => Object.assign(rows[i], row));
        for (const { i, j, bound } of edges) {
            if (stronger(bound, rows[i][j])) {
                rows[i][j] = rows[j ^ 1][i ^ 1] = bound;
            }
        }
        return close(rows) ? new Octagon(names, rows) : BOTTOM;
    }

    lowerBound(affine, negate = false) {
        if (!this.#names.length) return null;
        const term = shape(affine);
        if (!term) return null;
        const i = 2 * this.#names.indexOf(term.x) + Number(term.a < 0);
        const j = 2 * this.#names.indexOf(term.y) + Number(term.b > 0);
        const bound = negate ? this.#rows[j]?.[i] : this.#rows[i]?.[j];
        if (!bound) return null;
        const diff = bound.value + (negate ? term.value : -term.value);
        const value = diff / term.factor;
        return representable(diff) && representable(value) ? { value, strict: bound.strict } : null;
    }

    decide(operator, affine) {
        const lo = this.lowerBound(affine);
        const hi = this.lowerBound(affine, true);
        const positive = impossible(lo);
        const negative = impossible(hi);
        const ge = lo?.value >= 0;
        const le = hi?.value >= 0;
        switch (operator) {
            case ">": return positive ? true : le ? false : null;
            case ">=": return ge ? true : negative ? false : null;
            case "<": return negative ? true : ge ? false : null;
            case "<=": return le ? true : positive ? false : null;
            case "==": return positive || negative ? false : ge && le ? true : null;
            case "!=": return positive || negative ? true : ge && le ? false : null;
            default: return null;
        }
    }

    // El cierre precede a la proyección: olvidar y no pierde x < z
    // si se demostró usando x < y ≤ z.
    forget(names) {
        if (!this.#names.length) return this;
        const keep = this.#names.filter(name => !names.has(name));
        if (keep.length === this.#names.length) return this;
        return this.#project(keep);
    }

    #project(names) {
        if (!names.length) return TOP;
        const indices = names.flatMap(name => {
            const i = 2 * this.#names.indexOf(name);
            return [i, i + 1];
        });
        const rows = indices.map(i => indices.map(j => this.#rows[i][j]));
        return new Octagon(names, rows);
    }

    static join(states) {
        const live = states.filter(s => !s.bottom);
        if (!live.length) return BOTTOM;
        if (live.every(s => s === live[0])) return live[0];
        const names = live[0].#names.filter(name => live.every(s => s.#names.includes(name)));
        if (!names.length) return TOP;
        const rows = live[0].#project(names).#rows;
        // En cada celda conservar la cota más débil, incluida la ausencia.
        for (const state of live.slice(1)) {
            const other = state.#project(names).#rows;
            for (let i = 0; i < rows.length; ++i) {
                for (let j = 0; j < rows.length; ++j) {
                    if (stronger(rows[i][j], other[i][j])) rows[i][j] = other[i][j];
                }
            }
        }
        return new Octagon(names, rows);
    }

    // Ensanchamiento en una cabecera ya visitada. Sólo retiene cotas
    // anteriores que el nuevo conjunto de entradas todavía implica. No
    // cerrar aquí: volver a introducir una cota descartada en cada vuelta
    // podría impedir la convergencia. Cada celda sólo puede debilitarse.
    widen(next) {
        if (this.bottom) return next;
        if (next.bottom || next === this) return this;
        const names = this.#names.filter(name => next.#names.includes(name));
        if (!names.length) return TOP;
        const rows = this.#project(names).#rows;
        const incoming = next.#project(names).#rows;
        for (let i = 0; i < rows.length; ++i) {
            for (let j = 0; j < rows.length; ++j) {
                if (stronger(rows[i][j], incoming[i][j])) rows[i][j] = null;
            }
        }
        return new Octagon(names, rows);
    }

    // x = ±x + c es invertible: cambiar el signo permuta las dos filas
    // y columnas de x y trasladar x desplaza sus cotas en ambos sentidos.
    shift(name, sign, constant) {
        const index = this.#names.indexOf(name);
        if (index < 0) return this;
        if (!representable(constant) || Math.abs(sign) !== 1) return this.forget(new Set([name]));
        const own = i => (i >> 1) === index;
        const source = i => own(i) && sign < 0 ? i ^ 1 : i;
        const delta = i => own(i) ? (i % 2 ? -constant : constant) : 0;
        const rows = this.#rows.map((row, i) => row.map((_, j) => {
            const bound = this.#rows[source(i)][source(j)];
            if (!bound || i === j) return bound;
            const adjusted = delta(i) - delta(j);
            return representable(adjusted) ? sum(bound, { value: adjusted, strict: false }) : null;
        }));
        return new Octagon(this.#names, rows);
    }

    *facts() {
        for (let i = 0; i < this.#rows.length; ++i) {
            for (let j = 0; j < this.#rows.length; ++j) {
                const bound = this.#rows[i][j];
                if (!bound || i === j || (i >> 1) > (j >> 1)) continue;
                const x = this.#names[i >> 1];
                const y = this.#names[j >> 1];
                const coefficients = nameTable();
                coefficients[x] = i % 2 ? -1 : 1;
                if (x !== y) coefficients[y] = j % 2 ? 1 : -1;
                const constant = -bound.value / (x === y ? 2 : 1);
                if (representable(constant)) {
                    yield { kind: "inequality", affine: { coefficients, constant }, strict: bound.strict };
                }
            }
        }
    }

    /** Si guarda las mismas cotas, con los nombres en el mismo orden. */
    equals(other) {
        return this === other || (
            this.bottom === other.bottom &&
            this.#names.length === other.#names.length &&
            this.#names.every((name, i) => name === other.#names[i]) &&
            this.#rows.every((row, i) => row.every((bound, j) => sameBound(bound, other.#rows[i][j])))
        );
    }
}

const TOP = new Octagon([], []);
const BOTTOM = new Octagon([], [], true);
