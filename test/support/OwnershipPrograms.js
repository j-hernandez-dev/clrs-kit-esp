import { pick } from "./RandomPrograms.js";

/**
 * Programas al azar con bloques que tienen uno o varios dueños y se prestan, y lo que deben escribir.
 *
 * El modelo no libera nada: cada vez que hace falta, busca qué bloques tienen algún dueño, sea una
 * variable u otro bloque que también exista. Así, los que se poseen entre sí no desaparecen nunca.
 * Si el programa libera de más o de menos, `MemoriaEnUso` no coincide. Los
 * préstamos son una lista, y cada acceso la recorre entera buscando uno que lo impida. Un método
 * en marcha está en otra: sólo impide que su bloque termine o cambie de dueño.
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
    ["receiver", /sólo se usa mientras dura el método/u],
    ["choose", /sólo tiene un dueño|así no se copia/u],
    ["left", /dejó de ser dueño|no es suya/u],
    ["ended", /es un préstamo que terminó/u],
    ["outlived", /no puede durar más que el dueño/u],
    ["readonly", /de lectura, que no permite cambiar/u],
    ["lent", /Mientras dure ese préstamo|Hasta que termine no se puede/u],
    ["exclusive", /préstamo de escritura, y sólo puede haber uno/u],
    ["stored", /Un préstamo sólo se guarda en una variable/u],
    ["notOwner", /necesita (?:el|un) dueño del bloque|sólo el dueño del bloque puede|débil, que no tiene la propiedad/u],
    ["notLoan", /necesita la variable que guarda el préstamo|no termina el uso de un bloque/u],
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
 * todavía. `loose`: lo que dio una llamada y sólo se usa en esa instrucción. `ending`: lo que está
 * terminando a la vez. `blocks`: los que existían al empezar la instrucción. `loans`: los
 * préstamos que no han terminado. `methods`: el uso de su bloque por cada método en marcha.
 *
 * Una variable guarda un bloque, si es su único dueño, o uno de estos: `loan`, un préstamo, o
 * el uso de un método si es `isMethod`;
 * `share`, uno de los dueños de un bloque compartido; `weak`, una referencia débil.
 */
const createState = () => ({ globals: {}, frames: [], pending: [], loose: [], ending: [], blocks: [], loans: [], methods: [], output: [] });

/** `transfers`: cuántas variables lo han transferido. El puntero de cada una deja de servir. */
function createBlock(state, kind, key, slots, isShared = false) {
    const block = { kind, key, slots, isShared, isReleased: false, transfers: 0, taken: [null, null] };

    state.blocks.push(block);

    return isShared ? createShare(block) : block;
}

const createShare = block => ({ kind: "share", block, isEnded: false, transfers: 0 });
const sizeOf = ({ kind, slots }) => kind === "node" ? 24 : slots.length * 8;

const isLoan = value => value?.kind === "loan";
const isShare = value => value?.kind === "share";
const isWeak = value => value?.kind === "weak";
/** Un bloque guardado por su único dueño. */
const isSole = value => value !== null && !isLoan(value) && !isShare(value) && !isWeak(value);
const blockOf = value => value === null || isSole(value) ? value : value.block;

/** Un bloque y lo que posee él solo, sin lo que ya se liberó. */
function* ownedBy(value) {
    if (!isSole(value) || value.isReleased) { return; }
    yield value;
    for (const inner of value.slots) { yield* ownedBy(inner); }
}

const ownedByAny = value => [...ownedBy(value)];

/** Lo que tienen las variables y lo que está de paso. */
const rootsOf = ({ globals, frames, pending, loose, ending }) =>
    [...[globals, ...frames.flat()].flatMap(scope => Object.values(scope).map(({ value }) => value)), ...pending, ...loose, ...ending];

