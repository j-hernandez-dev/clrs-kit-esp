import { pick } from "./RandomPrograms.js";

/**
 * Programas al azar con bloques que tienen un dueño y se prestan, y lo que deben escribir.
 *
 * El modelo no libera nada: un bloque existe mientras se llega a él desde alguna variable, como
 * en JavaScript. Si el programa libera de más o de menos, `MemoriaEnUso` no coincide. Los
 * préstamos son una lista, y cada acceso la recorre entera buscando uno que lo impida.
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
    ["ended", /es un préstamo que terminó/u],
    ["outlived", /no puede durar más que el dueño/u],
    ["readonly", /de lectura, que no permite cambiar/u],
    ["lent", /Mientras dure ese préstamo/u],
    ["exclusive", /préstamo de escritura, y sólo puede haber uno/u],
    ["stored", /Un préstamo sólo se guarda en una variable/u],
    ["notOwner", /necesita el dueño del bloque|sólo el dueño del bloque puede/u],
    ["notLoan", /necesita la variable que guarda el préstamo/u],
    ["null", /vale NULO|recibió NULO/u]
];

/** Los que salen solos a menudo: de los demás se conservan más. */
const FREQUENT = new Set(["moved", "null", "released", "choose", "notLoan"]);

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
 * todavía. `loose`: lo que dio una llamada y sólo se usa en esa instrucción. `loans`: los
 * préstamos que no han terminado.
 */
const createState = () => ({ globals: {}, frames: [], pending: [], loose: [], lost: [], loans: [], output: [] });

/** `transfers`: cuántas variables lo han transferido. El puntero de cada una deja de servir. */
const createBlock = (kind, key, slots) => ({ kind, key, slots, isReleased: false, transfers: 0 });
const sizeOf = ({ kind, slots }) => kind === "node" ? 24 : slots.length * 8;

/** Un bloque y todo lo que posee, sin lo que ya se liberó. */
function* ownedBy(block) {
    if (block === null || isLoan(block) || block.isReleased) { return; }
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

const isLoan = value => value?.kind === "loan";
const isEnded = (state, loan) => !state.loans.includes(loan);

/** De qué préstamos salió uno, él incluido. */
function originsOf(loan) {
    const origins = [];

    for (let item = loan; item !== null; item = item.parent) { origins.push(item); }

    return origins;
}

/** Los préstamos activos que no son con los que se llega a un bloque. */
const othersThan = (state, loan) => state.loans.filter(item => !originsOf(loan).includes(item));
const isPartOf = (block, container) => [...ownedBy(container)].includes(block);

/** Comprueba que se pueda leer, o cambiar, un bloque al que se llega con un préstamo, o como dueño si es null. */
function requireAccess(state, block, loan, isWrite) {
    if (isWrite && loan?.isMutable === false) { fail("readonly"); }
    if (othersThan(state, loan).some(other => isWrite ? isPartOf(block, other.block) : other.isMutable && other.block === block)) { fail("lent"); }
}

/** Un bloque sólo termina o cambia de dueño si no hay nada prestado de él ni de lo que posee. */
const isLent = (state, block) => state.loans.some(loan => isPartOf(loan.block, block));

/** El bloque al que llega un valor, y con qué préstamo. */
function follow(state, value) {
    if (isLoan(value) && isEnded(state, value)) { fail("ended"); }

    return isLoan(value) ? { block: value.block, loan: value } : { block: value, loan: null };
}

/** Lo que hay en un sitio. Detrás de cada paso tiene que haber un bloque de esa clase que se pueda leer. */
function reach(state, { name, path }) {
    const variable = findVariable(state, name);

    if (variable.isMoved) { fail("moved"); }

    return path.reduce((found, step) => walk(state, found, step), follow(state, variable.value));
}

function walk(state, { block, loan }, step) {
    requireBlock(block, step);
    requireAccess(state, block, loan, false);

    return { block: block.slots[step.slot], loan };
}

const read = (state, place) => reach(state, place).block;

function lend(state, { block, loan }, isMutable) {
    if (block.isReleased) { fail("released"); }
    requireAccess(state, block, loan, isMutable);
    if (othersThan(state, loan).some(other => (isMutable || other.isMutable) && isPartOf(other.block, block))) { fail("lent"); }

    const lent = { kind: "loan", block, isMutable, parent: loan?.isMutable === false ? loan.parent : loan };

    state.loans.push(lent);

    return lent;
}

const endLoan = (state, loan) => { state.loans = state.loans.filter(item => item !== loan); };

/** Terminan varios valores a la vez: primero los préstamos. */
function finish(state, values) {
    values.filter(isLoan).forEach(loan => endLoan(state, loan));
    if (values.some(value => value !== null && !isLoan(value) && !value.isReleased && isLent(state, value))) { fail("outlived"); }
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
        const isVariable = place.path.length === 0;

        if (isVariable && isLoan(findVariable(state, place.name).value)) { fail("notOwner"); }

        const parent = isVariable ? null : reach(state, parentOf(place));

        if (parent !== null) {
            requireBlock(parent.block, place.path.at(-1));
            requireAccess(state, parent.block, parent.loan, true);
        }

        const value = isVariable ? read(state, place) : parent.block.slots[place.path.at(-1).slot];

        if (value === null) { return null; }
        if (value.isReleased) { fail("released"); }
        if (isLent(state, value)) { fail("lent"); }
        if (isVariable) {
            Object.assign(findVariable(state, place.name), { value: null, isMoved: true });
            value.transfers += 1;
        } else {
            parent.block.slots[place.path.at(-1).slot] = null;
        }

        return value;
    }
});

