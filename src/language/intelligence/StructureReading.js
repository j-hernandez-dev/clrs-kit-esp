import {
    And, Assignment, Comma, Divide, Dot, Downto, Equal, GreaterOrEqual, GreaterThan, Identifier, LBracket, LessOrEqual, LessThan, LParen,
    Minus, Mod, Multiply, Not, NotEqual, Or, Plus, Power, RBracket, Return, RParen, To
} from "../../lexer/tokens/Index.js";
import { isLibraryType, libraryModuleOf, MemoryFunctionName as M, MemoryTypeName } from "../../standard-library/LibraryNames.js";
import { isAssignment, readCalls } from "./SourceStatements.js";

const RESERVES = new Set([M.RESERVE, M.RESERVE_ZEROED, M.RESERVE_ALIGNED, M.RESERVE_OWNED, M.RESERVE_SHARED]);
/** Las que devuelven el mismo puntero que reciben, u otro a lo mismo. */
const SAME_POINTER = new Set([M.TRANSFER, M.CLONE, M.LEND, M.LEND_MUTABLE, M.SHARE, M.WEAKEN, M.RESIZE, M.ADDRESS]);
const OPENINGS = new Map([[LParen, RParen], [LBracket, RBracket]]);
const CLOSINGS = new Map([[RParen, LParen], [RBracket, LBracket]]);
/** Lo que da un número o un valor lógico, y nunca un puntero. */
const CALCULATIONS = new Set([Equal, NotEqual, LessThan, LessOrEqual, GreaterThan, GreaterOrEqual, Multiply, Divide, Mod, Power]);
const UNKNOWN = Symbol("no se sabe");

/**
 * A qué estructuras puede apuntar lo que se escribe, según lo que se guarda en cada variable,
 * en cada campo y en cada parámetro, y lo que devuelve cada función. No sigue el orden en que
 * ocurre: ver `MemoryFlow`. Responde también con errores en el programa, que es como está
 * mientras se escribe.
 *
 * @typedef {import("./SourceReading.js").SourceReading} SourceReading
 * @typedef {{ reading: SourceReading, tokens: readonly import("chevrotain").IToken[] }} Written un trozo del texto
 */
export class StructureReading {
    /** Lo que se guarda en cada sitio, por el símbolo que lo declara o, si es un campo, por `.nombre`. */
    #sources = new Map();
    #known = new Map();

    /** @param {readonly SourceReading[]} readings la del documento y las de lo que incluye */
    constructor(readings) {
        this.readings = readings;
        for (const reading of readings) { this.#collect(reading); }
    }

    /**
     * Las estructuras de lo que va delante de un punto.
     *
     * @param {SourceReading} reading
     * @param {import("chevrotain").IToken} dot
     * @returns {{ tokens: Set<any>, isComplete: boolean }} el símbolo que declara cada una.
     * `isComplete`: no puede ser ninguna otra
     */
    before(reading, dot) {
        const { tokens } = reading.statementOf(dot);

        return this.#resolve({ reading, tokens: expressionBefore(tokens, tokens.indexOf(dot)) });
    }

    /** Todo lo que se guarda en algún sitio. */
    #collect(reading) {
        for (const { tokens, target, declares, scope } of reading.statements) {
            const assigned = target?.name.token ?? null;

            if (tokens[0].tokenType === Return) {
                this.#add(scope.region.owner?.token, reading, tokens.slice(1));
            } else if (assigned !== null) {
                const start = tokens.findIndex(({ tokenType }) => tokenType === Assignment) + 1;
                const end = isAssignment(tokens) ? -1 : tokens.findIndex(({ tokenType }) => tokenType === To || tokenType === Downto);

                this.#add(assigned, reading, tokens.slice(start, end === -1 ? undefined : end));
            } else if (declares == null) {
                const position = findOutside(tokens, new Set([Assignment]));

                if (position > 1 && tokens[position - 2].tokenType === Dot) {
                    this.#add(`.${tokens[position - 1].image}`, reading, tokens.slice(position + 1));
                }
            }

            if (declares == null) { this.#collectCalls(reading, tokens); }
        }
    }

    /** Lo que recibe cada parámetro. */
    #collectCalls(reading, tokens) {
        const { calls } = readCalls(tokens);
        const called = new Set(calls.map(({ callee }) => callee));

        for (const { callee, arguments: starts } of calls) {
            const functions = this.#functionsCalled(reading, callee);
            const values = splitArguments(tokens, tokens.indexOf(callee) + 1);

            for (const { parameterNames } of functions) {
                // `este` no está entre los argumentos.
                parameterNames.filter(({ isReceiver = false }) => !isReceiver).forEach((name, index) => {
                    // Lo que falta es NULO.
                    if (index < starts.length) { this.#add(name.token, reading, values[index]); }
                });
            }
        }

        // Una función que se guarda o se pasa a otra: no se sabe con qué se la llama.
        for (const token of tokens) {
            const name = token.tokenType === Identifier && !called.has(token) && !reading.isMemberName(token) ? this.#find(reading, token) : null;

            for (const parameter of name?.parameterNames ?? []) { this.#add(parameter.token, null, null); }
        }
    }

    #functionsCalled(reading, callee) {
        if (reading.isMemberName(callee)) {
            return this.#structures.flatMap(({ methods }) => methods).filter(({ name }) => name === callee.image);
        }

        const name = this.#find(reading, callee);

        return name?.parameterNames === undefined ? [] : [name];
    }

    /** Un nombre del programa. Un archivo incluido se leyó solo: lo que él incluye está en otra lectura. */
    #find(reading, token) {
        return reading.find(token) ??
            this.readings.flatMap(({ globals }) => globals).find(({ name }) => name === token.image && libraryModuleOf(name) === null) ?? null;
    }

