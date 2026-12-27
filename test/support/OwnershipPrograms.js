import { pick } from "./RandomPrograms.js";

/**
 * Programas al azar con bloques que tienen un dueño, y lo que deben escribir.
 *
 * El modelo no libera nada: un bloque existe mientras se llega a él desde alguna variable, como
 * en JavaScript. Si el programa libera de más o de menos, `MemoriaEnUso` no coincide.
 *
 * Cada instrucción se prueba antes en una copia del estado, para que casi todas sean correctas.
 */

const MAXIMUM_NESTING = 3;
/** Los pasos de `a.uno[1]`: el campo de un nodo o la posición de un bloque de punteros. */
const STEPS = [[".uno", "node", 0], [".dos", "node", 1], ["[0]", "pair", 0], ["[1]", "pair", 1]]
    .map(([text, kind, slot]) => ({ text, kind, slot }));

/** Por qué se detiene un programa, según el texto de su error. */
const FAILURES = [
    ["moved", /ya no tiene su bloque: se transfirió/u],
    ["released", /ya se liberó|bloque que se liberó/u],
    ["cycle", /dentro de sí mismo/u],
    ["choose", /sólo tiene un dueño/u],
    ["null", /vale NULO|recibió NULO/u]
];

class Failure extends Error {
    constructor(kind) {
        super(kind);
        this.kind = kind;
    }
}

const fail = kind => { throw new Failure(kind); };

export const describeFailure = message => FAILURES.find(([, pattern]) => pattern.test(message))?.[0] ?? message;

// El estado ------------------------------------------------------------------------------------------

/**
 * Las variables de cada bloque de código abierto. `pending`: lo que ya se evaluó y nadie guarda
 * todavía. `loose`: lo que dio una llamada y sólo se usa en esa instrucción.
 */
const createState = () => ({ globals: {}, frames: [], pending: [], loose: [], lost: [], output: [] });

/** `transfers`: cuántas variables lo han transferido. El puntero de cada una deja de servir. */
const createBlock = (kind, key, slots) => ({ kind, key, slots, isReleased: false, transfers: 0 });
const sizeOf = ({ kind, slots }) => kind === "node" ? 24 : slots.length * 8;

/** Un bloque y todo lo que posee, sin lo que ya se liberó. */
function* ownedBy(block) {
    if (block === null || block.isReleased) { return; }
    yield block;
    for (const inner of block.slots) { yield* ownedBy(inner); }
}

/** Los bloques que existen. */
function findBlocks({ globals, frames, pending, loose, lost }) {
    const variables = [globals, ...frames.flat()].flatMap(scope => Object.values(scope).map(({ value }) => value));

    return new Set([...variables, ...pending, ...loose, ...lost].flatMap(root => [...ownedBy(root)]));
}

const bytesInUse = state => [...findBlocks(state)].reduce((bytes, block) => bytes + sizeOf(block), 0);

const findVariable = ({ globals, frames }, name) => (frames.at(-1)?.findLast(scope => name in scope) ?? globals)[name];

/** Lo que hay en un sitio. Detrás de cada paso tiene que haber un bloque de esa clase. */
function read(state, { name, path }) {
    const variable = findVariable(state, name);

    if (variable.isMoved) { fail("moved"); }

    return path.reduce((block, step) => requireBlock(block, step).slots[step.slot], variable.value);
}

function requireBlock(block, { kind, slot }) {
    if (block === null) { fail("null"); }
    if (block.isReleased) { fail("released"); }
    if (block.kind !== kind || slot >= block.slots.length) { fail("kind"); }

    return block;
}

// Expresiones ----------------------------------------------------------------------------------------

const textOf = ({ name, path }) => name + path.map(({ text }) => text).join("");
const parentOf = ({ name, path }) => ({ name, path: path.slice(0, -1) });

const nothing = { text: "NULO", run: () => null };
/** Lo mismo, sin que el editor sepa que nunca hay nada. */
const maybeNothing = { ...nothing, text: "Transferir(vacio)" };

