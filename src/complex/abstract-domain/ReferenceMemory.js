import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { getStandardLibraryDefinition } from "../../standard-library/StandardLibraryCatalog.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { GIVING_ELEMENT, GIVING_SAME, STORED_ARGUMENT } from "../../standard-library/ArrayFunctions.js";
import { MemoryFunctionName as M, StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { givesNewBlock, givesSameBlock, isMemoryCall, MemoryName } from "../memory/MemoryNames.js";

// Una región identifica el parámetro de entrada, el sitio de creación o
// una celda de una matriz. null = sin referencia; TOP = referencia incierta.
const TOP = Symbol("unknown");
const NONE = new Set([null]);
const UNKNOWN = new Set([TOP]);
export const ANY = "*";
// Los parámetros, sus filas y los arreglos globales que usa una función: entre
// ellos puede haber coincidencias que la función no muestra.
const INPUT = Symbol("input");
const MAX_ALTERNATIVES = 24;
const MAX_DEPTH = 6;
/** Dan un puntero a otra posición de un bloque. */
const INSIDE_BLOCK = new Set([M.ADDRESS, M.FIND]);
/** Cambian lo que hay en el bloque de su primer argumento. */
export const BLOCK_WRITERS = new Set([M.COPY, M.MOVE, M.FILL, M.TRANSFER, MemoryName.WRITE]);

function union(a, b) {
    if (a === b || a.has(TOP)) return a;
    if (b.has(TOP)) return UNKNOWN;
    const values = new Set([...a, ...b]);
    if (values.size > MAX_ALTERNATIVES) return UNKNOWN;
    return values.size === a.size ? a : values;
}

const hasArray = regions => [...regions].some(region => region != null && region.dimensions !== 0 && !region.isBlock);

const isSurelyArray = region => region != null && region !== TOP && !region.isBlock && !region.implicit && (region.declared ?? 1) > 0;

function rootOf(region) {
    let root = region;
    while (root?.owner) root = root.owner;
    return root;
}

function single(values) {
    if (values.size !== 1) return null;
    const [value] = values;
    return value?.unique ? value : null;
}

function overlaps(a, b) {
    for (const left of a) {
        for (const right of b) {
            if (!left || !right) continue;
            if (left === TOP || right === TOP || left === right) return true;
            // Dos parámetros pueden recibir el mismo objeto en una llamada.
            // Dos filas de una matriz de entrada tampoco tienen por qué ser
            // distintas, ni las de una copia suya, que conserva esa forma.
            if (left.family && left.family === right.family && (left.dimensions === right.dimensions ||
                left.dimensions == null || right.dimensions == null)) return true;
        }
    }
    return false;
}

/** El arreglo de entrada, o el que se creó, y las posiciones que llevan a una región suya. */
function pathOf(region) {
    const path = [];
    let root = region;
    for (; root.owner; root = root.owner) path.unshift(root.index);
    return { root, path };
}

/** Dentro del mismo arreglo, una región es la otra o está dentro de ella. */
function isRelated(a, b) {
    const [left, right] = [pathOf(a), pathOf(b)];
    return left.root === right.root && left.path.every((index, depth) =>
        depth >= right.path.length || index === right.path[depth] || index === ANY || right.path[depth] === ANY);
}

function indexOf(node) {
    const index = unwrapGroup(node);
    return index?.type === T.NUMBER_LITERAL && Number.isSafeInteger(index.value)
        ? index.value : ANY;
}

/**
 * Estado persistente por punto del CFG. Las claves de texto son enlaces de
 * variables; las claves objeto, celdas de regiones, nunca nombres de usuario.
 */
class ReferenceMemory {
    /**
     * @param {any[]} parameters
     * @param {WeakSet<any>} repeated sitios que se ejecutan más de una vez
     * @param {{ globals?: Iterable<string>, isProgram?: boolean, rankOf?: (name: string) => number }} [scope]
     * `globals`: las variables globales que usa una función. `isProgram`: es el código
     * de fuera de las funciones, donde esas variables son las propias. `rankOf`: los niveles
     * de arreglos que se ven en un parámetro, aunque declare menos corchetes.
     */
    constructor(parameters, repeated, { globals = [], isProgram = false, rankOf = () => 0 } = {}) {
        this.isProgram = isProgram;
        this.globals = new Map();
        this.repeated = repeated;
        this.regions = new Map();
        this.copies = new Map();
        this.inputs = new Map();
        this.entry = new Map();
        for (const [position, parameter] of parameters.entries()) {
            const dimensions = Math.max(parameter.dimensions?.length ?? 0, rankOf(parameter.identifier.name));
            // Sin [] un argumento puede seguir siendo un arreglo en el runtime.
            // El parámetro se conserva para sustituirlo al volver al llamador;
            // no prueba por sí mismo identidad de dos valores escalares.
            const name = parameter.identifier.name;
            const region = { input: true, family: INPUT, position, name, dimensions, declared: parameter.dimensions?.length ?? 0, unique: true };
            this.inputs.set(name, region);
            this.entry.set(name, new Set([region]));
        }
        for (const name of globals) this.entry.set(name, new Set([this.globalRegion(name)]));
    }

    /** Un arreglo global visto desde una función: no se sabe qué contiene. */
    globalRegion(name) {
        if (!this.globals.has(name)) {
            this.globals.set(name, { global: name, family: INPUT, implicit: true, unique: true });
        }
        return this.globals.get(name);
    }

    /** A qué se refiere en este punto la variable global `name`. */
    global(state, name) {
        return this.isProgram ? state.get(name) ?? NONE : new Set([this.globalRegion(name)]);
    }

    /** `isBlock`: es un bloque de memoria, al que se llega con punteros, y no un arreglo. `isRepeated`: son varios. */
    allocate(node, { isBlock = false, isRepeated = false } = {}) {
        if (!this.regions.has(node)) {
            this.regions.set(node, { site: node, unique: !isRepeated && !this.repeated.has(node), isBlock });
        }
        return this.regions.get(node);
    }

    cell(owner, index) {
        if ((owner.depth ?? 0) >= MAX_DEPTH) return TOP;
        owner.cells ??= new Map();
        if (!owner.cells.has(index)) {
            owner.cells.set(index, {
                owner, index, depth: (owner.depth ?? 0) + 1,
                input: owner.input, family: owner.family, implicit: owner.implicit,
                dimensions: owner.dimensions == null ? undefined : owner.dimensions - 1,
                declared: owner.declared == null ? undefined : owner.declared - 1,
                unique: owner.unique && index !== ANY
            });
        }
        return owner.cells.get(index);
    }

    /**
     * Lo que hay en una celda que nadie escribió: la fila de una matriz de entrada o de su copia. Si la copia
     * pudo recibir punteros, quizá la misma que en el original.
     */
    initial(key) {
        if (typeof key === "string") return NONE;
        const own = key.owner.implicit || key.owner.dimensions > 1 ? new Set([key]) : NONE;
        const shared = key.owner.sharedWith ? this.cell(key.owner.sharedWith, key.index) : null;
        return shared === null ? own : shared === TOP ? UNKNOWN : union(own, this.initial(shared));
    }

    join(previous, incoming) {
        if (!previous) return incoming;
        let result = previous;
        for (const key of new Set([...previous.keys(), ...incoming.keys()])) {
            const a = previous.get(key) ?? this.initial(key);
            const b = incoming.get(key) ?? this.initial(key);
            const merged = union(a, b);
            if (merged !== a) {
                if (result === previous) result = new Map(previous);
                result.set(key, merged);
            }
        }
        return result;
    }

    read(state, owners, index) {
        let values = new Set();
        for (const owner of owners) {
            if (owner === TOP) return UNKNOWN;
            if (!owner) continue;
            const key = this.cell(owner, index);
            if (key === TOP) return UNKNOWN;
            values = union(values, state.get(key) ?? this.initial(key));
            for (const [i, slot] of owner.cells) {
                if ((index === ANY || i === ANY) && state.has(slot)) {
                    values = union(values, state.get(slot));
                }
            }
        }
        return values.size ? values : NONE;
    }

    store(state, owners, index, value) {
        for (const owner of owners) {
            if (!owner || owner === TOP) continue;
            const key = this.cell(owner, index);
            if (key === TOP) continue;
            const strong = single(owners) && index !== ANY;
            state.set(key, strong ? value : union(state.get(key) ?? this.initial(key), value));
        }
    }

    /**
     * Copiar crea un arreglo nuevo por cada uno que contiene su argumento, a cualquier
     * nivel: ninguno se comparte con el original, y los que coincidían ahí coinciden
     * también en la copia. Un puntero, en cambio, sigue llevando al mismo bloque
     * (`copied`, ver `MemoryProgram`). `isRepeated`: la llamada hace varias copias.
     */
    copy(state, source, node, { isRepeated = false } = {}) {
        const copies = new Map();
        const copyAll = regions => regions.has(TOP)
            ? UNKNOWN
            : [...regions].reduce((result, region) => union(result, new Set([region && copyOf(region)])), new Set());
        const copyOf = region => {
            if (!copies.has(region)) {
                const copy = this.allocateCopy(node, region, isRepeated);
                const cells = [...region.cells ?? []].filter(([, slot]) => state.has(slot))
                    .map(([index, slot]) => [index, state.get(slot)]);

                copies.set(region, copy);
                for (const [index, values] of cells) {
                    const own = copyAll(values);

                    this.store(state, new Set([copy]), index, node.copied?.holdsPointers ? union(own, values) : own);
                }
            }

            return copies.get(region);
        };

        if (source.has(TOP)) {
            const result = new Set([this.allocate(node, { isRepeated })]);

            this.store(state, result, ANY, UNKNOWN);
            return result;
        }

        const result = copyAll(new Set([...source].filter(region => region)));

        // La copia de un valor sin referencias conocidas también es un arreglo nuevo.
        return result.size > 0 ? result : new Set([this.allocate(node)]);
    }

    /** Lo que hace en la memoria una llamada que cambia un arreglo, que es el que devuelve. */
    change(state, call, summaries) {
        const { name } = call.identifier;
        const owners = this.value(state, call.arguments[0], summaries);
        const moved = name === S.APPEND || name === S.FILL ? NONE : this.read(state, owners, ANY);
        const stored = STORED_ARGUMENT.has(name)
            ? this.value(state, call.arguments[STORED_ARGUMENT.get(name)], summaries) : NONE;

        this.store(state, owners, ANY, union(moved, name === S.FILL ? this.fillings(state, stored, call) : stored));
        return owners;
    }

    /**
     * Lo que pone `Rellenar` en cada posición: de un arreglo, una copia distinta; cualquier otra cosa, ella misma. De lo que
     * recibe un parámetro sin `[]` no se sabe si lo es.
     */
    fillings(state, values, node) {
        const isArray = region => region === TOP || region != null && !region.isBlock && region.dimensions !== 0;
        const arrays = new Set([...values].filter(isArray));
        const others = new Set([...values].filter(region => region === TOP || !isArray(region)));

        return arrays.size === 0 ? values : union(this.copy(state, arrays, node, { isRepeated: true }), others);
    }

    /** El arreglo que crea esta llamada a partir de otro: el mismo cada vez que se analiza. */
    allocateCopy(node, source, isRepeated) {
        if (!this.copies.has(node)) {
            this.copies.set(node, new Map());
        }

        const copies = this.copies.get(node);

        if (!copies.has(source)) {
            copies.set(source, {
                site: node, family: source.family && node, implicit: source.implicit,
                // Un parámetro sin `[]` que se copia es un arreglo.
                dimensions: source.dimensions === 0 ? 1 : source.dimensions,
                declared: source.declared === 0 ? 1 : source.declared,
                sharedWith: node.copied?.holdsPointers ? source : null,
                unique: source.unique && !isRepeated && !this.repeated.has(node)
            });
        }

        return copies.get(source);
    }

    /** Si es un arreglo: null, si puede serlo o no. Un parámetro sin `[]` se toma como un escalar, salvo que se use como uno. */
    isArray(state, node, summaries) {
        const values = this.value(new Map(state), node, summaries);

        return !hasArray(values) ? false : [...values].every(isSurelyArray) ? true : null;
    }

    /** ¿Alguna posición puede tener otro arreglo? */
    holdsArrays(state, node, summaries) {
        const local = new Map(state);

        return hasArray(this.read(local, this.value(local, node, summaries), ANY));
    }

    value(state, source, summaries, receiver = false) {
        const node = unwrapGroup(source);
        if (typeof node === "string") return state.get(node) ?? NONE;
        switch (node?.type) {
            case T.IDENTIFIER:
                return state.get(node.name) ?? NONE;
            case T.BINARY_EXPRESSION:
                // Con `p + 1` se llega al bloque de `p`, pero no a la misma posición.
                return node.movesPointer && [node.left, node.right]
                    .some(side => [...this.value(state, side, summaries)].some(Boolean)) ? UNKNOWN : NONE;
            case T.LOGICAL_EXPRESSION:
                // `A o []` da uno de los dos.
                return union(this.value(state, node.left, summaries), this.value(state, node.right, summaries));
            case T.ACCESS: {
                // Lo que se lee con un puntero puede ser otro a cualquier bloque.
                if (node.identifier.name === MemoryName.CONTENTS) return UNKNOWN;
                let values = state.get(node.identifier.name) ?? NONE;
                const indexes = receiver ? node.indexes.slice(0, -1) : node.indexes;
                for (const item of indexes) {
                    values = this.read(state, values, indexOf(item));
                }
                return values;
            }
            case T.ARRAY_EXPRESSION: {
                const result = new Set([this.allocate(node)]);
                for (const [index, item] of node.elements.entries()) {
                    const values = this.value(state, item, summaries);
                    if (values !== NONE) this.store(state, result, index, values);
                }
                return result;
            }
            case T.FUNCTION_CALL: {
                const name = node.identifier.name;
                const argument = i => this.value(state, node.arguments[i], summaries);
                if (name === S.COPY) return this.copy(state, argument(0), node);
                if (GIVING_ELEMENT.has(name)) return this.read(state, argument(0), ANY);
                if (GIVING_SAME.has(name)) return this.change(state, node, summaries);
                if (givesSameBlock(name) || name === M.RESIZE) return argument(0);
                if (givesNewBlock(name)) return new Set([this.allocate(node, { isBlock: true })]);
                if (isMemoryCall(name)) return INSIDE_BLOCK.has(name) ? UNKNOWN : NONE;
                const returns = summaries.get(name);
                if (!returns) {
                    const builtin = getStandardLibraryDefinition(name);
                    if (!builtin) return UNKNOWN;
                    return builtin.returnType === "array" ? new Set([this.allocate(node)]) : NONE;
                }

                const instantiate = region => {
                    if (!region) return NONE;
                    if (region === TOP) return UNKNOWN;
                    if (region.family === INPUT) {
                        return region.owner
                            ? this.read(state, instantiate(region.owner), region.index)
                            : region.input ? argument(region.position) : this.global(state, region.global);
                    }
                    // Al volver, una asignación local nueva no se identifica con
                    // el sitio del llamador. Su contenido puede haber escapado.
                    const fresh = new Set([this.allocate(node)]);
                    this.store(state, fresh, ANY, UNKNOWN);
                    return fresh;
                };
                let result = new Set();
                for (const ref of returns) result = union(result, instantiate(ref));
                return result.size ? result : NONE;
            }
            default:
                return NONE;
        }
    }

    describe(state, node, summaries, receiver = false, path = []) {
        const local = new Map(state);
        let refs = this.value(local, node, summaries, receiver);
        for (const index of path) refs = this.read(local, refs, index);
        return this.describeReferences(state, refs);
    }

    describeReferences(state, refs) {
        const names = new Set();
        const definite = new Set();
        const parameters = new Set();
        const only = single(refs);
        for (const [name, values] of state) {
            if (typeof name !== "string") continue;
            if (overlaps(values, refs)) names.add(name);
            if (only && only === single(values)) definite.add(name);
        }
        for (const [name, input] of this.inputs) {
            if (refs.has(TOP) || refs.has(input)) parameters.add(name);
        }
        // Una fila puede escapar a través de un parámetro matriz. Conservar
        // el camino para instanciarlo sobre el argumento de cada llamada.
        const rows = [];
        for (const ref of refs) {
            if (!ref?.input || !ref.owner) continue;
            const indexes = [];
            let input = ref;
            while (input.owner) {
                indexes.unshift(input.index);
                input = input.owner;
            }
            rows.push({ position: input.position, indexes });
        }
        const globals = new Set([...refs].map(ref => ref === TOP ? ANY : rootOf(ref)?.global).filter(name => name != null));
        return { names, definite, parameters, rows, globals };
    }

    /**
     * Lo que se alcanza desde un valor: también los arreglos guardados dentro. Escribir
     * en una posición sólo cambia el arreglo que la tiene.
     */
    reachable(state, refs) {
        const found = new Set(refs);
        for (const region of found) {
            for (const slot of region?.cells?.values() ?? []) {
                for (const inner of state.get(slot) ?? []) found.add(inner);
            }
        }
        return found;
    }

    /**
     * Los nombres con los que, en algún momento de la función, se lee alguna de esas
     * regiones. Dos datos de entrada se toman como arreglos distintos: así se eligen para
     * una entrada testigo.
     */
    readers(refs, valuesByName) {
        const names = new Set();
        const isOpen = values => values.has(TOP);
        for (const [name, values] of valuesByName) {
            if (isOpen(refs) || isOpen(values) || [...values].some(a => a && [...refs].some(b => b && isRelated(a, b)))) {
                names.add(name);
            }
        }
        return names;
    }

    relation(state, left, right, summaries) {
        const concrete = node => new Set([...this.value(new Map(state), node, summaries)]
            .filter(region => region?.dimensions !== 0));
        const a = concrete(left);
        const b = concrete(right);
        if (single(a) && single(a) === single(b)) return "must";
        return overlaps(a, b) ? "may" : "none";
    }

    assign(state, target, refs, summaries) {
        if (target?.type === T.IDENTIFIER) {
            if (refs.size === 1 && refs.has(null)) state.delete(target.name);
            else state.set(target.name, refs);
        } else if (target?.type === T.ACCESS) {
            const name = target.identifier.name;
            if (!state.has(name) || state.get(name) === NONE) {
                state.set(name, new Set([this.allocate(target)]));
            }
            const owners = this.value(state, target, summaries, true);
            this.store(state, owners, indexOf(target.indexes.at(-1)), refs);
        }
    }

    transfer(block, before, summaries) {
        const node = block.node;
        const state = new Map(before);
        // Las operaciones que reordenan un contenedor no crean filas; sí
        // pueden desplazar una referencia a otra posición.
        for (const call of block.astNodes) {
            if (call.type === T.FUNCTION_CALL && GIVING_SAME.has(call.identifier.name)) this.change(state, call, summaries);
        }
        if (node?.type === T.ASSIGNMENT) {
            this.assign(state, node.left, this.value(state, node.right, summaries), summaries);
        } else if (node?.type === T.READ_STATEMENT) {
            for (const target of node.identifiers ?? []) this.assign(state, target, NONE, summaries);
        }
        return state;
    }
}

export function analyzeReferenceFlow(graph, summaries, scope) {
    const memory = new ReferenceMemory(graph.node.parameters ?? [], repeatedSites(graph), scope);
    const incoming = new Map([[graph.entry, memory.entry]]);
    const pending = new Set([graph.entry]);
    let steps = 0;
    while (pending.size) {
        // En vez de publicar un punto fijo incompleto, perder precisión.
        if (++steps > graph.blocks.length * 64) return null;
        const [id] = pending;
        pending.delete(id);
        const block = graph.getBlock(id);
        const out = memory.transfer(block, incoming.get(id), summaries);
        for (const { to } of graph.successors(block)) {
            const previous = incoming.get(to);
            const merged = memory.join(previous, out);
            if (merged !== previous) {
                incoming.set(to, merged);
                pending.add(to);
            }
        }
    }

    let returns = new Set();
    for (const block of graph.blocks) {
        if (!incoming.has(block.id)) continue;
        if (block.node?.type === T.RETURN_STATEMENT && !block.node.isAbrupt) {
            const state = new Map(incoming.get(block.id));
            returns = union(returns, memory.value(state, block.node.expression, summaries));
        }
    }
    if (!returns.size || graph.predecessors(graph.exit).some(edge =>
        edge.kind !== "return" && incoming.has(edge.from)
    )) returns = union(returns, NONE);

    const valuesByName = new Map();
    for (const state of incoming.values()) {
        for (const [name, values] of state) {
            if (typeof name === "string") valuesByName.set(name, union(valuesByName.get(name) ?? NONE, values));
        }
    }
    return { memory, incoming, returns, valuesByName };
}

// Un literal dentro de un ciclo puede crear instancias diferentes en dos
// vueltas. Compartir sitio de creación permite "may", no demuestra "must".
function repeatedSites(graph) {
    const sites = new WeakSet();
    for (const edge of graph.edges) {
        if (edge.kind !== "back") continue;
        const visited = new Set([edge.to]);
        const pending = [edge.from];
        while (pending.length) {
            const id = pending.pop();
            if (visited.has(id)) continue;
            visited.add(id);
            const block = graph.getBlock(id);
            for (const node of block.astNodes) sites.add(node);
            for (const pred of graph.predecessors(id)) pending.push(pred.from);
        }
        for (const node of graph.getBlock(edge.to).astNodes) sites.add(node);
    }
    return sites;
}