/** Los bloques que existen: se descarta una y otra vez el que no tiene ningún dueño. */
function findBlocks(state) {
    const roots = rootsOf(state);
    let found = state.blocks.filter(({ isReleased }) => !isReleased);

    for (let size = -1; size !== found.length;) {
        const owned = new Set([...roots, ...found.flatMap(({ slots }) => slots)]
            .filter(value => isSole(value) || (isShare(value) && !value.isEnded)).map(blockOf));

        size = found.length;
        found = found.filter(block => owned.has(block));
    }

    return new Set(found);
}

const bytesInUse = state => [...findBlocks(state)].reduce((bytes, block) => bytes + sizeOf(block), 0);

/** Los dueños de un bloque compartido. */
const sharesOf = (state, block) => [...rootsOf(state), ...[...findBlocks(state)].flatMap(({ slots }) => slots)]
    .filter(value => isShare(value) && !value.isEnded && value.block === block);

const findVariable = ({ globals, frames }, name) => (frames.at(-1)?.findLast(scope => name in scope) ?? globals)[name];
/** Lo que impide que un bloque termine. */
const usesOf = ({ loans, methods }) => [...loans, ...methods];
const isEnded = (state, loan) => !usesOf(state).includes(loan);

/** De qué préstamos salió uno, él incluido. */
function originsOf(loan) {
    const origins = [];

    for (let item = loan; item !== null; item = item.parent) { origins.push(item); }

    return origins;
}

/** Los préstamos activos que no son con los que se llega a un bloque. */
const othersThan = (state, loan) => state.loans.filter(item => !originsOf(loan).includes(item));
const isPartOf = (block, container) => block === container || ownedByAny(container).includes(block);

/** Comprueba que se pueda leer, o cambiar, un bloque al que se llega con un préstamo, o como dueño si es null. */
function requireAccess(state, block, loan, isWrite) {
    if (isWrite && loan?.isMutable === false) { fail("readonly"); }
    if (othersThan(state, loan).some(other => isWrite ? isPartOf(block, other.block) : other.isMutable && other.block === block)) { fail("lent"); }
}

/** Un bloque con un solo dueño no cambia de manos si hay algo prestado de él o de lo que posee. */
const isLent = (state, block) => usesOf(state).some(loan => isPartOf(loan.block, block));

/** Si con un cambio dejaría de existir algo prestado. `change` lo hace y devuelve cómo deshacerlo. */
function losesLent(state, change) {
    const before = findBlocks(state);
    const undo = change();
    const after = findBlocks(state);

    undo();

    return usesOf(state).some(({ block }) => before.has(block) && !after.has(block));
}

/** Un dueño que se leyó de un sitio y salió de él con `Transferir` sirve mientras ahí no se guarde otra cosa. */
const isTaken = ({ takenFrom }) => takenFrom != null && takenFrom.block.taken[takenFrom.slot] === takenFrom;

/** El bloque al que se llega con un valor, que tiene que existir. */
function enter(state, value) {
    if (isShare(value) && !sharesOf(state, value.block).includes(value) &&
        !(isTaken(value) && findBlocks(state).has(value.block) && findBlocks(state).has(value.takenFrom.block))) { fail("left"); }
    if (!findBlocks(state).has(blockOf(value))) { fail("released"); }

    return blockOf(value);
}

/** Lo que hay en un sitio y con qué préstamo se llega. Detrás de cada paso tiene que haber un bloque de esa clase. */
function reach(state, { name, path }) {
    const { value, isMoved } = findVariable(state, name);

    if (isMoved) { fail("moved"); }
    if (isLoan(value) && isEnded(state, value)) { fail("ended"); }

    return path.reduce((found, step) => walk(state, found, step), { value, loan: isLoan(value) ? value : null });
}

function walk(state, { value, loan }, step) {
    const block = requireBlock(state, value, step);

    requireAccess(state, block, loan, false);

    const inner = block.slots[step.slot];

    // Un bloque compartido no depende del préstamo del que lo contiene.
    return { value: inner, loan: isSole(inner) ? loan : null };
}

