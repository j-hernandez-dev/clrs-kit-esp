import { createRandom, pick } from "./RandomPrograms.js";

/**
 * Programas al azar con toda clase de formato: comentarios de línea y de bloque en
 * cualquier sitio, líneas en blanco, expresiones de varias líneas, tabuladores,
 * CRLF y archivos sin salto final. Son sintácticamente válidos, pero no pretenden
 * ejecutarse. Cada comentario lleva un número, para saber si se pierde alguno.
 */

// Una empieza por una palabra del lenguaje, para que nadie la busque sin cuidado.
const VARIABLES = ["x", "dato", "total", "n", "pasos"];
const STEPS = [" paso 2", " paso pasos", " paso (n)"];
const STRINGS = ["\"hola\"", "\"a // b\"", "\"/* c */\"", "\"dijo \\\"si\\\"\"", "\"a, b\"", "\"\""];
const NUMBERS = ["1", "2", "7", "0", "3.5", "1.50", "0.10", "1e3", "2.5e-3", "12345678901234567890"];
const OPERATORS = ["+", "-", "*", "/", "%", "^"];
const STRUCTURES = {
    Nodo: ["clave: Entero32", "siguiente: Puntero", "y: Real64"],
    Punto: ["x: Entero8", "nombre: Caracter"]
};
const METHODS = ["Nodo.Ver", "Nodo.Sumar", "Punto.Mover"];
/** Lo que lleva a la memoria: se lee y también se cambia. */
const PLACES = ["*x", "*(dato + 1)", "x.clave", "x.siguiente.clave", "A[1].clave", "dato.siguiente[n]", "este.clave", "(*x).clave"];
const MAXIMUM_NESTING = 5;

/**
 * @param {number} seed
 * @param {{ hasInnerFunctions?: boolean, hasStructures?: boolean }} [options] funciones declaradas dentro de otras, y
 * estructuras con sus métodos
 */
export function createFormattedProgram(seed, options = {}) {
    return new FormattedProgram(createRandom(seed), options).write();
}

class FormattedProgram {
    #lines = [];
    #notes = 0;
    #remaining = 14;