/** `kind`: la función del programa que crea un bloque de esa clase, ya sin nada dentro. */
const create = (kind, key) => ({
    text: kind === "node" ? `Nuevo(${key})` : "Par()",
    run: () => createBlock(kind, key, [null, null])
});

const transfer = place => ({
    text: `Transferir(${textOf(place)})`,
    run(state) {
        const value = read(state, place);

        if (value === null) { return null; }
        if (value.isReleased) { fail("released"); }
        if (place.path.length === 0) {
            Object.assign(findVariable(state, place.name), { value: null, isMoved: true });
            value.transfers += 1;
        } else {
            read(state, parentOf(place)).slots[place.path.at(-1).slot] = null;
        }

        return value;
    }
});

const clone = place => ({
    text: `Clonar(${textOf(place)})`,
    run(state) {
        const copy = block => {
            if (block === null) { return null; }
            if (block.isReleased) { fail("released"); }

            return createBlock(block.kind, block.key, block.slots.map(copy));
        };

        return copy(read(state, place));
    }
});

/** Un sitio sin más: sólo vale si no hay nada, porque un bloque no se copia así. */
const copyOf = place => ({
    place,
    text: textOf(place),
    run(state) {
        const value = read(state, place);

        return value === null ? null : fail(value.isReleased ? "released" : "choose");
    }
});

const call = (target, values) => ({
    text: `${target.name}(${values.map(({ text }) => text).join(", ")})`,
    run(state) {
        const start = state.pending.length;

        for (const value of values) { state.pending.push(value.run(state)); }

        const received = state.pending.splice(start);

        state.frames.push([Object.fromEntries(target.parameters.map((name, index) => [name, { value: received[index], isMoved: false }]))]);

        const result = runAll(target.body, state);

        state.frames.pop();

        return result?.value ?? null;
    }
});

// Instrucciones --------------------------------------------------------------------------------------

/** Ejecuta una lista de instrucciones hasta el final o hasta un `retornar`, que da `{ value }`. */
function runAll(statements, state) {
    for (const statement of statements) {
        const result = statement.run(state);

        state.loose = [];
        if (result !== undefined) { return result; }
    }

    return undefined;
}

const indent = lines => lines.map(line => `    ${line}`);
const linesOf = statements => statements.flatMap(({ lines }) => lines);

const assign = (name, value) => ({
    lines: [`${name} = ${value.text}`],
    run(state) {
        const result = value.run(state);
        const scopes = state.frames.at(-1) ?? [state.globals];

        (scopes.findLast(scope => name in scope) ?? scopes.at(-1))[name] = { value: result, isMoved: false };
    }
});

const write = (place, value) => ({
    lines: [`${textOf(place)} = ${value.text}`],
    run(state) {
        const { name, path } = place;
        const last = path.at(-1);
        // JavaScript busca el bloque antes de calcular el valor, que puede dejarlo sin dueño. Las
        // filas de `a.uno[0][1]` las recorre después.
        const start = last.kind === "pair" ? path.findLastIndex(({ kind }) => kind !== "pair") + 1 : path.length - 1;
        const found = start === 0 ? null : read(state, { name, path: path.slice(0, start) });
        const transfers = found?.transfers;

        state.pending.push(value.run(state));

        let block = start === 0 ? read(state, { name, path: [] }) : found;

        if (start > 0 && block !== null) {
            if (block.transfers !== transfers) { fail("moved"); }
            if (!findBlocks(state).has(block)) { fail("released"); }
        }
        for (const step of path.slice(start, -1)) { block = requireBlock(block, step).slots[step.slot]; }
        requireBlock(block, last);
        if ([...ownedBy(state.pending.at(-1))].includes(block)) { fail("cycle"); }
        block.slots[last.slot] = state.pending.pop();
    }
});

/** Un bloque de punteros se queda con el primero, y pierde lo que tenía el segundo. */
const shrink = place => ({
    lines: [`${textOf(place)} = Redimensionar(${textOf(place)}, 1)`],
    run(state) {
        const { slots } = requireBlock(read(state, place), STEPS[2]);

        slots.length = 1;
    }
});