    get #structures() {
        return this.readings.flatMap(({ structures }) => structures);
    }

    #add(key, reading, tokens) {
        if (key != null) { this.#sources.set(key, [...this.#sources.get(key) ?? [], reading === null ? UNKNOWN : { reading, tokens }]); }
    }

    /** Reúne lo que puede llegar hasta un trozo del texto, siguiendo de dónde sale cada cosa. */
    #resolve(written) {
        const found = { tokens: new Set(), isComplete: true };
        const seen = new Set();
        const pending = this.#read(written);

        for (const item of pending) {
            if (item === UNKNOWN) {
                found.isComplete = false;
            } else if (item.structure !== undefined) {
                found.tokens.add(item.structure);
            } else if (!seen.has(item.key)) {
                const sources = this.#sources.get(item.key);

                seen.add(item.key);
                pending.push(...sources === undefined ? [UNKNOWN] : this.#readSources(item.key, sources));
            }
        }

        return found;
    }

    #readSources(key, sources) {
        if (!this.#known.has(key)) {
            this.#known.set(key, sources.flatMap(source => source === UNKNOWN ? [UNKNOWN] : this.#read(source)));
        }

        return this.#known.get(key);
    }

    /**
     * De dónde sale el valor de una expresión: estructuras, otros sitios o `UNKNOWN`. Nada, si no
     * es un puntero.
     *
     * @param {Written} written
     * @returns {any[]}
     */
    #read({ reading, tokens }) {
        const inner = withoutGroup(tokens);
        const [first] = inner;
        const read = part => this.#read({ reading, tokens: part });

        if (first === undefined) { return []; }

        const choice = findOutside(inner, new Set([Or, And]));

        if (choice !== -1) { return [...read(inner.slice(0, choice)), ...read(inner.slice(choice + 1))]; }
        if (first.tokenType === Not) { return []; }
        // `*p`, si apunta a estructuras, es una de ellas.
        if (first.tokenType === Multiply) { return read(inner.slice(1)); }
        if (findOutside(inner, CALCULATIONS) !== -1) { return []; }

        const sum = findOutside(inner, new Set([Plus, Minus]));

        if (sum !== -1) { return sum === 0 ? [] : [...read(inner.slice(0, sum)), ...read(inner.slice(sum + 1))]; }
        // Lo que guarda un arreglo no se sigue.
        if (first.tokenType === LBracket) { return [UNKNOWN]; }

        return first.tokenType === Identifier || first.tokenType === LParen ? this.#readChain(reading, inner) : [];
    }

    /** `nombre`, `F(x)` o `(…)` con lo que se selecciona después: manda lo último. */
    #readChain(reading, tokens) {
        const isGroup = tokens[0].tokenType === LParen;
        let index = isGroup ? closingOf(tokens, 0) : 0;
        let sources = isGroup ? this.#read({ reading, tokens: tokens.slice(1, index) }) : null;

        if (sources === null) {
            const isCall = tokens[1]?.tokenType === LParen;

            sources = isCall ? this.#readCall(reading, tokens) : this.#readName(reading, tokens[0]);
            index = isCall ? closingOf(tokens, 1) : 0;
        }

        for (index += 1; index < tokens.length; index += 1) {
            const { tokenType } = tokens[index];

            if (tokenType === LBracket) {
                index = closingOf(tokens, index);
            } else if (tokenType === Dot) {
                const member = tokens[index + 1];

                // Todavía se está escribiendo.
                if (member?.tokenType !== Identifier) { return []; }

                const isCall = tokens[index + 2]?.tokenType === LParen;

                sources = isCall ? this.#functionsCalled(reading, member).map(({ token }) => ({ key: token })) : this.#readField(member.image);
                index = isCall ? closingOf(tokens, index + 2) : index + 1;
            } else {
                return [UNKNOWN];
            }
        }

        return sources;
    }

    #readName(reading, token) {
        const name = this.#find(reading, token);

        if (name === null) { return isLibraryType(token.image) ? [] : [UNKNOWN]; }
        if (name.isReceiver) { return name.owner.owner.token === undefined ? [UNKNOWN] : [{ structure: name.owner.owner.token }]; }

        // `Nodo.clave`, en `Desplazamiento`.
        if (name.fields !== undefined) { return [{ structure: name.token }]; }

        return name.parameterNames !== undefined ? [] : [{ key: name.token }];
    }

    /** Un campo que no guarda punteros no lleva a ninguna estructura. */
    #readField(name) {
        const fields = this.#structures.flatMap(({ fields: all }) => all).filter(field => field.name === name);

        return fields.length > 0 && fields.every(({ valueType }) => valueType !== MemoryTypeName.POINTER) ? [] : [{ key: `.${name}` }];
    }

    #readCall(reading, tokens) {
        const [callee] = tokens;
        const name = this.#find(reading, callee);

        if (name !== null) { return name.parameterNames === undefined ? [UNKNOWN] : [{ key: name.token }]; }

        const [first = []] = splitArguments(tokens, 1);

        if (RESERVES.has(callee.image)) {
            const type = first.length === 1 ? this.#find(reading, first[0]) : null;

            // Lo que hay en un bloque de punteros no se sigue.
            return type?.fields !== undefined ? [{ structure: type.token }] : first[0]?.image === MemoryTypeName.POINTER ? [UNKNOWN] : [];
        }
        if (SAME_POINTER.has(callee.image)) { return this.#read({ reading, tokens: first }); }

        return libraryModuleOf(callee.image) === null ? [UNKNOWN] : [];
    }
}

