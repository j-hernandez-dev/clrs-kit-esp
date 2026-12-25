/**
 * Programas CLRS al azar, con funciones dentro de funciones, bloques, ciclos y
 * nombres que se repiten a propósito. Prueban lo que depende del ámbito de cada
 * nombre. La misma semilla da siempre los mismos programas.
 */

const VARIABLES = ["a", "b", "c", "total", "dato", "i", "j", "n"];
const FUNCTIONS = ["F", "G", "Medir", "a", "Maximo"];
const MAXIMUM_STATEMENTS = 26;
const MAXIMUM_NESTING = 3;

/** Generador reproducible de números entre 0 y 1. */
export function createRandom(seed) {
    let state = seed >>> 0;

    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let value = Math.imul(state ^ (state >>> 15), state | 1);

        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

export const pick = (random, items) => items[Math.floor(random() * items.length)];

/**
 * @param {() => number} random
 * @returns {{ header: string[], lines: Array<{ depth: number, text: string }> }}
 */
export function createProgram(random) {
    return new ProgramGenerator(random).create();
}

/**
 * Los siguientes programas correctos. Unos pocos no lo son: leen una variable que
 * la misma función asigna después.
 *
 * @param {(sourceCode: string) => boolean} isValid
 */
export function* createValidPrograms(random, count, isValid) {
    for (let found = 0; found < count;) {
        const program = createProgram(random);

        if (isValid(programText(program))) {
            found += 1;
            yield program;
        }
    }
}

/** El texto de un programa; `indent` da la sangría de cada nivel. */
export function programText({ header, lines }, indent = depth => "    ".repeat(depth)) {
    return `${[...header, ...lines.map(({ depth, text }) => indent(depth) + text)].join("\n")}\n`;
}

class ProgramGenerator {
    #lines = [];
    #remaining = MAXIMUM_STATEMENTS;

    constructor(random) {
        this.random = random;
        this.usesLibrary = this.#chance(0.4);
    }

    create() {
        this.#block(new Scope(null, true), 0, 6);

        return { header: this.usesLibrary ? ["incluir \"clrs.lib.std\""] : [], lines: this.#lines };
    }

    #chance(probability) {
        return this.random() < probability;
    }

    #pick(items) {
        return pick(this.random, items);
    }

    #write(depth, text) {
        this.#lines.push({ depth, text });
    }

    /** Entre una y `maximum` instrucciones; nunca queda vacío. */
    #block(scope, depth, maximum = 3) {
        const start = this.#lines.length;
        const count = 1 + Math.floor(this.random() * maximum);

        for (let index = 0; index < count && this.#remaining > 0; index += 1) {
            this.#remaining -= 1;
            this.#statement(scope, depth);
        }

        if (this.#lines.length === start) {
            this.#write(depth, `escribir ${this.#expression(scope, 1)}`);
        }
    }

    #statement(scope, depth) {
        const kind = this.random();

        if (kind < 0.4) {
            this.#assignment(scope, depth);
        } else if (kind < 0.55) {
            this.#conditional(scope, depth);
        } else if (kind < 0.65) {
            this.#loop(scope, depth);
        } else if (kind < 0.8 && depth < MAXIMUM_NESTING) {
            this.#function(scope, depth);
        } else {
            this.#write(depth, `escribir ${this.#expression(scope, 2)}${this.#chance(0.2) ? ", \"a // no /* es */ comentario\"" : ""}`);
        }
    }

    #assignment(scope, depth) {
        const name = this.#pick(VARIABLES);
        const value = this.#expression(scope, 2);

        // Una función no lee una variable de fuera que también asigna.
        if (scope.hasFunction(name) || (!scope.owns(name) && new RegExp(`\\b${name}\\b`, "u").test(value))) {
            return;
        }

        this.#write(depth, `${name} = ${value}`);
        scope.assign(name);
    }

    #conditional(scope, depth) {
        this.#write(depth, `si ${this.#condition(scope)}`);
        this.#block(new Scope(scope), depth + 1);

        if (this.#chance(0.3)) {
            this.#write(depth, `sino si ${this.#condition(scope)}`);
            this.#block(new Scope(scope), depth + 1);
        }

        if (this.#chance(0.4)) {
            this.#write(depth, "sino");
            this.#block(new Scope(scope), depth + 1);
        }
    }

    #loop(scope, depth) {
        const name = this.#pick(["i", "j"]);

        if (scope.hasFunction(name)) {
            return;
        }

        const limit = this.#expression(scope, 0);
        const body = new Scope(scope);

        this.#write(depth, `para ${name} = 1 hasta ${/^[ij]$/u.test(limit) ? 3 : limit}${this.#chance(0.2) ? " paso 2" : ""}`);
        body.assign(name);
        this.#block(body, depth + 1);
    }

    #function(scope, depth) {
        const name = this.#pick(FUNCTIONS);

        if (scope.hasFunction(name) || scope.owns(name)) {
            return;
        }

        const parameters = [...new Set(Array.from({ length: Math.floor(this.random() * 3) }, () => this.#pick(VARIABLES)))]
            .filter(parameter => parameter !== name);
        const body = new Scope(scope, true, parameters);

        this.#write(depth, `${name}(${parameters.join(", ")})`);
        this.#block(body, depth + 1);
        this.#write(depth + 1, `retornar ${this.#expression(body, 1)}`);
        scope.functions.set(name, parameters.length);
    }

    #condition(scope) {
        const side = () => this.#expression(scope, 1);
        const comparison = `${this.#chance(0.2) ? "no " : ""}${side()} ${this.#pick([">", "<", "==", "!=", ">=", "<="])} ${side()}`;

        return this.#chance(0.2) ? `${comparison} ${this.#pick(["y", "o"])} ${side()} > 0` : comparison;
    }

    #expression(scope, depth) {
        const names = scope.readableVariables();
        const functions = scope.callableFunctions();
        const inner = () => this.#expression(scope, depth - 1);
        const kind = this.random();

        if (depth > 0 && kind < 0.3) {
            return `${inner()} ${this.#pick(["+", "-", "*", "%", "/"])} ${inner()}`;
        }

        if (depth > 0 && kind < 0.38) {
            return `(${inner()})`;
        }

        if (depth > 0 && kind < 0.44) {
            return `-${this.#pick(["1", "2", ...names])}`;
        }

        if (depth > 0 && kind < 0.54 && functions.length > 0) {
            const [name, count] = this.#pick(functions);

            return `${name}(${Array.from({ length: count }, inner).join(", ")})`;
        }

        if (depth > 0 && kind < 0.6 && this.usesLibrary) {
            return `Longitud([${inner()}])`;
        }

        return names.length > 0 && this.#chance(0.7) ? this.#pick(names) : String(1 + Math.floor(this.random() * 9));
    }
}