function requireBlock(state, value, { kind, slot }) {
    if (value === null) { fail("null"); }

    const block = enter(state, value);

    if (block.kind !== kind || slot >= block.slots.length) { fail("kind"); }

    return block;
}

const read = (state, place) => reach(state, place).value;

function lend(state, { value, loan }, isMutable) {
    const block = enter(state, value);

    requireAccess(state, block, loan, isMutable);
    if (othersThan(state, loan).some(other => (isMutable || other.isMutable) && isPartOf(other.block, block))) { fail("lent"); }

    const lent = { kind: "loan", block, isMutable, parent: loan?.isMutable === false ? loan.parent : loan };

    state.loans.push(lent);

    return lent;
}

function endLoan(state, loan) {
    state.loans = state.loans.filter(item => item !== loan);
    state.methods = state.methods.filter(item => item !== loan);
}

/** Un método, o una función que recibe `este`, empieza a usar un bloque con el permiso de quien llama. */
function use(state, { value, loan }) {
    const block = enter(state, value);

    requireAccess(state, block, loan, false);

    const used = { kind: "loan", isMethod: true, block, isMutable: loan?.isMutable ?? true, parent: loan };

    state.methods.push(used);

    return used;
}

/** El valor con el que se calculó algo antes, por si mientras tanto dejó de servir. */
function hold({ value, loan }) {
    const pointer = isShare(value) ? value : blockOf(value);
    const transfers = pointer?.transfers;

    return state => {
        if (value === null) { return; }
        if (loan !== null && isEnded(state, loan)) { fail("ended"); }
        if (loan === null && !isWeak(value) && pointer.transfers !== transfers) { fail("moved"); }
    };
}

/** Terminan varios valores a la vez: primero los préstamos, y después los dueños, uno a uno. */
function finish(state, values) {
    const owners = values.filter(value => isSole(value) || isShare(value));
    let isLost = false;

    values.filter(isLoan).forEach(loan => endLoan(state, loan));
    state.ending.push(...owners);
    for (const owner of owners) {
        const before = findBlocks(state);

        state.ending.splice(state.ending.indexOf(owner), 1);
        if (isShare(owner)) { owner.isEnded = true; }

        const after = findBlocks(state);

        isLost ||= usesOf(state).some(({ block }) => before.has(block) && !after.has(block));
    }
    if (isLost) { fail("outlived"); }
}

// Expresiones ----------------------------------------------------------------------------------------

const textOf = ({ name, path }) => name + path.map(({ text }) => text).join("");
const parentOf = ({ name, path }) => ({ name, path: path.slice(0, -1) });

const nothing = { text: "NULO", run: () => null };
/** Lo mismo, sin que el editor sepa que nunca hay nada. */
const maybeNothing = { ...nothing, text: "Transferir(vacio)" };

const CREATORS = { node: ["Nuevo", "NuevoCompartido"], pair: ["Par", "ParCompartido"] };

/** `kind`: la función del programa que crea un bloque de esa clase, ya sin nada dentro. */
const create = (kind, key, isShared = false) => ({
    text: `${CREATORS[kind][Number(isShared)]}(${kind === "node" ? key : ""})`,
    run: state => createBlock(state, kind, key, [null, null], isShared)
});

const transfer = place => ({
    text: `Transferir(${textOf(place)})`,
    run(state) {
        const variable = place.path.length === 0 ? findVariable(state, place.name) : null;
        const { slot } = place.path.at(-1) ?? {};
        let parent = null;

        if (variable === null) {
            const found = reach(state, parentOf(place));

            parent = requireBlock(state, found.value, place.path.at(-1));
            requireAccess(state, parent, found.loan, true);
        }

        const value = parent === null ? variable.value : parent.slots[slot];

        if (isLoan(value) || isWeak(value)) { fail("notOwner"); }
        if (variable?.isMoved) { fail("moved"); }
        if (value === null) { return null; }
        enter(state, value);
        if (isSole(value) && isLent(state, value)) { fail("lent"); }
        if (parent === null) {
            Object.assign(variable, { value: null, isMoved: true });
            value.transfers += 1;
        } else {
            parent.slots[slot] = null;
            if (isShare(value)) {
                value.takenFrom = { block: parent, slot };
                parent.taken[slot] = value.takenFrom;
            }
        }

        return value;
    }
});