/** La posición del primer símbolo de esas clases que no está dentro de `()` ni de `[]`, o -1. */
function findOutside(tokens, types) {
    for (let index = 0; index < tokens.length; index += 1) {
        if (types.has(tokens[index].tokenType)) { return index; }
        if (OPENINGS.has(tokens[index].tokenType)) { index = closingOf(tokens, index); }
    }

    return -1;
}

/** Dónde se cierra una apertura; si no se cierra, el final. */
function closingOf(tokens, start) {
    let depth = 0;

    for (let index = start; index < tokens.length; index += 1) {
        const { tokenType } = tokens[index];

        depth += OPENINGS.has(tokenType) ? 1 : CLOSINGS.has(tokenType) ? -1 : 0;
        if (depth === 0) { return index; }
    }

    return tokens.length;
}

/** Los argumentos de la llamada cuyo paréntesis está en `opening`. */
function splitArguments(tokens, opening) {
    const parts = [];

    for (let rest = tokens.slice(opening + 1, closingOf(tokens, opening)); rest.length > 0;) {
        const comma = findOutside(rest, new Set([Comma]));

        parts.push(comma === -1 ? rest : rest.slice(0, comma));
        rest = comma === -1 ? [] : rest.slice(comma + 1);
    }

    return parts;
}

function withoutGroup(tokens) {
    return tokens[0]?.tokenType === LParen && closingOf(tokens, 0) === tokens.length - 1 ? withoutGroup(tokens.slice(1, -1)) : tokens;
}

/** Lo que se selecciona con el punto de `dot`: desde ahí hacia atrás. */
function expressionBefore(tokens, dot) {
    let begin = dot;

    do {
        let name = begin - 1;

        while (CLOSINGS.has(tokens[name]?.tokenType)) { name = openingOf(tokens, name) - 1; }
        // Un paréntesis sin nombre delante es un grupo, y ahí empieza.
        if (tokens[name]?.tokenType !== Identifier) { return tokens.slice(name + 1, dot); }
        begin = tokens[name - 1]?.tokenType === Dot ? name - 1 : name;
    } while (tokens[begin].tokenType === Dot);

    return tokens.slice(begin, dot);
}

/** Dónde se abre lo que se cierra en `end`; si no se abre, el comienzo. */
function openingOf(tokens, end) {
    let depth = 0;

    for (let index = end; index >= 0; index -= 1) {
        const { tokenType } = tokens[index];

        depth += CLOSINGS.has(tokenType) ? 1 : OPENINGS.has(tokenType) ? -1 : 0;
        if (depth === 0) { return index; }
    }

    return 0;
}