const release = place => ({
    lines: [`Liberar(${textOf(place)})`],
    run(state) {
        const value = read(state, place);

        if (value?.isReleased) { fail("released"); }
        for (const block of [...ownedBy(value)]) { block.isReleased = true; }
    }
});

/** Nadie guarda lo que devuelve. */
const callAlone = value => ({ lines: [value.text], run(state) { value.run(state); } });

/** Lo que devuelve una llamada, usado sin guardarlo. */
const useLoose = value => ({
    lines: [`escribir ${value.text} == NULO, MemoriaEnUso()`],
    run(state) {
        const result = value.run(state);

        state.loose = [result];
        state.output.push(`${result === null ? "VERDAD" : "FALSO"} ${bytesInUse(state)}`);
    }
});

const show = places => ({
    lines: [`escribir MemoriaEnUso()${places.map(place => `, ${textOf(place)} == NULO`).join("")}`],
    run(state) {
        const values = places.map(place => read(state, place) === null ? "VERDAD" : "FALSO");

        state.output.push([bytesInUse(state), ...values].join(" "));
    }
});

const showKey = place => ({
    lines: [`escribir ${textOf(place)}.clave`],
    run(state) { state.output.push(String(requireBlock(read(state, place), STEPS[0]).key)); }
});

/** Un bloque de código con sus propias variables. */
function runBlock(statements, state) {
    const scopes = state.frames.at(-1);

    scopes.push({});

    const result = runAll(statements, state);

    // Con `retornar` termina la función entera.
    if (result === undefined) { scopes.pop(); }

    return result;
}

const when = (place, isNull, body) => ({
    lines: [`si ${textOf(place)} ${isNull ? "==" : "!="} NULO`, ...indent(linesOf(body))],
    run: state => (read(state, place) === null) === isNull ? runBlock(body, state) : undefined
});

const repeat = (name, count, body) => ({
    lines: [`para ${name} = 1 hasta ${count}`, ...indent(linesOf(body))],
    run(state) {
        for (let turn = 0; turn < count; turn += 1) {
            const result = runBlock(body, state);

            if (result !== undefined) { return result; }
        }

        return undefined;
    }
});

/** Una variable de la función entrega lo que tiene; una global, no. */
const giveBack = (value, globalName) => ({
    lines: [`retornar ${value.text}`],
    run: state => ({
        value: (value.place?.path.length === 0 && value.place.name !== globalName ? transfer(value.place) : value).run(state)
    })
});

// Generación -----------------------------------------------------------------------------------------

const CASES_HEADER = `incluir "clrs.lib.mem"
incluir "clrs.lib.tst"

Nodo
    clave: Entero32
    uno: Puntero
    dos: Puntero

Nuevo(clave)
    x = ReservarConPropiedad(Nodo)
    x.clave = clave
    x.uno = NULO
    x.dos = NULO
    retornar x

Par()
    x = ReservarConPropiedad(Puntero, 2)
    RellenarMemoria(x, NULO, 2)
    retornar x

vacio = NULO
`;

/**
 * @param {() => number} random
 * @param {number} count cuántos casos independientes
 * @returns {{ source: string, output: string[], lost: number }}
 * `output`: lo que escribe, con los errores resumidos por `describeFailure`. `lost`: los bloques
 * que nadie guardaba cuando un error detuvo un caso, que se quedan sin liberar.
 */
export function createOwnershipProgram(random, count) {
    const state = createState();
    const text = [CASES_HEADER];

    for (let index = 0; index < count; index += 1) {
        const generator = new CaseGenerator(random, `${index}`, state);
        const { functions, failure } = generator.create();

        text.push(
            functions,
            `${generator.globalName} = ${generator.globalValue.text}`,
            failure === null ? `Caso${index}()` : `escribir "!", AfirmarError(Caso${index}, [])`,
            "escribir MemoriaEnUso()"
        );
        if (failure !== null) { state.output.push(`! ${failure}`); }
        state.output.push(String(bytesInUse(state)));
    }

    return {
        source: `${text.join("\n")}\n`,
        output: state.output,
        lost: new Set(state.lost.flatMap(block => [...ownedBy(block)])).size
    };
}