    constructor(random, { hasInnerFunctions = false, hasStructures = false }) {
        this.random = random;
        this.hasInnerFunctions = hasInnerFunctions;
        this.hasStructures = hasStructures;
        this.unit = this.#pick(["    ", "    ", "  ", "\t"]);
        this.eol = this.#chance(0.35) ? "\r\n" : "\n";
        // Cuánto se comenta: nada, algo o mucho.
        this.noise = this.#pick([0, 0.12, 0.3]);
        this.functions = ["F", "G", "Medir"].slice(0, this.#below(3));
    }

    write() {
        const declared = [...this.functions];

        if (this.#chance(0.6)) { declared.splice(this.#below(declared.length + 1), 0, "Principal"); }

        const hasGlobals = declared.length === 0 || this.#chance(0.35);

        if (this.#chance(this.noise)) { this.#push(`// ${this.#note()}`); }
        if (this.#chance(0.35)) { this.#push("incluir \"clrs.lib.std\"", ...(this.#chance(0.7) ? [""] : [])); }
        if (this.hasStructures) { this.#mixStructures(declared); }
        if (hasGlobals && this.#chance(0.6)) { this.#block(0, false); }

        for (const name of declared) {
            if (Object.hasOwn(STRUCTURES, name)) { this.#declareStructure(name); } else { this.#declare(name); }
            if (hasGlobals && this.#chance(0.3)) { this.#block(0, false, 2); }
        }

        if (hasGlobals && (this.#chance(0.5) || this.#lines.length === 0)) { this.#block(0, false); }
        if (this.#chance(this.noise)) { this.#push(`// ${this.#note()}`); }

        return this.#lines.join(this.eol) + (this.#chance(0.75) ? this.eol : "");
    }

    #chance(probability) { return this.random() < probability; }
    #below(limit) { return Math.floor(this.random() * limit); }
    #pick(items) { return pick(this.random, items); }
    #note() { return `nota ${this.#notes += 1}`; }
    #push(...lines) { this.#lines.push(...lines); }

    /** Una línea, quizá con un comentario detrás. */
    #emit(depth, text) {
        const kind = this.#chance(this.noise) ? this.random() : 1;
        const line = this.unit.repeat(depth) + (this.#chance(0.12) ? text.replace(" = ", "=") : text);

        if (kind < 0.6) { this.#push(`${line}  // ${this.#note()}`); }
        else if (kind < 0.8) { this.#push(`${line} /* ${this.#note()} */`); }
        else if (kind < 1) { this.#push(`${line}  /* ${this.#note()}`, `${this.#pick(["", this.unit])}sigue */`); }
        else { this.#push(line); }
    }

    /** Lo que puede haber antes de una instrucción. */
    #separate(depth) {
        if (this.#chance(this.noise)) { this.#push(""); }
        if (!this.#chance(this.noise)) { return; }

        const kind = this.random();
        const margin = this.#chance(0.8) ? this.unit.repeat(depth) : this.#pick(["", this.unit.repeat(depth + 1)]);

        if (kind < 0.55) { this.#push(`${margin}// ${this.#note()}`); }
        else if (kind < 0.8) { this.#push(`${margin}/* ${this.#note()} */`); }
        else { this.#push(`${margin}/* ${this.#note()}`, `${margin}   sigue`, `${margin}*/`); }
        if (this.#chance(0.15)) { this.#push(""); }
    }

    /** Van en cualquier orden, entre las funciones. */
    #mixStructures(declared) {
        this.#emit(0, "incluir \"clrs.lib.mem\"");
        for (const name of ["Nodo", ...this.#chance(0.5) ? ["Punto"] : [], ...METHODS.filter(() => this.#chance(0.5))]) {
            declared.splice(this.#below(declared.length + 1), 0, name);
        }
    }

    #declareStructure(name) {
        if (this.#lines.length > 0 && this.#chance(0.7)) { this.#push(""); }
        this.#separate(0);
        this.#emit(0, name);
        for (const field of STRUCTURES[name].slice(0, 1 + this.#below(STRUCTURES[name].length))) {
            this.#separate(1);
            this.#emit(1, field);
        }
    }

    #declare(name) {
        if (this.#lines.length > 0 && this.#chance(0.7)) { this.#push(""); }
        if (this.#chance(this.noise)) { this.#push(`/* ${this.#note()}`, `   #implementa ${name}`, "*/"); }

        const parameters = name === "Principal" ? "" : this.#pick(["", "a", "a, B[]", "M[][], n"]);

        if (parameters.includes(",") && this.#chance(0.3)) {
            // El encabezado también puede ocupar varias líneas.
            const [first, second] = parameters.split(", ");

            this.#push(`${name}(${first},`);
            this.#emit(1, `${second})`);
        } else {
            this.#emit(0, `${name}(${parameters})`);
        }

        this.#remaining = Math.max(this.#remaining, 4);
        this.#block(1, true, 4);
        if (this.#chance(0.5)) { this.#emit(1, `retornar ${this.#expression(1)}`); }
    }

    /** Entre una y `maximum` instrucciones; nunca queda vacío. */
    #block(depth, isInside, maximum = 3) {
        const count = 1 + this.#below(maximum);

        for (let index = 0; index < count && (index === 0 || this.#remaining > 0); index += 1) {
            this.#remaining -= 1;
            this.#separate(depth);
            this.#statement(depth, isInside);
        }
    }

    #statement(depth, isInside) {
        if (this.hasStructures && this.#chance(0.3)) {
            const text = this.#pick([`${this.#pick(PLACES)} = ${this.#expression(1)}`, `x.Ver(${this.#expression(0)})`, `leer ${this.#pick(PLACES)}, n`, "A[2].Mover()"]);

            return this.#emit(depth, text);
        }

        const kind = this.#remaining > 0 && depth < MAXIMUM_NESTING ? this.random() : this.random() * 0.55;
        const call = this.functions.length > 0 ? this.#pick(this.functions) : "Externa";

        if (kind < 0.22) { this.#emit(depth, `${this.#pick([...VARIABLES, "A[1]", "A[n][2]"])} = ${this.#expression(2)}`); }
        else if (kind < 0.29) { this.#spread(depth, `${this.#pick(VARIABLES)} = [`, "]"); }
        else if (kind < 0.32) { this.#spread(depth, `${call}(`, ")"); }
        else if (kind < 0.38) { this.#emit(depth, `leer ${this.#pick(["x", "x, n", "x, A[2]"])}`); }
        else if (kind < 0.48) { this.#emit(depth, `escribir ${this.#expression(2)}${this.#chance(0.3) ? `, ${this.#expression(1)}` : ""}`); }
        else if (kind < 0.55) { this.#emit(depth, `${call}(${this.#chance(0.6) ? this.#expression(1) : ""})`); }
        else if (kind < 0.72) { this.#conditional(depth, isInside); }
        else if (kind < 0.8) { this.#nest(depth, `mientras ${this.#condition()}`, isInside); }
        else if (kind < 0.92) { this.#loop(depth, isInside); }
        else if (kind < 0.96 && this.hasInnerFunctions) { this.#nest(depth, `${this.#pick(["G", "Interna"])}(${this.#pick(["", "a"])})`, true); }
        else { this.#emit(depth, isInside ? `retornar ${this.#expression(2)}` : `x = ${this.#expression(1)}`); }
    }

    #nest(depth, header, isInside, maximum) {
        this.#emit(depth, header);
        this.#block(depth + 1, isInside, maximum);
    }

    #conditional(depth, isInside) {
        this.#nest(depth, `si ${this.#condition()}`, isInside);
        if (this.#chance(0.4)) { this.#nest(depth, `sino si ${this.#condition()}`, isInside, 2); }
        if (this.#chance(0.45)) { this.#nest(depth, "sino", isInside, 2); }
    }

    #loop(depth, isInside) {
        const limit = `${this.#pick(["hasta", "bajahasta"])} ${this.#expression(1)}`;

        this.#nest(depth, `para ${this.#pick(["i", "j"])} = ${this.#expression(0)} ${limit}${this.#chance(0.25) ? this.#pick(STEPS) : ""}`, isInside);
    }

    /** Una lista en varias líneas, con el cierre en su propia línea o al final. */
    #spread(depth, open, close) {
        const items = Array.from({ length: 2 + this.#below(2) }, () => this.#expression(1));
        const margin = this.unit.repeat(depth);

        if (this.#chance(0.5)) {
            this.#push(margin + open);
            items.forEach((item, index) => this.#emit(depth + 1, index < items.length - 1 ? `${item},` : item));
            this.#emit(depth, close);
        } else {
            this.#push(`${margin}${open}${items[0]},`, ...items.slice(1, -1).map(item => `          ${item},`), `          ${items.at(-1)}${close}`);
        }
    }

    #condition() {
        return `${this.#chance(0.15) ? "no " : ""}${this.#pick(VARIABLES)} ${this.#pick(["<", "==", ">="])} ${this.#expression(0)}` +
            (this.#chance(0.25) ? ` ${this.#pick(["y", "o"])} ${this.#pick(VARIABLES)} > 1` : "");
    }

    #expression(depth) {
        if (this.hasStructures && this.#chance(0.15)) { return this.#pick([...PLACES, "x.Ver(1)", "Reservar(Nodo)"]); }

        const kind = this.random();
        const inner = () => this.#expression(depth - 1);

        if (depth > 0 && kind < 0.3) { return `${inner()} ${this.#pick(OPERATORS)} ${inner()}`; }
        if (depth > 0 && kind < 0.38) { return `(${inner()})`; }
        if (depth > 0 && kind < 0.44) { return `-${this.#pick(VARIABLES)}`; }
        if (depth > 0 && kind < 0.52) { return `[${Array.from({ length: this.#below(4) }, inner).join(", ")}]`; }
        if (depth > 0 && kind < 0.66) { return `A[${this.#pick(VARIABLES)}]`; }
        if (kind < 0.74) { return this.#pick(STRINGS); }
        if (kind < 0.78) { return this.#pick(["VERDAD", "FALSO", "NULO"]); }

        return this.#chance(0.6) ? this.#pick(VARIABLES) : this.#pick(NUMBERS);
    }
}
