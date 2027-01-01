import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { receivedParameters } from "../../ast/declarations/Receivers.js";
import { unwrapGroup } from "../../ast/expressions/unwrapGroup.js";
import { describeExpression } from "../../ast/utils/ExpressionText.js";
import { walkAST } from "../../ast/visitors/walkAST.js";
import { OwnerFlow } from "../../semantic/OwnerFlow.js";
import { SemanticScopeType } from "../../semantic/SemanticScope.js";
import { isStructure } from "../../semantic/SemanticSymbol.js";
import { LibraryModule, MemoryFunctionName as M } from "../../standard-library/LibraryNames.js";
import { givenArguments } from "./FieldVariables.js";
import { givesSameBlock } from "./MemoryNames.js";

const RESERVES = new Set([M.RESERVE_OWNED, M.RESERVE_SHARED]);
/** Más vueltas que ésas a un ciclo o a las funciones que se llaman entre sí: no se supone nada. */
const MAXIMUM_ROUNDS = 24;

/**
 * Lo que alcanza una variable.
 *
 * @typedef {{ isEmpty: boolean, isForeign: boolean, isKnownByOthers: boolean, free: ReadonlySet<string> }} Held
 * `isEmpty`: no hay ningún bloque con propiedad. `isForeign`: puede haber alguno que esta llamada no reservó.
 * `isKnownByOthers`: se puede llegar a él de otra forma, como con un préstamo. `free`: los campos, como
 * `siguiente` o `lista.cabeza`, que no poseen nada.
 */

/** @type {Held} */
const NOTHING = Object.freeze({ isEmpty: true, isForeign: false, isKnownByOthers: false, free: new Set() });
/** @type {Held} */
const FOREIGN = Object.freeze({ isEmpty: false, isForeign: true, isKnownByOthers: true, free: new Set() });

/**
 * Dónde se puede liberar una cantidad de bloques que no se conoce.
 *
 * Liberar un bloque libera también los que posee: con el primer nodo, la lista entera. Pero cada uno
 * se libera una sola vez, así que hacerlo con los que reservó la propia llamada no cuesta más, en total,
 * que haberlos reservado, y ahí ya se cuenta. De los que vienen de fuera no se sabe cuántos son, salvo
 * que se vea que el bloque no posee ninguno, como un nodo que se saca de una lista.
 *
 * Recorre cada función en orden, sin conocer a quien la llama, y sigue de dónde salió lo que tiene cada
 * variable y qué campos ya no poseen nada.
 */
export class ReleaseFlow {
    /**
     * Por qué no se conoce lo que libera una instrucción o una llamada, por su nodo, y dónde está; lo que se
     * libera al terminar un bloque de código, por el suyo.
     *
     * @type {Map<any, { reason: string, location: any }>}
     */
    unknown = new Map();
    /** Lo que devuelve cada función, por su declaración; mientras no se sabe, nada. */
    #results = new Map();
    /** Los campos que pueden poseer algo en cada estructura, por su símbolo. */
    #owningPaths = new Map();
    /** Las variables de cada bloque de código que no ha terminado, del último al primero: su nombre, por su símbolo. */
    #scopes = [];
    #statement = null;
    #isSearching = true;
    #result = null;