class CaseGenerator {
    #counter = 0;

    /** `state`: el de todo el programa; al terminar incluye lo que hizo este caso. */
    constructor(random, name, state) {
        this.random = random;
        this.name = name;
        this.state = state;
        this.globalName = `g${name}`;
        this.globalValue = this.#chance(0.8) ? create("node", 100) : create("pair");
    }

    create() {
        assign(this.globalName, this.globalValue).run(this.state);

        const functions = [];

        for (let index = 0; index < 1 + this.#integer(3); index += 1) { functions.push(this.#function(`F${this.name}_${index}`, functions)); }

        const { body, failure } = this.#main(functions);
        const texts = [...functions, { name: `Caso${this.name}`, parameters: [], body }]
            .map(({ name, parameters, body: statements }) => `\n${name}(${parameters.join(", ")})\n${indent(linesOf(statements)).join("\n")}\n`);

        return { functions: texts.join(""), failure };
    }

    #integer(limit) { return Math.floor(this.random() * limit); }

    #chance(probability) { return this.random() < probability; }

    #name() { return `v${this.#counter += 1}`; }

    /** Las instrucciones del caso, una a una sobre el estado; casi todas las que fallarían se descartan. */
    #main(functions) {
        const context = { scopes: [new Set()], functions, isMain: true, moved: new Set() };
        const body = [show([])];

        this.state.frames = [[{}]];
        runAll(body, this.state);
        for (let step = 0; step < 12 + this.#integer(18); step += 1) {
            const names = context.scopes.map(scope => new Set(scope));
            const statement = this.#statement(context, 0);
            const failure = tryStatement(statement, structuredClone(this.state));

            if (failure === null || failure === "cycle" || (failure !== "kind" && this.#chance(0.02))) {
                body.push(statement);
                tryStatement(statement, this.state);
            } else {
                context.scopes = names;
            }
            if (failure !== null && body.at(-1) === statement) {
                // Un error termina las variables, no lo que se estaba calculando.
                this.state.lost.push(...this.state.pending.filter(value => value !== null));
                Object.assign(this.state, { frames: [], pending: [], loose: [] });

                return { body, failure };
            }
        }
        this.state.frames = [];

        return { body, failure: null };
    }

    #function(name, functions) {
        const parameters = Array.from({ length: this.#integer(3) }, () => this.#name());
        const context = { scopes: [new Set(parameters)], functions: [...functions], isMain: false, moved: new Set() };
        const body = Array.from({ length: 1 + this.#integer(5) }, () => this.#statement(context, 0));

        body.push(this.#chance(0.8) ? this.#return(context) : giveBack(maybeNothing));

        return { name, parameters, body };
    }

    #return(context) {
        const name = pick(this.random, this.#visible(context));

        return giveBack(this.#chance(0.7) ? copyOf({ name, path: [] }) : this.#value(context), this.globalName);
    }

    /** Las variables que se pueden usar. En una función, sin las que ya transfirió. */
    #visible({ scopes, moved }) {
        return [this.globalName, ...scopes.flatMap(scope => [...scope])].filter(name => !moved.has(name) || name === this.globalName);
    }

    /** En una función no se sabe de qué clase es cada bloque: casi siempre es un nodo. */
    #place(context, minimum = 0) {
        const steps = minimum + (this.#chance(0.5) ? this.#integer(3) : 0);
        const kinds = context.isMain || this.#chance(0.05) ? STEPS : STEPS.slice(0, 2);

        return { name: pick(this.random, this.#visible(context)), path: Array.from({ length: steps }, () => pick(this.random, kinds)) };
    }

    #transfer(context) {
        const place = this.#place(context);

        if (place.path.length === 0 && !context.isMain) { context.moved.add(place.name); }

        return transfer(place);
    }

    /** Un valor que se puede guardar. */
    #value(context) {
        const kind = this.random();

        if (kind < 0.3) { return create(this.#chance(0.7) ? "node" : "pair", this.#integer(90)); }
        if (kind < 0.62) { return this.#transfer(context); }
        if (kind < 0.72) { return clone(this.#place(context)); }
        if (kind < 0.78) { return copyOf(this.#place(context)); }
        if (kind < 0.84 || context.functions.length === 0) { return maybeNothing; }

        return this.#call(context);
    }

    #call(context) {
        const target = pick(this.random, context.functions);

        return call(target, target.parameters.map(() => this.#value(context)));
    }

    #statement(context, depth) {
        const kind = this.random();

        if (kind < 0.3) { return this.#assignment(context); }
        if (kind < 0.53) { return this.#guarded(context, this.#place(context, 1), place => write(place, this.#chance(0.1) ? nothing : this.#value(context))); }
        if (kind < 0.55 && context.isMain) { return this.#shrink(context); }
        if (kind < 0.6) { return this.#guarded(context, this.#place(context), release); }
        if (kind < 0.66) { return this.#guarded(context, this.#place(context), place => show([place])); }
        if (kind < 0.72) { return this.#guarded(context, this.#place(context), showKey, 1); }
        if (kind < 0.76) { return useLoose(this.#chance(0.5) ? this.#loose(context) : create("node", 1)); }
        if (kind < 0.8 && context.functions.length > 0) { return callAlone(this.#call(context)); }
        if (kind < 0.86 && !context.isMain) { return this.#inside(context, depth, body => when(this.#place(context), this.#chance(0.5), body), true); }

        return depth >= MAXIMUM_NESTING ? show([])
            : this.#chance(0.4)
                ? this.#inside(context, depth, body => repeat(this.#name(), 1 + this.#integer(3), body))
                : this.#inside(context, depth, body => when(this.#place(context), this.#chance(0.5), body));
    }

    /** Una llamada: lo demás ya está guardado en algún sitio. */
    #loose(context) {
        return this.#chance(0.5) ? clone(this.#place(context)) : this.#transfer(context);
    }

    #shrink(context) {
        const place = this.#place(context);

        // Una función no puede asignar una variable global.
        return place.name === this.globalName && place.path.length === 0 ? show([]) : shrink(place);
    }

    #assignment(context) {
        const visible = this.#visible(context).filter(name => name !== this.globalName);
        const value = this.#value(context);
        const name = visible.length > 0 && this.#chance(0.6) ? pick(this.random, visible) : this.#name();

        if (!visible.includes(name)) { context.scopes.at(-1).add(name); }
        context.moved.delete(name);

        return assign(name, value);
    }

    /**
     * Dentro de una función no se sabe qué hay: antes se pregunta por cada paso.
     *
     * @param {number} [own] 1 si también hace falta que haya algo en el propio sitio
     */
    #guarded(context, place, build, own = 0) {
        const statement = build(place);

        return context.isMain || this.#chance(0.1)
            ? statement
            : Array.from({ length: place.path.length + own }, (_, length) => ({ name: place.name, path: place.path.slice(0, length) }))
                .reduceRight((inner, prefix) => when(prefix, false, [inner]), statement);
    }

    /** `returns`: puede terminar con `retornar`. */
    #inside(context, depth, build, returns = false) {
        const inner = { ...context, scopes: [...context.scopes, new Set()] };
        const body = Array.from({ length: 1 + this.#integer(3) }, () => this.#statement(inner, depth + 1));

        if (returns && this.#chance(0.4)) { body.push(this.#return(inner)); }

        return build(body);
    }
}

/** Ejecuta una instrucción y dice por qué falla, o null. */
function tryStatement(statement, state) {
    try {
        runAll([statement], state);

        return null;
    } catch (error) {
        if (!(error instanceof Failure)) { throw error; }

        return error.kind;
    }
}
