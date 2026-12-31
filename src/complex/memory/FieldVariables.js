import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { receivedParameters } from "../../ast/declarations/Receivers.js";
import { unwrapGroup } from "../../ast/expressions/unwrapGroup.js";
import { walkAST } from "../../ast/visitors/walkAST.js";
import { namesLibrary } from "../../semantic/SemanticSymbol.js";
import { isLibraryType, MemoryFunctionName as M, MemoryTypeName, StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { INTERNAL_NAME_MARK } from "../algebra/InternalNameMark.js";
import { givesNewBlock, givesSameBlock } from "./MemoryNames.js";

/** `este.lista.cantidad`, y no más: al recorrer una lista con recursión cada llamada añadiría otro. Una estructura que va dentro no cuenta. */
const MAXIMUM_DEPTH = 2;
/** Cuánto mide un bloque, como si fuera un campo suyo que nunca cambia. */
export const SIZE = "tamaño";
/** Un elemento cualquiera de un bloque de estructuras. */
const ELEMENT = "[]";
/** Cambian lo que hay en las posiciones de un arreglo. */
const ARRAY_WRITERS = new Set([S.APPEND, S.INSERT, S.REMOVE, S.SORT, S.REVERSE]);

/** Todo lo que recibe quien es llamado: en un método, primero aquello a lo que apunta. */
export const givenArguments = call => call.type === N.METHOD_CALL ? [call.object, ...call.arguments] : call.arguments;

/**
 * Qué campos se comportan como variables.
 *
 * `este.cantidad` es siempre el mismo valor mientras corre una función que no lo cambia, ni llama a
 * otra que pueda cambiarlo. Es entonces un dato más de los que recibe, y el analizador lo trata como
 * a cualquier parámetro: es una medida, el límite de un ciclo o, si es un puntero, un arreglo. Lo
 * mismo si sólo lo cambia ella y siempre con ese nombre.
 *
 * De un bloque de estructuras, `personas[i].edad` es un arreglo: el de todas las edades. Así representa el
 * libro los objetos, con un arreglo por atributo. Si lo que hay en cada posición es un puntero, sólo mientras
 * ninguna pueda pasar a llevar a otra estructura.
 *
 * Otro puntero puede llevar a la misma estructura. Por eso, si en ese tiempo se asigna el mismo campo
 * de cualquier otra forma, no se supone nada de él. Salvo que sea el de un bloque que se acaba de reservar: a él no
 * lleva nada de lo que ya había, y así una función que crea estructuras no cambia las de quien la llama.
 *
 * Sólo interesan los campos de los que depende el costo: los de una condición, los límites de un ciclo y
 * lo que llega a alguno de ellos, también a través de otra función. Un puntero, sólo si se usa como un
 * arreglo: a qué nodo lleva no dice cuántos hay.
 *
 * @typedef {{ symbol: any, path: ReadonlyArray<string> }} Place una variable y los campos que se siguen desde ella
 */
export class FieldVariables {
    /** Lo que hace cada función, por su declaración; el nivel principal, con null. */
    #scopes = new Map();
    /** Dónde se declara cada variable, cuántas veces se asigna y si siempre recibe un bloque recién reservado. */
    #variables = new Map();
    /** Los campos cuya dirección se toma: también se pueden cambiar con `*p`. */
    #addressed = new Set();
    /** Los que siempre son otra estructura, que va dentro: seguirlos no lleva a otro bloque. */
    #inner = new Set();
    /** Los que guardan un número, una letra o un valor lógico, y no un puntero ni otra estructura. */
    #values = new Set();
    #keys = new Map();

    /**
     * @param {any} ast
     * @param {import("../../semantic/SemanticModel.js").SemanticModel} model
     * @param {{
     *   targets: import("../../semantic/CallTargets.js").CallTargets,
     *   structures: import("../../semantic/PointedStructures.js").PointedStructures
     * }} program
     */
    constructor(ast, model, { targets, structures }) {
        this.model = model;
        this.targets = targets;
        this.structures = structures;
        this.#collectInner(model);
        walkAST(ast, (node, owner, parent) => this.#collect(node, owner, parent));
        this.#scopes.forEach((scope, owner) => {
            for (const [field, writers] of scope.written) {
                if ([...writers.values()].some(place => !this.#isNewBlock(place, owner))) { scope.changed.add(field); }
            }
        });
        for (const scope of this.#scopes.values()) { scope.below = this.#collectBelow(scope); }
        this.#solve();
        this.#scopes.forEach(scope => this.#dropRepeated(scope));
    }

    /**
     * La variable que hace las veces de `x.campo` o de `x[i].campo[j]`, con los índices que lleva, o null si no
     * interesa o no se sabe qué vale.
     *
     * @returns {{ name: string, indexes: any[] }|null}
     */
    find({ object, field, indexes }, owner) {
        return this.#findPlace(this.#extend(this.#placeOf(object), [field.name]), [...indexesWithin(object), ...indexes], owner);
    }

    /** Lo mismo para un campo de lo que se pasa a una función. */
    findGiven(argument, path, owner) {
        return this.#findPlace(this.#extend(this.#placeBehind(argument), path), indexesWithin(this.pointerIn(argument)), owner);
    }

    /** El puntero que se presta, se transfiere o se comparte: lleva al mismo bloque. */
    pointerIn(node) {
        const source = unwrapGroup(node);

        return source?.type === N.FUNCTION_CALL && givesSameBlock(source.identifier.name) && this.targets.of(source) === null
            ? this.pointerIn(source.arguments[0])
            : source;
    }

    /** Si un campo sólo se lee y se escribe como `x.campo`: no es ninguna posición de `nombre[índice]`. */
    isApart({ type, field, indexes }) {
        return type === N.FIELD_ACCESS && indexes.length === 0 && !this.#addressed.has(field.name);
    }

    /** Con cuántos índices se usa una variable, también en las funciones que la reciben. */
    dimensionsOf(identifier, owner) {
        return this.#scopeOf(owner).uses.get(this.#keyOf({ symbol: this.model.getSymbol(identifier), path: [] }))?.dimensions ?? 0;
    }

    /**
     * Los campos de lo que recibe que una función necesita conocer, como datos aparte.
     *
     * @param {any[]} declarations una, o todas aquellas a las que puede llevar una llamada
     * @returns {ReadonlyArray<{ index: number, path: ReadonlyArray<string>, name: string, dimensions: number }>}
     */
    neededBy(declarations) {
        const needed = new Map();

        for (const declaration of declarations) {
            const parameters = receivedParameters(declaration).map(({ identifier }) => this.model.getSymbol(identifier));

            for (const { symbol, path, dimensions } of this.#scopeOf(declaration).uses.values()) {
                const index = parameters.indexOf(symbol);
                const key = `${index}.${path.join(".")}`;

                if (index >= 0 && path.length > 0) {
                    needed.set(key, {
                        index, path, name: nameOfPlace({ symbol, path }), dimensions: Math.max(dimensions, needed.get(key)?.dimensions ?? 0)
                    });
                }
            }
        }

        return [...needed.values()].sort((left, right) => left.index - right.index);
    }

    /** Los campos en los que puede guardar algo alguna de esas funciones o de las que llaman; null, en todos. */
    filledBy(declarations) {
        const scopes = declarations.flatMap(declaration => [this.#scopeOf(declaration), this.#scopeOf(declaration).below]);

        return scopes.some(({ copiesStructures }) => copiesStructures) ? null : new Set(scopes.flatMap(({ filled }) => [...filled]));
    }

    /**
     * Los campos que se siguen desde un sitio que aquí recibe un puntero, con sus nombres: pasan a ser los de
     * otra estructura.
     *
     * @returns {ReadonlyArray<{ path: ReadonlyArray<string>, name: string }>} `path`: desde ese sitio
     */
    startedBy(target, owner) {
        const place = this.#placeOf(target);

        return place === null ? [] : [...this.#scopeOf(owner).uses.values()]
            .filter(({ symbol, path }) => symbol === place.symbol && path.length > place.path.length && place.path.every((field, depth) => field === path[depth]))
            .map(use => ({ path: use.path.slice(place.path.length), name: nameOfPlace(use) }));
    }

    #findPlace(place, indexes, owner) {
        return place !== null && this.#scopeOf(owner).uses.has(this.#keyOf(place)) ? { name: nameOfPlace(place), indexes } : null;
    }

    // --- Qué hace cada función -------------------------------------------------------

    #scopeOf(owner) {
        if (!this.#scopes.has(owner)) {
            this.#scopes.set(owner, {
                /**
                 * Con qué se llega a la estructura cada vez que cambia un campo, en cuáles puede cambiar uno que ya
                 * existía al llamarla, y en qué campos se guarda algo.
                 */
                written: new Map(), changed: new Set(), filled: new Set(), copiesStructures: false,
                /** Si alguna posición puede pasar a llevar a otra estructura. */
                movesElements: false,
                called: new Set(), calls: [], assignments: [], below: null,
                /** Las expresiones de las que depende el costo, y lo que se usa en ellas. */
                deciding: new Set(), returned: [], measured: [], searched: [], uses: new Map()
            });
        }

        return this.#scopes.get(owner);
    }

    /** `p.nacimiento`, si es una estructura que va dentro de `p`: está en su mismo bloque. */
    isInner({ type, field, indexes }) {
        return type === N.FIELD_ACCESS && indexes.length === 0 && this.#inner.has(field.name);
    }

    /** Si esos campos no salen del bloque de donde parten. */
    #isInBlock(path) {
        return path.every(field => this.#inner.has(field));
    }

    #collectInner({ structures }) {
        const fields = [...structures.values()].flatMap(structure => structure.fields);

        for (const { field, valueType } of fields) {
            if (!isLibraryType(valueType.name)) { this.#inner.add(field.name); }
        }
        for (const { field, valueType } of fields) {
            if (isLibraryType(valueType.name)) { this.#inner.delete(field.name); }
        }
    }

    #collect(node, owner, parent) {
        const scope = this.#scopeOf(owner);

        switch (node.type) {
            case N.PARAMETER:
                this.#variables.set(this.model.getSymbol(node.identifier), { owner, assignments: 0, isParameter: true });
                break;
            case N.STRUCTURE_FIELD:
                if (isLibraryType(node.valueType.name) && node.valueType.name !== MemoryTypeName.POINTER) { this.#values.add(node.field.name); }
                break;
            case N.ASSIGNMENT:
                // La variable de un `para` cambia en cada vuelta.
                this.#collectWrite(node.left, owner, parent?.type === N.FOR_STATEMENT ? 2 : 1, this.#givesNewBlock(node.right));
                scope.movesElements ||= this.#mayMove(pointerBehind(node.left), node.right);
                scope.assignments.push(node);
                break;
            case N.READ_STATEMENT:
                node.identifiers.forEach(target => this.#collectWrite(target, owner, 2));
                break;
            case N.WHILE_STATEMENT:
            case N.IF_STATEMENT:
                [node, ...node.elseIfBranches ?? []].forEach(({ condition }) => scope.deciding.add(condition));
                break;
            case N.FOR_STATEMENT:
                [node.initializer.right, node.condition, node.increment.right].forEach(expression => scope.deciding.add(expression));
                break;
            case N.RETURN_STATEMENT:
                scope.returned.push(node.expression);
                break;
            case N.ACCESS:
                this.#use(this.#placeOf(node.identifier), node.indexes.length, owner);
                break;
            case N.METHOD_CALL:
            case N.FUNCTION_CALL:
                this.#collectCall(node, scope);
        }
    }

    #collectWrite(target, owner, assignments, isNew = false) {
        if (target.type === N.IDENTIFIER) {
            const symbol = this.model.getSymbol(target);
            const known = this.#variables.get(symbol);

            this.#variables.set(symbol, {
                owner, isParameter: false, ...known, assignments: (known?.assignments ?? 0) + assignments, isNew: isNew && known?.isNew !== false
            });
        } else if (target.type === N.FIELD_ACCESS && target.indexes.length === 0) {
            this.#collectFieldWrite(target.field.name, this.#placeOf(target.object), this.#scopeOf(owner));
            this.#scopeOf(owner).filled.add(target.field.name);
        }
    }

    #collectFieldWrite(field, place, { written }) {
        written.set(field, (written.get(field) ?? new Map()).set(place === null ? null : this.#keyOf(place), place));
    }

    #givesNewBlock(node) {
        const source = unwrapGroup(node);

        return source?.type === N.FUNCTION_CALL && this.targets.of(source) === null && givesNewBlock(source.identifier.name);
    }

    /** `x`, o lo que lleva dentro, si esa función sólo guarda en ella bloques que acaba de reservar. */
    #isNewBlock(place, owner) {
        const variable = place !== null && this.#isInBlock(place.path) ? this.#variables.get(place.symbol) : undefined;

        return variable !== undefined && variable.owner === owner && !variable.isParameter && variable.isNew;
    }

    #collectCall(call, scope) {
        const functions = this.targets.of(call);

        scope.calls.push(call);
        for (const declaration of functions ?? call.arguments.map(argument => argument.type === N.IDENTIFIER ? this.targets.named(argument) : undefined)) {
            if (declaration !== undefined) { scope.called.add(declaration); }
        }
        if (functions !== null) { return; }

        const [place, value] = call.arguments;
        const isAny = names => names.some(name => namesLibrary(call.identifier, node => this.model.getSymbol(node), name));

        if (isAny([M.CLONE])) { scope.measured.push(place); }
        // Lo que recorre como un arreglo.
        if (isAny([M.FIND])) { scope.searched.push(place); }
        if (isAny([M.COMPARE])) { scope.searched.push(place, value); }
        // La `cantidad` de elementos con los que trabaja.
        call.arguments.slice(1).forEach(argument => scope.deciding.add(argument));
        scope.copiesStructures ||= isAny([M.COPY, M.MOVE]);
        scope.movesElements ||= isAny([M.FILL]) ? this.#mayMove(place, value) : isAny([...ARRAY_WRITERS]) && this.#mayHoldPointers(place);
        if (place?.type === N.FIELD_ACCESS && place.indexes.length === 0) {
            if (isAny([M.TRANSFER])) { this.#collectFieldWrite(place.field.name, null, scope); }
            if (isAny([M.ADDRESS])) { this.#addressed.add(place.field.name); }
        }
    }

    /** Si guardar ese valor en una posición de un bloque o de un arreglo puede cambiar a qué estructura lleva. */
    #mayMove(block, value) {
        const types = this.model.valueTypes;

        return block !== null && types.mayBePointer(types.typeOf(value)) && this.structures.structuresOf(block) === null;
    }

    #mayHoldPointers(array) {
        const types = this.model.valueTypes;

        return array?.type !== N.IDENTIFIER || types.mayBePointer(types.typeOfItems(array));
    }

    /** Lo que pueden cambiar las funciones a las que llama una, y las que llaman éstas. */
    #collectBelow({ called }) {
        const reached = new Set(called);
        const below = { functions: reached, written: new Set(), filled: new Set(), copiesStructures: false, movesElements: false };

        for (const declaration of reached) {
            const { called: next, changed, filled, copiesStructures, movesElements } = this.#scopeOf(declaration);

            next.forEach(item => reached.add(item));
            changed.forEach(field => below.written.add(field));
            filled.forEach(field => below.filled.add(field));
            below.copiesStructures ||= copiesStructures;
            below.movesElements ||= movesElements;
        }

        return below;
    }

    /**
     * Qué usa cada función en lo que decide su costo. Lo que se guarda en una variable de las que
     * decide también lo decide; lo que se pasa a una función, si allí lo hace, y lo que devuelve, si
     * decide en quien la llama. Repite hasta que nadie necesita nada más.
     */
    #solve() {
        for (let changed = true; changed;) {
            changed = false;

            for (const [owner, scope] of this.#scopes) {
                const { deciding, measured, searched, uses, assignments, calls } = scope;
                const size = deciding.size;

                for (const block of searched) { changed = this.#use(this.#placeOf(block), 1, owner) || changed; }

                for (const block of measured) { changed = this.#useGiven(block, [SIZE], 0, owner) || changed; }

                for (const expression of deciding) {
                    walkAST(expression, (node, _owner, parent) => { changed = this.#useIn(node, parent, owner) || changed; });
                }
                for (const { left, right } of assignments) {
                    const place = this.#placeOf(left);

                    if (place !== null && uses.has(this.#keyOf(place))) { deciding.add(right); }
                }
                for (const call of calls) {
                    for (const { argument, path, dimensions } of this.#usedThrough(call, owner)) {
                        if (path.length === 0) { deciding.add(argument); }
                        changed = this.#useGiven(argument, path, dimensions, owner) || changed;
                    }
                }
                changed ||= deciding.size !== size;
            }
        }
    }

    /** `x.campo` es el de la posición 0: si también se usa el de cualquiera, no es un dato aparte. */
    #dropRepeated({ uses }) {
        // `Tamano(x[i])` es el de otro bloque.
        const inPositions = [...uses.values()].filter(({ path }) => path.includes(ELEMENT) && path[path.indexOf(ELEMENT) + 1] !== SIZE);

        inPositions.forEach(({ symbol, path }) => uses.delete(this.#keyOf({ symbol, path: path.filter(field => field !== ELEMENT) })));
    }

    #useIn(node, parent, owner) {
        if (node.type === N.FUNCTION_CALL || node.type === N.METHOD_CALL) {
            return (this.targets.of(node) ?? []).map(declaration => this.#scopeOf(declaration)).map(({ deciding, returned }) => {
                const { size } = deciding;

                returned.forEach(expression => deciding.add(expression));

                return deciding.size !== size;
            }).some(Boolean);
        }
        // Es parte de un sitio más largo, como `personas[i]` en `personas[i].edad`.
        if (parent?.type === N.FIELD_ACCESS && parent.object === node) { return false; }

        return node.type === N.FIELD_ACCESS
            ? this.#use(this.#extend(this.#placeOf(node.object), [node.field.name]), indexesWithin(node.object).length + node.indexes.length, owner)
            : node.type === N.IDENTIFIER && parent?.identifier !== node ? this.#use(this.#placeOf(node), 0, owner)
                : false;
    }

    /** Lo que las funciones a las que lleva una llamada usan de sus argumentos. */
    #usedThrough(call, owner) {
        const given = givenArguments(call);

        return (this.targets.of(call) ?? []).flatMap(declaration => {
            // En una recursión que baja por `x.siguiente`, cada nivel pediría los campos del siguiente.
            const isRecursive = declaration === owner || this.#scopeOf(declaration).below.functions.has(owner);
            const parameters = receivedParameters(declaration).map(({ identifier }) => this.model.getSymbol(identifier));

            return [...this.#scopeOf(declaration).uses.values()]
                .map(({ symbol, path, dimensions }) => ({ argument: given[parameters.indexOf(symbol)], path, dimensions }))
                .filter(({ argument, path }) => argument !== undefined &&
                    !(isRecursive && path.length > 0 && (this.#placeBehind(argument)?.path.length ?? 0) > 0));
        });
    }

    #useGiven(argument, path, dimensions, owner) {
        return this.#use(this.#extend(this.#placeBehind(argument), path), indexesWithin(this.pointerIn(argument)).length + dimensions, owner);
    }

    /** @returns {boolean} si no se sabía */
    #use(place, dimensions, owner) {
        // Lo que hay en una posición es otra dimensión de lo mismo.
        if (place?.path.at(-1) === ELEMENT) { return this.#use({ ...place, path: place.path.slice(0, -1) }, dimensions, owner); }

        const { uses } = this.#scopeOf(owner);

        if (place === null || (place.path.length > 0 && !this.#isVariable(place, owner))) { return false; }
        if (dimensions === 0 && place.path.length > 0 && !this.#values.has(place.path.at(-1)) && place.path.at(-1) !== SIZE) { return false; }

        const key = this.#keyOf(place);
        const known = uses.get(key);

        if (known !== undefined && known.dimensions >= dimensions) { return false; }
        uses.set(key, { ...place, dimensions });

        return true;
    }

    // --- Sitios ------------------------------------------------------------------------

    /**
     * `x`, `x.campo` o, si es de un bloque de estructuras, `x[i]`.
     *
     * @returns {Place|null}
     */
    #placeOf(node) {
        const source = unwrapGroup(node);

        if (source?.type === N.FIELD_ACCESS && source.indexes.length < 2) {
            return this.#extend(this.#placeOf(source.object), [source.field.name, ...source.indexes.map(() => ELEMENT)]);
        }
        if (source?.type === N.ACCESS && source.indexes.length === 1) { return this.#extend(this.#placeOf(source.identifier), [ELEMENT]); }

        const symbol = source?.type === N.IDENTIFIER ? this.model.getSymbol(source) : null;

        return symbol == null ? null : { symbol, path: [] };
    }

    #placeBehind(node) {
        return this.#placeOf(this.pointerIn(node));
    }

    #extend(place, path) {
        const followed = place === null ? [] : [...place.path, ...path];
        const depth = followed.filter(field => field !== ELEMENT && !this.#inner.has(field)).length;

        // De dos en dos, como en `x[i].datos[j].clave`, harían falta matrices irregulares.
        return place === null || depth > MAXIMUM_DEPTH || followed.indexOf(ELEMENT) !== followed.lastIndexOf(ELEMENT)
            ? null
            : { symbol: place.symbol, path: followed };
    }

    /** Una variable de esa función que recibe un solo valor: siempre lleva a la misma estructura. */
    #isFixed(symbol, owner) {
        const variable = this.#variables.get(symbol);

        return variable !== undefined && variable.owner === owner && variable.assignments === (variable.isParameter ? 0 : 1);
    }

    /** @param {Place} place */
    #isVariable({ symbol, path }, owner) {
        const { written, below, copiesStructures, movesElements } = this.#scopeOf(owner);
        // Lo que recibe la función ya existía, y lo que se reserva una sola vez no es ningún otro bloque reservado.
        const isKnownBlock = this.#variables.get(symbol)?.isParameter || this.#isNewBlock({ symbol, path: [] }, owner);

        return this.#isFixed(symbol, owner) && !copiesStructures && !below.copiesStructures && path.every((field, depth) => {
            const base = this.#keyOf({ symbol, path: path.slice(0, depth) });
            const isOther = writer => isKnownBlock && this.#isInBlock(path.slice(0, depth)) && this.#isNewBlock(writer, owner);

            // El último es un arreglo, y su contenido se conoce con él.
            return field === SIZE || (field === ELEMENT ? depth === path.length - 1 || !movesElements && !below.movesElements
                : !this.#addressed.has(field) && !below.written.has(field) &&
                    [...written.get(field) ?? []].every(([writer, place]) => writer === base || isOther(place)));
        });
    }

    #keyOf({ symbol, path }) {
        if (!this.#keys.has(symbol)) { this.#keys.set(symbol, this.#keys.size); }

        return [this.#keys.get(symbol), ...path].join(".");
    }
}

/** Lo que se alcanza desde un puntero, como se escribiría en el programa: `x[].campo` es el de todas las posiciones. */
export const describePath = (pointer, path) => path.at(-1) === SIZE
    ? `${M.SIZE}(${describePath(pointer, path.slice(0, -1))})`
    : path.reduce((text, field) => field === ELEMENT ? `${text}${ELEMENT}` : `${text}.${field}`, pointer);

/** Con qué se llega a la posición de un bloque o de un arreglo; null, si el sitio no es ninguna. */
const pointerBehind = target => target.type === N.ACCESS ? target.identifier
    : target.type === N.DEREFERENCE ? target.pointer
        : target.type === N.FIELD_ACCESS && target.indexes.length > 0 ? { ...target, indexes: [] } : null;

/** Los índices que lleva el camino hasta un campo: `i` en `personas[i].edad`. */
function indexesWithin(node) {
    const source = unwrapGroup(node);

    return source?.type === N.FIELD_ACCESS ? [...indexesWithin(source.object), ...source.indexes] : source?.type === N.ACCESS ? source.indexes : [];
}

/** La marca impide que coincida con otro nombre. */
const nameOfPlace = ({ symbol, path }) => INTERNAL_NAME_MARK + describePath(symbol.name, path);