/** Lo que se puede usar en un bloque, según las reglas de ámbito del lenguaje. */
class Scope {
    functions = new Map();

    constructor(parent, isFunction = false, parameters = []) {
        this.parent = parent;
        this.isFunction = isFunction;
        this.variables = new Set(parameters);
    }

    /** Los bloques de la misma función, de dentro hacia fuera. */
    * #region() {
        for (let scope = this; scope != null; scope = scope.isFunction ? null : scope.parent) {
            yield scope;
        }
    }

    owns(name) {
        return this.#region().some(({ variables }) => variables.has(name));
    }

    hasFunction(name) {
        return this.#region().some(({ functions }) => functions.has(name));
    }

    assign(name) {
        if (!this.owns(name)) {
            this.variables.add(name);
        }
    }

    readableVariables() {
        return this.#readable().filter(([, count]) => count == null).map(([name]) => name);
    }

    callableFunctions() {
        return this.#readable().filter(([, count]) => count != null);
    }

    /** Cada nombre visible con su número de parámetros, o null si es una variable. */
    #readable() {
        const names = new Map();

        for (let scope = this; scope != null; scope = scope.parent) {
            for (const [name, count] of [...scope.functions, ...[...scope.variables].map(variable => [variable, null])]) {
                if (!names.has(name)) {
                    names.set(name, count);
                }
            }
        }

        return [...names];
    }
}