    /**
     * @param {any} ast
     * @param {import("../../semantic/SemanticModel.js").SemanticModel} model
     * @param {{
     *   targets: import("../../semantic/CallTargets.js").CallTargets,
     *   structures: import("../../semantic/PointedStructures.js").PointedStructures,
     *   fields: import("./FieldVariables.js").FieldVariables
     * }} program
     */
    constructor(ast, model, { targets, structures, fields }) {
        this.model = model;
        this.targets = targets;
        this.structures = structures;
        this.fields = fields;
        this.owners = new OwnerFlow(ast, model);
        this.owning = this.owners.owningFields;

        // Si ningún bloque posee otro, cada uno que se libera es uno solo.
        if (this.owning.size === 0 && !this.owners.hasOwningPositions) { return; }

        this.#collect(ast);
        this.#solveResults();
        this.#isSearching = false;
        this.#run({ parameters: [], body: { type: N.BLOCK, statements: ast.statements } }, { endsHere: false });
        targets.declarations.forEach(declaration => this.#run(declaration));
    }

    // --- Las funciones -------------------------------------------------------------------

    #collect(ast) {
        /** Las estructuras que alguna vez se reservan de varias en varias. */
        this.grouped = new Set();
        this.isAnyResized = false;
        /** Un bloque compartido puede estar a la vez dentro de lo propio y de lo de fuera. */
        this.isAnyShared = false;
        /** Una función puede sacar un bloque de una variable del programa, y no de lo que recibe. */
        this.isAnyGlobal = false;

        walkAST(ast, (node, owner) => {
            if (node.type === N.IDENTIFIER) {
                const symbol = this.model.getSymbol(node);

                this.isAnyGlobal ||= owner !== null && symbol?.scope?.type === SemanticScopeType.GLOBAL && this.owners.isOwner(node);
            }
            if (node.type !== N.FUNCTION_CALL || !this.#isMemory(node)) { return; }

            const { identifier: { name }, arguments: [type, count] } = node;

            if (RESERVES.has(name) && count !== undefined && !(count.type === N.NUMBER_LITERAL && Number(count.value) === 1)) {
                this.grouped.add(this.model.getSymbol(type));
            }
            this.isAnyResized ||= name === M.RESIZE && this.owners.mayOwn(type);
            this.isAnyShared ||= name === M.RESERVE_SHARED;
        });
    }

    #solveResults() {
        for (let round = 0, changed = true; changed; round += 1) {
            changed = false;

            for (const declaration of this.targets.declarations) {
                const known = this.#results.get(declaration) ?? null;
                const found = round < MAXIMUM_ROUNDS ? this.#run(declaration) : FOREIGN;
                const result = known === null ? found : found === null ? known : join(known, found);

                if (known !== result && (known === null || !isSame(known, result))) {
                    this.#results.set(declaration, result);
                    changed = true;
                }
            }
        }
    }

    /**
     * @param {any} declaration
     * @param {{ endsHere?: boolean }} [options] `endsHere`: sus variables terminan con ella; las del programa, después
     * @returns {Held|null} lo que devuelve, o null si nunca termina
     */
    #run(declaration, { endsHere = true } = {}) {
        const state = new State();
        const variables = new Map(receivedParameters(declaration).map(({ identifier }) => [this.model.getSymbol(identifier), identifier]));

        this.#result = null;
        variables.forEach((_, symbol) => state.set(symbol, FOREIGN));
        this.#block(declaration.body, state, { variables, endsHere });
        if (state.isReachable) { this.#return(NOTHING); }

        return this.#result;
    }