const borrow = (place, isMutable) => ({
    text: `${isMutable ? "PrestarMutable" : "Prestar"}(${textOf(place)})`,
    run(state) {
        const found = reach(state, place);

        return found.value === null ? null : lend(state, found, isMutable);
    }
});

/** `Compartir` o `ReferenciaDebil`: vale desde un dueño, un préstamo u otra referencia débil. */
const pointAgain = (place, isOwner) => ({
    text: `${isOwner ? "Compartir" : "ReferenciaDebil"}(${textOf(place)})`,
    run(state) {
        const value = read(state, place);

        if (value === null) { return null; }

        const block = enter(state, value);

        if (!block.isShared) { fail("kind"); }

        return isOwner ? createShare(block) : { kind: "weak", block };
    }
});

const clone = place => ({
    text: `Clonar(${textOf(place)})`,
    run(state) {
        // De lo compartido se añade un dueño; de lo demás se hace otro.
        const copy = value => {
            if (value === null || isWeak(value)) { return value; }

            const block = enter(state, value);

            return isShare(value) ? createShare(block) : duplicate(block);
        };
        const duplicate = ({ kind, key, slots, isShared }) => createBlock(state, kind, key, slots.map(copy), isShared);
        const found = reach(state, place);

        if (found.value === null) { return null; }
        // Leerlo todo es como pedirlo prestado un momento.
        endLoan(state, lend(state, found, false));

        return duplicate(blockOf(found.value));
    }
});

/** Un sitio sin más. Un dueño no se copia así; un préstamo, a veces, y una referencia débil, siempre. */
const copyOf = place => ({
    place,
    text: textOf(place),
    run(state, { isArgument = false, isStored = false } = {}) {
        const { value, loan } = reach(state, place);

        if (value === null || isWeak(value)) { return value; }
        enter(state, value);
        if (!isLoan(value)) { fail("choose"); }
        if (value.isMethod) { return isArgument ? use(state, { value, loan }) : fail("receiver"); }
        if (isStored) { fail("stored"); }
        // Una función recibe también uno de escritura, prestado a su vez.
        if (loan.isMutable && !isArgument) { fail("exclusive"); }

        return lend(state, { value, loan }, loan.isMutable);
    }
});

/** El puntero de un método se lee antes que sus argumentos, pero si una variable ya no sirve se nota después. */
function reachLater(state, place) {
    try {
        const found = reach(state, place);

        return { found, check: hold(found) };
    } catch (error) {
        if (!(error instanceof Failure) || place.path.length > 0) { throw error; }

        return { found: null, check: () => { throw error; } };
    }
}