const borrow = (place, isMutable) => ({
    text: `${isMutable ? "PrestarMutable" : "Prestar"}(${textOf(place)})`,
    run(state) {
        const found = reach(state, place);

        return found.block === null ? null : lend(state, found, isMutable);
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

        const found = reach(state, place);

        // Leerlo todo es como pedirlo prestado un momento.
        if (found.block !== null) { endLoan(state, lend(state, found, false)); }

        return copy(found.block);
    }
});

/** Un sitio sin más: sólo vale si no hay nada o es un préstamo, porque un bloque no se copia así. */
const copyOf = place => ({
    place,
    text: textOf(place),
    run(state, { isArgument = false, isStored = false } = {}) {
        const { block, loan } = reach(state, place);

        if (block === null) { return null; }
        if (block.isReleased) { fail("released"); }
        if (loan === null || place.path.length > 0) { fail("choose"); }
        if (isStored) { fail("stored"); }
        // Una función recibe también uno de escritura, prestado a su vez.
        if (loan.isMutable && !isArgument) { fail("exclusive"); }

        return lend(state, { block, loan }, loan.isMutable);
    }
});

const call = (target, values) => ({
    text: `${target.name}(${values.map(({ text }) => text).join(", ")})`,
    run(state) {
        const start = state.pending.length;

        for (const value of values) { state.pending.push(value.run(state, { isArgument: true })); }

        const received = state.pending.splice(start);

        state.frames.push([Object.fromEntries(target.parameters.map((name, index) => [name, { value: received[index], isMoved: false }]))]);

        const result = runAll(target.body, state) ?? { value: null };

        state.pending.push(result.value);
        while (state.frames.at(-1).length > 0) { closeScope(state); }
        state.frames.pop();

        return state.pending.pop();
    }
});

/** Terminan las variables del bloque de código más interior. */
function closeScope(state) {
    const values = Object.values(state.frames.at(-1).pop()).map(({ value }) => value).reverse();

    finish(state, values);
}

// Instrucciones --------------------------------------------------------------------------------------

/** Ejecuta una lista de instrucciones hasta el final o hasta un `retornar`, que da `{ value }`. */
function runAll(statements, state) {
    for (const statement of statements) {
        const result = statement.run(state);

        finish(state, state.loose.splice(0));
        if (result !== undefined) { return result; }
    }

    return undefined;
}

const indent = lines => lines.map(line => `    ${line}`);
const linesOf = statements => statements.flatMap(({ lines }) => lines);

const assign = (name, value) => ({
    lines: [`${name} = ${value.text}`],
    run(state) {
        const scopes = state.frames.at(-1) ?? [state.globals];

        state.pending.push(value.run(state));

        const scope = scopes.findLast(item => name in item) ?? scopes.at(-1);
        const previous = scope[name]?.value ?? null;

        // El préstamo anterior termina, pero el dueño anterior no puede hacerlo si está prestado.
        if (!isLoan(previous)) { finish(state, [previous]); }
        scope[name] = { value: state.pending.pop(), isMoved: false };
        if (isLoan(previous)) { finish(state, [previous]); }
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
        const early = start === 0 ? null : reach(state, { name, path: path.slice(0, start) });
        const transfers = early?.block?.transfers;

        state.pending.push(value.run(state, { isStored: true }));

        let found = early ?? reach(state, { name, path: [] });

        if (early !== null && early.block !== null) {
            if (early.loan !== null && isEnded(state, early.loan)) { fail("ended"); }
            if (early.loan === null && early.block.transfers !== transfers) { fail("moved"); }
            if (!findBlocks(state).has(early.block)) { fail("released"); }
        }
        for (const step of path.slice(start, -1)) { found = walk(state, found, step); }

        const { block, loan } = found;
        const stored = state.pending.at(-1);

        requireBlock(block, last);
        requireAccess(state, block, loan, true);

        const previous = block.slots[last.slot];

        if (isLoan(stored)) { fail("stored"); }
        if (previous !== null && !previous.isReleased && isLent(state, previous)) { fail("lent"); }
        if ([...ownedBy(stored)].includes(block)) { fail("cycle"); }
        block.slots[last.slot] = state.pending.pop();
    }
});