    #return(held) {
        this.#result = this.#result === null ? held : join(this.#result, held);
    }

    // --- Instrucciones ---------------------------------------------------------------------

    #block(block, state, { variables = new Map(), endsHere = true } = {}) {
        const outer = this.#statement;

        this.#scopes.unshift(variables);
        for (const statement of block?.statements ?? []) {
            if (state.isReachable && statement.type !== N.FUNCTION_DECLARATION) {
                this.#statement = statement;
                this.#instruction(statement, state);
            }
        }
        if (state.isReachable && endsHere) { this.#leave(variables, block, state); }
        this.#scopes.shift();
        this.#statement = outer;
        variables.forEach((_, symbol) => state.delete(symbol));
    }

    #instruction(node, state) {
        switch (node.type) {
            case N.ASSIGNMENT:
                this.#assign(node.left, node.right, state);
                break;
            case N.IF_STATEMENT:
                this.#if(node, state);
                break;
            case N.WHILE_STATEMENT:
                this.#loop(state, turn => {
                    const { whenTrue, whenFalse } = this.#condition(node.condition, turn);

                    this.#block(node.body, whenTrue);

                    return { end: whenTrue, exit: whenFalse };
                });
                break;
            case N.FOR_STATEMENT:
                this.#read(node.initializer.right, state);
                this.#loop(state, turn => {
                    this.#read(node.condition, turn);
                    this.#read(node.increment.right, turn);

                    const exit = turn.copy();

                    turn.set(this.model.getSymbol(node.initializer.left), NOTHING);
                    this.#block(node.body, turn);

                    return { end: turn, exit };
                });
                break;
            case N.RETURN_STATEMENT: {
                const returned = unwrapGroup(node.expression);
                const symbol = returned?.type === N.IDENTIFIER ? this.model.getSymbol(returned) : null;

                // Devolver una variable entrega lo que tiene.
                if (state.has(symbol)) {
                    this.#return(state.get(symbol));
                    state.set(symbol, NOTHING);
                } else {
                    this.#return(this.#read(returned, state, { isStored: true }));
                }
                this.#scopes.forEach(variables => this.#leave(variables, node, state));
                state.isReachable = false;
                break;
            }
            case N.READ_STATEMENT:
                node.identifiers.filter(({ type }) => type === N.IDENTIFIER).forEach(target => this.#store(target, NOTHING, state));
                break;
            case N.WRITE_STATEMENT:
                node.expressions.forEach(expression => this.#read(expression, state));
                break;
            default:
                this.#read(node, state);
        }
    }

    #if({ condition, thenBlock, elseIfBranches = [], elseBlock }, state) {
        const ends = [];
        let rest = state.copy();

        for (const [test, block] of [[condition, thenBlock], ...elseIfBranches.map(branch => [branch.condition, branch.block])]) {
            const { whenTrue, whenFalse } = this.#condition(test, rest);

            this.#block(block, whenTrue);
            ends.push(whenTrue);
            rest = whenFalse;
        }
        this.#block(elseBlock, rest);
        state.replaceWith(ends.reduce(State.join, rest));
    }

    /** Busca lo que vale al comenzar cualquier vuelta y, con eso, recorre el ciclo una vez. */
    #loop(state, run) {
        const start = state.copy();
        const wasSearching = this.#isSearching;
        const result = this.#result;
        let head = start;

        this.#isSearching = true;
        for (let round = 0, isStable = false; !isStable; round += 1) {
            const next = round < MAXIMUM_ROUNDS ? State.join(start, run(head.copy()).end) : new State();

            isStable = next.equals(head);
            head = next;
        }
        this.#isSearching = wasSearching;
        this.#result = result;
        state.replaceWith(run(head.copy()).exit);
    }

    // --- Lo que se guarda y lo que se libera --------------------------------------------------

    #assign(left, right, state) {
        this.#store(left, this.#read(right, state, { isStored: true }), state);
    }

    #store(target, held, state) {
        if (target.type === N.IDENTIFIER) {
            const symbol = this.model.getSymbol(target);

            if (state.has(symbol)) {
                this.#release(target, state.get(symbol), this.#statement, `Al recibir otro valor, «${target.name}» libera su bloque`);
            } else {
                this.#scopes[0].set(symbol, target);
            }
            state.set(symbol, held);

            return;
        }

        const place = this.#placeOf(target);
        const base = this.#read(baseOf(target), state);

        [...target.indexes ?? []].forEach(index => this.#read(index, state));
        if (place === null || !this.#isFree(place, state)) {
            this.#releaseInside(target, base, `Antes de guardar, «${describeExpression(target)}» libera el bloque que tenía`);
        }
        if (target.type === N.FIELD_ACCESS && target.indexes.length === 0) {
            const { name } = target.field;

            // Con otro puntero se puede llegar a la misma estructura, y con ese campo, a otra distinta.
            state.forget(path => (path.at(-1) === name && !held.isEmpty) || path.slice(0, -1).includes(name),
                { from: place?.symbol ?? null, isOnlyHere: !base.isKnownByOthers });
            if (held.isEmpty && place !== null) { state.free(place); }
        }
        // Lo propio que guarda algo de fuera deja de serlo, también para quien lo tiene prestado.
        if (!held.isEmpty && !base.isEmpty && held.isForeign !== base.isForeign && (held.isForeign || this.isAnyShared)) { state.mix(); }
    }

    /** Terminan esas variables: `node` es la instrucción o el bloque de código con el que lo hacen. */
    #leave(variables, node, state) {
        for (const [symbol, identifier] of variables) {
            if (state.has(symbol)) {
                this.#release(identifier, state.get(symbol), node, `Al terminar, «${identifier.name}» libera su bloque`, node.type === N.BLOCK ? identifier.location : node.location);
            }
        }
    }

    /** Una variable deja de tener su bloque. */
    #release(identifier, held, node, event, location = node.location) {
        if (this.owners.isOwner(identifier) && !held.isEmpty && held.isForeign && !this.#isAlone(identifier, held)) { this.#mark(node, event, location); }
    }

    /** Lo que había en un sitio de un bloque. */
    #releaseInside(target, base, event) {
        if (this.owners.mayOwn(target) && !base.isEmpty && base.isForeign) { this.#mark(this.#statement, event); }
    }

    #mark(node, event, location = node.location) {
        if (!this.#isSearching && !this.unknown.has(node)) {
            this.unknown.set(node, { reason: `${event} y todo lo que posee, y no se sabe cuántos son.`, location });
        }
    }

    /** Si un bloque no posee ningún otro. */
    #isAlone(node, { free }) {
        const known = this.structures.structuresOf(node);
        // Si no se sabe cuál es, tiene al menos los campos que ya se usaron.
        if (known?.length === 0) { return true; }

        const candidates = known ?? (free.size === 0 ? [] : [...this.model.structures.keys()].filter(structure =>
            [...free].every(path => this.#hasPath(structure, path.split(".")))));

        return candidates.length > 0 && !this.isAnyResized &&
            candidates.every(structure => !this.grouped.has(structure) && this.#owningPathsOf(structure).every(path => free.has(path)));
    }

    /** Los campos de una estructura que pueden poseer algo, también los de las que lleva dentro: `siguiente` o `lista.cabeza`. */
    #owningPathsOf(structure) {
        if (!this.#owningPaths.has(structure)) {
            this.#owningPaths.set(structure, this.#fieldsOf(structure).flatMap(({ name, inner }) =>
                inner !== null ? this.#owningPathsOf(inner).map(path => `${name}.${path}`) : this.owning.has(name) ? [name] : []));
        }

        return this.#owningPaths.get(structure);
    }

    /** Si desde una estructura se puede seguir ese camino. A dónde lleva un puntero no se mira. */
    #hasPath(structure, [first, ...rest]) {
        const field = this.#fieldsOf(structure).find(({ name }) => name === first);

        return field !== undefined && (field.inner === null || rest.length === 0 || this.#hasPath(field.inner, rest));
    }

    /** @returns {{ name: string, inner: any }[]} `inner`: la estructura que es, si va dentro */
    #fieldsOf(structure) {
        return (this.model.structures.get(structure)?.fields ?? []).map(({ field, valueType }) => {
            const type = this.model.getSymbol(valueType);

            return { name: field.name, inner: isStructure(type) ? type : null };
        });
    }

    // --- Expresiones ----------------------------------------------------------------------------

    /**
     * @param {{ isStored?: boolean }} [options] `isStored`: su valor se guarda, se devuelve o se pasa a una función
     * @returns {Held}
     */
    #read(node, state, { isStored = false } = {}) {
        switch (node?.type) {
            case N.GROUP_EXPRESSION:
                return this.#read(node.expression, state, { isStored });
            case N.IDENTIFIER: {
                const symbol = this.model.getSymbol(node);

                // Lo que se guarda o se pasa sin transferirlo es un préstamo.
                if (isStored) { state.share(symbol); }

                return state.has(symbol) ? state.get(symbol) : FOREIGN;
            }
            case N.LOGICAL_EXPRESSION: {
                const left = this.#read(node.left, state, { isStored });
                const other = state.copy();
                const right = this.#read(node.right, other, { isStored });

                state.replaceWith(State.join(state, other));

                return join(left, right);
            }
            case N.BINARY_EXPRESSION:
                this.#read(node.left, state);
                this.#read(node.right, state);

                return NOTHING;
            case N.UNARY:
            case N.LOGICAL_NOT:
                this.#read(node.operand, state);

                return NOTHING;
            case N.ARRAY_EXPRESSION:
                node.elements.forEach(element => this.#read(element, state));

                return NOTHING;
            case N.ACCESS:
            case N.DEREFERENCE:
            case N.FIELD_ACCESS: {
                if (this.fields.isInner(node)) {
                    const { free, ...held } = this.#read(node.object, state, { isStored });
                    const start = `${node.field.name}.`;

                    // Está en el mismo bloque: de lo que no posee nada quedan los campos que son suyos.
                    return { ...held, free: new Set([...free].filter(path => path.startsWith(start)).map(path => path.slice(start.length))) };
                }

                // Con lo que se guarda o se pasa se llega a una parte de ese bloque.
                const base = this.#read(baseOf(node), state, { isStored: isStored && this.owners.mayOwn(node) });

                (node.indexes ?? []).forEach(index => this.#read(index, state));

                return base.isEmpty ? NOTHING : { ...FOREIGN, isForeign: base.isForeign };
            }
            case N.FUNCTION_CALL:
            case N.METHOD_CALL: {
                const held = this.#call(node, state);

                if (!isStored && this.owners.mayOwn(node) && !held.isEmpty && held.isForeign && !this.#isAlone(node, held)) {
                    this.#mark(this.#statement, `Nadie guarda lo que da «${describeExpression(node)}»: se libera el bloque`);
                }

                return held;
            }
            default:
                return NOTHING;
        }
    }

    #call(node, state) {
        const functions = this.targets.of(node);

        if (functions !== null) { return this.#programCall(node, functions, state); }

        const received = this.targets.receivedBy(node);

        // `Mapear(A, Cambia)` e `Intentar(Cambia, [1])` también llaman a `Cambia`.
        if (received.length > 0) {
            const filled = this.fields.filledBy(received);

            state.forget(path => filled === null || path.some(field => filled.has(field)));
        }

        return this.#libraryCall(node, state);
    }

    #programCall(node, functions, state) {
        // Lo que recibe un método también queda en otras manos.
        const given = givenArguments(node).map(argument => this.#read(argument, state, { isStored: true }));
        const isForeign = given.some(held => held.isForeign);
        const filled = functions.length === 0 ? null : this.fields.filledBy(functions);

        state.forget(path => filled === null || path.some(field => filled.has(field)));
        // Puede guardar una cosa dentro de otra.
        if ((isForeign || this.isAnyGlobal) && given.some(held => !held.isForeign && !held.isEmpty)) { state.mix(); }

        const results = functions.map(declaration => this.#results.get(declaration) ?? null).filter(result => result !== null);
        const result = results.length === 0 ? FOREIGN : results.reduce(join);

        // Lo que no reservó salió de lo que recibió.
        return { ...result, isForeign: result.isForeign && (isForeign || this.isAnyGlobal) };
    }

    #libraryCall(node, state) {
        const [first, ...rest] = node.arguments;

        if (!this.#isMemory(node)) {
            node.arguments.forEach(argument => this.#read(argument, state));

            return NOTHING;
        }

        const { name } = node.identifier;

        rest.forEach(argument => this.#read(argument, state));
        switch (name) {
            case M.RESERVE_OWNED:
            case M.RESERVE_SHARED:
                return { isEmpty: false, isForeign: false, isKnownByOthers: name === M.RESERVE_SHARED, free: this.#freeOf(this.model.getSymbol(first)) };
            case M.CLONE: {
                const held = this.#read(first, state);

                // Reservar la copia es trabajo nuevo, también si lo que se copia es propio.
                if (!held.isEmpty && !this.#isAlone(first, held)) { this.#mark(node, `«${name}» copia el bloque`); }

                return { isEmpty: held.isEmpty, isForeign: false, isKnownByOthers: this.isAnyShared, free: held.free };
            }
            case M.TRANSFER:
                return this.#take(first, state);
            case M.RELEASE:
                if (this.owners.mayOwn(first)) {
                    const held = this.#read(first, state);

                    if (!held.isEmpty && held.isForeign && !this.#isAlone(first, held)) { this.#mark(node, `«${name}» libera el bloque`); }
                    this.#take(first, state);
                }

                return NOTHING;
            case M.RESIZE: {
                const held = this.#take(first, state);

                // Al encoger se libera lo que poseían los elementos que ya no caben.
                if (this.owners.mayOwn(first) && !held.isEmpty && held.isForeign) { this.#mark(node, `Al encoger, «${name}» libera los bloques de lo que ya no cabe`); }

                return { ...held, free: new Set() };
            }
            case M.COPY:
            case M.MOVE:
            case M.FILL: {
                const held = this.#read(first, state);

                if (this.owners.mayOwn(first) && !held.isEmpty && held.isForeign) { this.#mark(node, `Antes de guardar, «${name}» libera los bloques que había`); }
                state.forget(() => true);

                return NOTHING;
            }
            default: {
                const isSame = givesSameBlock(name);
                const held = this.#read(first, state, { isStored: isSame });

                return isSame ? { ...held, isKnownByOthers: true } : NOTHING;
            }
        }
    }

    /** De una estructura recién reservada nada posee nada. */
    #freeOf(structure) {
        return isStructure(structure) ? new Set([...this.owning, ...this.#owningPathsOf(structure)]) : new Set();
    }

    /** `Transferir(sitio)`: el sitio queda sin nada. */
    #take(node, state) {
        const source = unwrapGroup(node);
        const held = this.#read(source, state);

        if (source.type === N.IDENTIFIER) {
            state.set(this.model.getSymbol(source), NOTHING);
        } else {
            const place = this.#placeOf(source);

            if (place !== null) { state.free(place); }
        }

        // Nada prestado se puede transferir.
        return { ...held, isKnownByOthers: this.isAnyShared && held.isKnownByOthers };
    }

    // --- Condiciones -------------------------------------------------------------------------------

    /** Lo que se sabe según resulte una condición: lo que vale NULO no posee nada. */
    #condition(node, state) {
        const source = unwrapGroup(node);

        switch (source?.type) {
            case N.LOGICAL_NOT: {
                const { whenTrue, whenFalse } = this.#condition(source.operand, state);

                return { whenTrue: whenFalse, whenFalse: whenTrue };
            }
            case N.LOGICAL_EXPRESSION: {
                const isAnd = source.operator === "&&";
                const left = this.#condition(source.left, state);
                const right = this.#condition(source.right, isAnd ? left.whenTrue : left.whenFalse);

                return isAnd
                    ? { whenTrue: right.whenTrue, whenFalse: State.join(left.whenFalse, right.whenFalse) }
                    : { whenTrue: State.join(left.whenTrue, right.whenTrue), whenFalse: right.whenFalse };
            }
            default: {
                this.#read(source, state);

                const other = state.copy();
                const sides = source?.type === N.BINARY_EXPRESSION ? [source.left, source.right].map(unwrapGroup) : [];
                const compared = sides.find(({ type }) => type !== N.NULL_LITERAL);

                if (compared !== undefined && sides.some(({ type }) => type === N.NULL_LITERAL)) {
                    if (source.operator === "==") { this.#assumeNull(compared, state); }
                    if (source.operator === "!=") { this.#assumeNull(compared, other); }
                }

                return { whenTrue: state, whenFalse: other };
            }
        }
    }

    #assumeNull(node, state) {
        const place = this.#placeOf(node);

        if (node.type === N.IDENTIFIER) { state.set(this.model.getSymbol(node), NOTHING); } else if (place !== null) { state.free(place); }
    }

    // --- Sitios ---------------------------------------------------------------------------------------

    #isMemory({ identifier }) {
        return this.model.getSymbol(identifier)?.library === LibraryModule.MEMORY;
    }

    /** `x.campo`: la variable y los campos que se siguen, o null. */
    #placeOf(node) {
        const source = unwrapGroup(node);

        if (source?.type !== N.FIELD_ACCESS || source.indexes.length > 0) { return null; }

        const object = unwrapGroup(source.object);
        const inner = object.type === N.IDENTIFIER ? { symbol: this.model.getSymbol(object), path: "" } : this.#placeOf(object);

        return inner === null ? null : { symbol: inner.symbol, path: inner.path === "" ? source.field.name : `${inner.path}.${source.field.name}` };
    }

    #isFree({ symbol, path }, state) {
        return state.has(symbol) && state.get(symbol).free.has(path);
    }
}

/** El puntero con el que se llega a un sitio. */
function baseOf(node) {
    return node.type === N.ACCESS ? node.identifier
        : node.type === N.DEREFERENCE ? node.pointer
            : node.indexes.length > 0 ? { ...node, indexes: [] } : node.object;
}

/** Lo que vale para los dos. Lo que no tiene ningún bloque no dice nada de sus campos. */
function join(left, right) {
    if (left === right || right.isEmpty) { return left; }
    if (left.isEmpty) { return right; }

    return {
        isEmpty: false, isForeign: left.isForeign || right.isForeign, isKnownByOthers: left.isKnownByOthers || right.isKnownByOthers,
        free: new Set([...left.free].filter(path => right.free.has(path)))
    };
}

const isSame = (left, right) => left === right || (left.isEmpty === right.isEmpty && left.isForeign === right.isForeign &&
    left.isKnownByOthers === right.isKnownByOthers &&
    left.free.size === right.free.size && [...left.free].every(path => right.free.has(path)));

/** Lo que tiene cada variable en un punto. De las que no están no se sabe nada. */
class State {
    #variables;
    isReachable;

    constructor(variables = new Map(), isReachable = true) {
        this.#variables = variables;
        this.isReachable = isReachable;
    }

    has(symbol) { return this.#variables.has(symbol); }

    get(symbol) { return this.#variables.get(symbol); }

    set(symbol, held) { this.#variables.set(symbol, held); }

    delete(symbol) { this.#variables.delete(symbol); }

    /** Un campo que ya no posee nada. */
    free({ symbol, path }) {
        const held = this.#variables.get(symbol);

        if (held !== undefined) { this.#variables.set(symbol, { ...held, free: new Set([...held.free, path]) }); }
    }

    /** Al bloque de esa variable ya se puede llegar de otra forma. */
    share(symbol) {
        const held = this.#variables.get(symbol);

        if (held !== undefined && !held.isEmpty) { this.#variables.set(symbol, { ...held, isKnownByOthers: true }); }
    }

    /**
     * Deja de saber si esos campos poseen algo. `isAffected` recibe los que se siguen.
     *
     * @param {(path: string[]) => boolean} isAffected
     * @param {{ from?: any, isOnlyHere?: boolean }} [options] `from`: la variable con la que se llega al bloque que cambia.
     * `isOnlyHere`: a ese bloque no se llega con ninguna otra
     */
    forget(isAffected, { from = null, isOnlyHere = false } = {}) {
        for (const [symbol, held] of this.#variables) {
            if (symbol !== from && (isOnlyHere || !held.isKnownByOthers)) { continue; }

            const free = [...held.free].filter(path => !isAffected(path.split(".")));

            if (free.length < held.free.size) { this.#variables.set(symbol, { ...held, free: new Set(free) }); }
        }
    }

    /** Lo propio y lo de fuera ya no se distinguen. */
    mix() {
        for (const [symbol, held] of this.#variables) {
            if (!held.isEmpty && !held.isForeign) { this.#variables.set(symbol, { ...held, isForeign: true }); }
        }
    }

    copy() { return new State(new Map(this.#variables), this.isReachable); }

    replaceWith(other) {
        this.#variables = new Map(other.#variables);
        this.isReachable = other.isReachable;
    }

    static join(left, right) {
        if (!left.isReachable) { return right.copy(); }
        if (!right.isReachable) { return left.copy(); }

        return new State(new Map([...left.#variables].filter(([symbol]) => right.#variables.has(symbol))
            .map(([symbol, held]) => [symbol, join(held, right.#variables.get(symbol))])));
    }

    equals(other) {
        return this.isReachable === other.isReachable && this.#variables.size === other.#variables.size &&
            [...this.#variables].every(([symbol, held]) => other.#variables.has(symbol) && isSame(held, other.#variables.get(symbol)));
    }
}