/** `place`: si es un método, el puntero con el que se llama. */
const call = (target, values, place = null) => ({
    text: `${place === null ? "" : `${textOf(place)}.`}${target.name}(${values.map(({ text }) => text).join(", ")})`,
    run(state) {
        const start = state.pending.length;
        const { found, check } = place === null ? { found: null, check: () => {} } : reachLater(state, place);

        for (const value of values) { state.pending.push(value.run(state, { isArgument: true })); }
        check(state);

        const receiver = [];

        if (found !== null) {
            requireBlock(state, found.value, STEPS[0]);
            receiver.push(["este", { value: use(state, found), isMoved: false }]);
        }

        const received = state.pending.splice(start);

        state.frames.push([Object.fromEntries([...receiver, ...target.parameters.map((name, index) => [name, { value: received[index], isMoved: false }])])]);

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

        // Lo que se devuelve no es de nadie todavía.
        if (result !== undefined) { state.pending.push(result.value); }
        finish(state, state.loose.splice(0));
        state.blocks = [...findBlocks(state)];
        if (result !== undefined) {
            state.pending.pop();

            return result;
        }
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
        scope[name] = { value: null, isMoved: false };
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
        const check = early === null ? () => {} : hold(early);

        state.pending.push(value.run(state, { isStored: true }));

        let found = early ?? reach(state, { name, path: [] });

        check(state);
        for (const step of path.slice(start, -1)) { found = walk(state, found, step); }

        const block = requireBlock(state, found.value, last);
        const stored = state.pending.at(-1);

        requireAccess(state, block, found.loan, true);
        if (isLoan(stored)) { fail("stored"); }

        const previous = block.slots[last.slot];

        if (losesLent(state, () => {
            block.slots[last.slot] = null;

            return () => { block.slots[last.slot] = previous; };
        })) { fail("lent"); }
        if (ownedByAny(stored).includes(block)) { fail("cycle"); }
        if (isShare(previous)) { previous.isEnded = true; }
        block.slots[last.slot] = state.pending.pop();
        block.taken[last.slot] = null;
    }
});

/** Un bloque de punteros se queda con el primero, y pierde lo que tenía el segundo. */
const shrink = place => ({
    lines: [`${textOf(place)} = Redimensionar(${textOf(place)}, 1)`],
    run(state) {
        const block = blockOf(requireOwner(state, place));

        if (block?.isShared) { fail("kind"); }
        requireBlock(state, block, STEPS[2]);
        if (place.path.length > 0) {
            const parent = reach(state, parentOf(place));

            requireAccess(state, blockOf(parent.value), parent.loan, true);
        }
        block.slots.length = 1;
    }
});

/** Libera un bloque, o termina uno de sus dueños. Devuelve cómo deshacerlo. */
function end(value) {
    const parts = isShare(value) ? [value] : ownedByAny(value);
    const key = isShare(value) ? "isEnded" : "isReleased";

    for (const part of parts) { part[key] = true; }

    return () => { for (const part of parts) { part[key] = false; } };
}

/** Lo que una función va a terminar: sólo un dueño, y sin que se pierda nada prestado. */
function requireOwner(state, place) {
    const { value, loan } = reach(state, place);

    if (value === null) { return null; }

    const block = enter(state, value);

    if (loan !== null || isWeak(value)) { fail("notOwner"); }
    if (isSole(value)) {
        requireAccess(state, block, null, true);
        if (isLent(state, block)) { fail("lent"); }
    } else if (place.path.length > 0) {
        requireAccess(state, blockOf(read(state, parentOf(place))), null, true);
    }
    if (losesLent(state, () => end(value))) { fail("lent"); }

    return value;
}

const release = place => ({
    lines: [`Liberar(${textOf(place)})`],
    run(state) {
        const value = requireOwner(state, place);

        if (value !== null) { end(value); }
    }
});

const endEarly = name => ({
    lines: [`FinalizarPrestamo(${name})`],
    run(state) {
        const { value, loan } = reach(state, { name, path: [] });

        if (loan?.isMethod) { fail("notLoan"); }
        if (loan !== null) { endLoan(state, loan); } else if (value !== null) { fail("notLoan"); }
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
        state.output.push(String(blockOf(found.value).key));
    }
});

const showOwners = place => ({
    lines: [`escribir ContarReferencias(${textOf(place)})`],
    run(state) {
        const value = read(state, place);

        if (value === null) { fail("null"); }
        if (!isWeak(value)) { enter(state, value); }
        if (!blockOf(value).isShared) { fail("kind"); }
        state.output.push(String(findBlocks(state).has(value.block) ? sharesOf(state, value.block).length : 0));
    }
});