/** Un bloque de punteros se queda con el primero, y pierde lo que tenía el segundo. */
const shrink = place => ({
    lines: [`${textOf(place)} = Redimensionar(${textOf(place)}, 1)`],
    run(state) {
        const block = requireOwner(state, place);

        requireBlock(block, STEPS[2]);
        if (place.path.length > 0) {
            const parent = reach(state, parentOf(place));

            requireAccess(state, parent.block, parent.loan, true);
        }
        block.slots.length = 1;
    }
});

/** Lo que una función va a terminar: sólo con su dueño, y sin nada prestado de él. */
function requireOwner(state, place) {
    const { block, loan } = reach(state, place);

    if (block === null) { return null; }
    if (block.isReleased) { fail("released"); }
    if (loan !== null) { fail("notOwner"); }
    requireAccess(state, block, null, true);
    if (isLent(state, block)) { fail("lent"); }

    return block;
}

const release = place => ({
    lines: [`Liberar(${textOf(place)})`],
    run(state) {
        for (const block of [...ownedBy(requireOwner(state, place))]) { block.isReleased = true; }
    }
});

const endEarly = name => ({
    lines: [`FinalizarPrestamo(${name})`],
    run(state) {
        const { block, loan } = reach(state, { name, path: [] });

        if (loan !== null) { endLoan(state, loan); } else if (block !== null) { fail("notLoan"); }
    }
});

/** Nadie guarda lo que devuelve. */
const callAlone = value => ({ lines: [value.text], run(state) { finish(state, [value.run(state)]); } });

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
    run(state) {
        const found = reach(state, place);

        walk(state, found, STEPS[0]);
        state.output.push(String(found.block.key));
    }
});

/** Un bloque de código con sus propias variables. */
function runBlock(statements, state) {
    const scopes = state.frames.at(-1);

    scopes.push({});

    const result = runAll(statements, state);

    // Con `retornar`, su valor todavía no es de nadie mientras terminan las variables.
    if (result !== undefined) { state.pending.push(result.value); }
    closeScope(state);
    if (result !== undefined) { state.pending.pop(); }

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
    run(state) {
        const isLocal = value.place?.path.length === 0 && value.place.name !== globalName;

        if (!isLocal) { return { value: value.run(state) }; }

        const variable = findVariable(state, value.place.name);
        const { block, loan } = reach(state, value.place);

        // Los préstamos de lo que entrega terminan con la función, y no lo impiden.
        if (block?.isReleased) { fail("released"); }
        Object.assign(variable, { value: null, isMoved: block !== null });

        return { value: loan ?? block };
    }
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

            if (failure === null || (failure !== "kind" && this.#chance(FREQUENT.has(failure) ? 0.02 : 0.2))) {
                body.push(statement);
                tryStatement(statement, this.state);
            } else {
                context.scopes = names;
            }
            if (failure !== null && body.at(-1) === statement) {
                // Un error termina las variables, no lo que se estaba calculando.
                this.state.lost.push(...this.state.pending.filter(value => value !== null));
                this.state.loose.concat(this.state.frames.flat().flatMap(scope => Object.values(scope).map(({ value }) => value)))
                    .filter(isLoan).forEach(loan => endLoan(this.state, loan));
                Object.assign(this.state, { frames: [], pending: [], loose: [] });

                return { body, failure };
            }
        }
        closeScope(this.state);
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

        if (kind < 0.25) { return create(this.#chance(0.7) ? "node" : "pair", this.#integer(90)); }
        if (kind < 0.45) { return borrow(this.#place(context), this.#chance(0.4)); }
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
        if (kind < 0.58) { return this.#guarded(context, this.#place(context), release); }
        if (kind < 0.61) { return endEarly(pick(this.random, this.#visible(context))); }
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
        if (this.#chance(0.3)) { return borrow(this.#place(context), this.#chance(0.5)); }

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