const showAlive = place => ({
    lines: [`escribir EstaVigente(${textOf(place)})`],
    run(state) {
        const value = read(state, place);

        if (value !== null && !isWeak(value)) { fail("kind"); }
        state.output.push(value !== null && findBlocks(state).has(value.block) ? "VERDAD" : "FALSO");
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

/** Si en un sitio hay algo. */
const isEmpty = (place, expected) => ({
    text: `${textOf(place)} ${expected ? "==" : "!="} NULO`,
    run: state => (read(state, place) === null) === expected
});

/** Lo que da una llamada, usado sólo para preguntar por él: termina antes de entrar en la rama. */
const isLooseEmpty = value => ({
    text: `${value.text} == NULO`,
    run(state) {
        const result = value.run(state);

        finish(state, [result]);

        return result === null;
    }
});

/** `si`, `sino si` y `sino`: cada rama, con su condición. Se ejecuta sólo la primera que se cumple. */
const choose = (branches, otherwise = null) => ({
    lines: [
        ...branches.flatMap(({ test, body }, index) => [`${index === 0 ? "si" : "sino si"} ${test.text}`, ...indent(linesOf(body))]),
        ...(otherwise === null ? [] : ["sino", ...indent(linesOf(otherwise))])
    ],
    run(state) {
        const chosen = branches.find(({ test }) => test.run(state))?.body ?? otherwise;

        return chosen === null ? undefined : runBlock(chosen, state);
    }
});

const when = (place, isNull, body) => choose([{ test: isEmpty(place, isNull), body }]);

/** Las cabeceras que dan esas vueltas; la de `mientras` lleva la cuenta en su cuerpo. */
const HEADERS = [
    (name, count) => ({ before: [`para ${name} = 1 hasta ${count}`], after: [] }),
    (name, count) => ({ before: [`para ${name} = ${count} bajahasta 1`], after: [] }),
    (name, count) => ({ before: [`para ${name} = 1 hasta ${2 * count} paso 2`], after: [] }),
    (name, count) => ({ before: [`${name} = ${count}`, `mientras ${name} > 0`], after: [`${name} = ${name} - 1`] })
];

const repeat = ({ before, after }, count, body) => ({
    lines: [...before, ...indent([...linesOf(body), ...after])],
    run(state) {
        for (let turn = 0; turn < count; turn += 1) {
            const result = runBlock(body, state);

            if (result !== undefined) { return result; }
        }

        return undefined;
    }
});

/** Avanza por los nodos: cada uno deja de ser del anterior, o se recorren prestados. Entre los compartidos puede haber ciclos. */
const advance = (name, counter, step) => ({
    lines: [`${counter} = 5`, `mientras ${name} != NULO y ${counter} > 0`, ...indent([...step.lines, `${counter} = ${counter} - 1`])],
    run(state) {
        for (let turn = 0; turn < 5 && read(state, { name, path: [] }) !== null; turn += 1) { runBlock([step], state); }
    }
});

/** Lo que devuelve `retornar este`: un préstamo de escritura si nada lo impide. */
function lendAll(state, found) {
    try {
        return lend(state, found, true);
    } catch (error) {
        if (!(error instanceof Failure)) { throw error; }

        return lend(state, found, false);
    }
}

/** Una variable de la función entrega lo que tiene; una global, no. */
const giveBack = (value, globalName) => ({
    lines: [`retornar ${value.text}`],
    run(state) {
        const isLocal = value.place?.path.length === 0 && value.place.name !== globalName;

        if (!isLocal) { return { value: value.run(state) }; }

        const variable = findVariable(state, value.place.name);
        const found = reach(state, value.place).value;

        if (found === null || isWeak(found)) { return { value: found }; }
        // Los préstamos de lo que entrega terminan con la función, y no lo impiden.
        enter(state, found);
        if (found.isMethod) { return { value: lendAll(state, { value: found, loan: found }) }; }
        Object.assign(variable, { value: null, isMoved: true });

        return { value: found };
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

NuevoCompartido(clave)
    x = ReservarCompartido(Nodo)
    x.clave = clave
    x.uno = NULO
    x.dos = NULO
    retornar x

ParCompartido()
    x = ReservarCompartido(Puntero, 2)
    RellenarMemoria(x, NULO, 2)
    retornar x

vacio = NULO
`;

/**
 * @param {() => number} random
 * @param {number} count cuántos casos independientes
 * @returns {{ source: string, output: string[], lost: number }}
 * `output`: lo que escribe, con los errores resumidos por `describeFailure`. `lost`: los bloques
 * que se quedan sin liberar, porque se poseen entre sí.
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

    state.globals = {};

    return { source: `${text.join("\n")}\n`, output: state.output, lost: findBlocks(state).size };
}

class CaseGenerator {
    #counter = 0;

    /** `state`: el de todo el programa; al terminar incluye lo que hizo este caso. */
    constructor(random, name, state) {
        this.random = random;
        this.name = name;
        this.state = state;
        this.globalName = `g${name}`;
        this.globalValue = create(this.#chance(0.8) ? "node" : "pair", 100, this.#chance(0.4));
    }

    create() {
        assign(this.globalName, this.globalValue).run(this.state);

        const functions = [];

        for (let index = 0; index < 1 + this.#integer(3); index += 1) { functions.push(this.#function(`F${this.name}_${index}`, functions)); }

        const { body, failure } = this.#main(functions);
        const texts = [...functions, { name: `Caso${this.name}`, parameters: [], body }]
            .map(({ name, isMethod, parameters, body: statements }) =>
                `\n${isMethod ? "Nodo." : ""}${name}(${parameters.join(", ")})\n${indent(linesOf(statements)).join("\n")}\n`);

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
                // Un error termina las variables y, como lo atrapa una prueba, también lo que se estaba
                // calculando. Las globales no guardan préstamos: no queda ninguno.
                Object.assign(this.state, { frames: [], pending: [], loose: [], loans: [], methods: [] });

                return { body, failure };
            }
        }
        closeScope(this.state);
        this.state.frames = [];

        return { body, failure: null };
    }

    #function(name, functions) {
        const parameters = Array.from({ length: this.#integer(3) }, () => this.#name());
        const isMethod = this.#chance(0.5);
        const context = { scopes: [new Set(isMethod ? ["este", ...parameters] : parameters)], functions: [...functions], isMain: false, moved: new Set() };
        const body = Array.from({ length: 1 + this.#integer(5) }, () => this.#statement(context, 0));

        body.push(this.#chance(0.8) ? this.#return(context) : giveBack(maybeNothing));

        return { name, isMethod, parameters, body };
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
        const { recent = null } = context;

        // El mismo sitio dos veces en una instrucción, o uno por el que se pasa para llegar a él.
        if (recent !== null && recent.path.length >= minimum && this.#visible(context).includes(recent.name) && this.#chance(0.15)) {
            return { name: recent.name, path: recent.path.slice(0, minimum + this.#integer(recent.path.length - minimum + 1)) };
        }

        context.recent = this.#newPlace(context, minimum);

        return context.recent;
    }

    #newPlace(context, minimum) {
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

        if (kind < 0.25) { return create(this.#chance(0.7) ? "node" : "pair", this.#integer(90), this.#chance(0.4)); }
        if (kind < 0.38) { return borrow(this.#place(context), this.#chance(0.4)); }
        if (kind < 0.52) { return pointAgain(this.#place(context), this.#chance(0.6)); }
        if (kind < 0.66) { return this.#transfer(context); }
        if (kind < 0.72) { return clone(this.#place(context)); }
        if (kind < 0.78) { return copyOf(this.#place(context)); }
        if (kind < 0.84 || context.functions.length === 0) { return maybeNothing; }

        return this.#call(context);
    }

    #call(context) {
        const target = pick(this.random, context.functions);
        const place = this.#place(context);

        return call(target, target.parameters.map(() => this.#value(context)), target.isMethod ? place : null);
    }

    #statement(context, depth) {
        const kind = this.random();

        if (kind < 0.3) { return this.#assignment(context); }
        if (kind < 0.53) { return this.#guarded(context, this.#place(context, 1), place => write(place, this.#chance(0.1) ? nothing : this.#value(context))); }
        if (kind < 0.55 && context.isMain) { return this.#shrink(context); }
        if (kind < 0.58) { return this.#guarded(context, this.#place(context), release); }
        if (kind < 0.61) { return endEarly(pick(this.random, this.#visible(context))); }
        if (kind < 0.65) { return this.#guarded(context, this.#place(context), place => show([place])); }
        if (kind < 0.69) { return this.#guarded(context, this.#place(context), showKey, 1); }
        if (kind < 0.72 && context.isMain) { return (this.#chance(0.6) ? showOwners : showAlive)(this.#place(context)); }
        if (kind < 0.76) { return useLoose(this.#chance(0.5) ? this.#loose(context) : create("node", 1)); }
        if (kind < 0.8 && context.functions.length > 0) { return callAlone(this.#call(context)); }
        if (kind < 0.86 && !context.isMain) { return this.#choice(context, depth, true); }
        if (kind < 0.88) { return this.#advance(context); }
        if (depth >= MAXIMUM_NESTING) { return show([]); }
        if (this.#chance(0.6)) { return this.#choice(context, depth); }

        const count = 1 + this.#integer(3);

        return repeat(pick(this.random, HEADERS)(this.#name(), count), count, this.#body(context, depth));
    }

    #choice(context, depth, returns = false) {
        const others = this.#chance(0.35) ? 1 + this.#integer(2) : 0;
        const branches = Array.from({ length: 1 + others }, () => ({
            test: this.#chance(0.12) ? isLooseEmpty(this.#chance(0.5) ? this.#loose(context) : create("node", 1)) : isEmpty(this.#place(context), this.#chance(0.5)),
            body: this.#body(context, depth, returns)
        }));

        return choose(branches, this.#chance(0.3) ? this.#body(context, depth, returns) : null);
    }

    #advance(context) {
        const names = this.#visible(context).filter(name => name !== this.globalName && name !== "este");

        if (names.length === 0) { return show([]); }

        const name = pick(this.random, names);
        const next = { name, path: [pick(this.random, STEPS.slice(0, 2))] };

        return advance(name, this.#name(), assign(name, this.#chance(0.6) ? transfer(next) : borrow(next, this.#chance(0.4))));
    }

    /** Una llamada: lo demás ya está guardado en algún sitio. */
    #loose(context) {
        if (this.#chance(0.3)) { return borrow(this.#place(context), this.#chance(0.5)); }
        if (this.#chance(0.2)) { return pointAgain(this.#place(context), true); }

        return this.#chance(0.5) ? clone(this.#place(context)) : this.#transfer(context);
    }

    #shrink(context) {
        const place = this.#place(context);

        // Una función no puede asignar una variable global.
        return place.name === this.globalName && place.path.length === 0 ? show([]) : shrink(place);
    }

    #assignment(context) {
        // `este` no se puede asignar.
        const visible = this.#visible(context).filter(name => name !== this.globalName && name !== "este");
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

    /** Las instrucciones de un bloque de código. `returns`: puede terminar con `retornar`. */
    #body(context, depth, returns = false) {
        const inner = { ...context, scopes: [...context.scopes, new Set()] };
        const body = Array.from({ length: 1 + this.#integer(3) }, () => this.#statement(inner, depth + 1));

        if (returns && this.#chance(0.4)) { body.push(this.#return(inner)); }

        return body;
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
