import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { receivedParameters } from "../ast/declarations/Receivers.js";
import { unwrapGroup } from "../ast/expressions/unwrapGroup.js";
import { walkAST } from "../ast/visitors/walkAST.js";
import { GIVING_ELEMENT, STORED_ARGUMENT } from "../standard-library/ArrayFunctions.js";
import { LibraryModule, MemoryFunctionName as M, MemoryTypeName } from "../standard-library/LibraryNames.js";
import { isStructure } from "./SemanticSymbol.js";
import { ValueType } from "./ValueTypes.js";

const RESERVES = new Set([M.RESERVE, M.RESERVE_ZEROED, M.RESERVE_ALIGNED, M.RESERVE_OWNED, M.RESERVE_SHARED]);
/** Lo que da un puntero a lo mismo que recibe. */
const SAME = new Set([M.LEND, M.LEND_MUTABLE, M.TRANSFER, M.SHARE, M.WEAKEN, M.CLONE, M.RESIZE, M.FIND]);
/** Guardan un valor en alguna posición de un bloque o de un arreglo: el número de argumento que lo lleva. */
const STORED = new Map([[M.FILL, 1], ...STORED_ARGUMENT]);
/** No se sabe a qué lleva, como lo que recibe una función a la que nadie llama. */
const ANYTHING = Symbol("cualquiera");
/** Un bloque o un arreglo de punteros, y lo que hay en todos ellos: no se distingue de cuál es cada uno. */
const POINTERS = Symbol("punteros");
/** Un bloque de números, letras o valores lógicos. */
const VALUES = Symbol("valores");

/**
 * A qué estructuras puede llevar cada puntero del programa.
 *
 * Como `OwnerFlow`, reúne todo lo que llega a cada variable, a cada campo y a lo que devuelve cada
 * función, sin seguir el orden en que ocurre. Necesita el programa completo.
 */
export class PointedStructures {
    /** Lo que llega a cada sitio: el símbolo de una variable, el nombre de un campo, una función o `POINTERS`. */
    #found = new Map();
    /** La estructura de cada `este`. */
    #receivers = new Map();
    /** Los campos que son otra estructura, que va dentro, por su nombre: cuáles pueden ser. */
    #innerStructures = new Map();

    /**
     * @param {any} ast
     * @param {import("./SemanticModel.js").SemanticModel} model
     * @param {import("./CallTargets.js").CallTargets} targets
     */
    constructor(ast, model, targets) {
        this.model = model;
        this.targets = targets;

        const flows = this.#collect(ast);

        for (let changed = true; changed;) {
            changed = false;

            for (const { site, value } of flows) {
                const known = this.#typesAt(site);
                const { size } = known;

                (value === ANYTHING ? [ANYTHING] : this.#typesOf(value)).forEach(type => known.add(type));
                changed ||= known.size !== size;
            }
        }
    }

    /**
     * De los métodos que se llaman así, los de las estructuras a las que puede llevar el puntero.
     * Todos, si el programa no lo dice.
     *
     * @param {any} call la llamada a un método
     */
    chooseMethods(call) {
        const functions = this.targets.of(call);
        const types = this.#typesOf(call.object);

        if (types.has(ANYTHING)) { return functions; }

        const known = functions.filter(({ method }) => types.has(this.model.getSymbol(method.structure)));

        return known.length === 0 ? functions : known;
    }

    /**
     * Las estructuras a las que puede llevar; ninguna, si su bloque sólo guarda valores. Es null si el
     * programa no lo dice o puede ser un bloque de punteros.
     *
     * @returns {ReadonlyArray<any>|null} sus símbolos
     */
    structuresOf(node) {
        const types = this.#typesOf(node);

        return types.size === 0 || types.has(ANYTHING) || types.has(POINTERS) ? null : [...types].filter(type => type !== VALUES);
    }

    #typesAt(site) {
        if (!this.#found.has(site)) { this.#found.set(site, new Set()); }

        return this.#found.get(site);
    }

    #collect(ast) {
        const flows = [];
        const called = new Set();

        walkAST(ast, (node, owner) => {
            switch (node.type) {
                case N.STRUCTURE_FIELD: {
                    const inner = this.model.getSymbol(node.valueType);

                    // Un campo que es otra estructura siempre lleva a ella: va dentro.
                    if (isStructure(inner)) {
                        this.#typesAt(node.field.name).add(inner);
                        this.#innerStructures.set(node.field.name, new Set(this.#innerStructures.get(node.field.name)).add(inner));
                    }
                    break;
                }
                case N.FUNCTION_DECLARATION:
                    if (node.method != null) {
                        this.#receivers.set(this.model.getSymbol(node.method.receiver.identifier), this.model.getSymbol(node.method.structure));
                    }
                    break;
                case N.ASSIGNMENT:
                    flows.push({ site: this.#siteOf(node.left), value: node.right });
                    break;
                case N.RETURN_STATEMENT:
                    flows.push({ site: owner, value: node.expression });
                    break;
                case N.ARRAY_EXPRESSION:
                    node.elements.forEach(value => flows.push({ site: POINTERS, value }));
                    break;
                case N.METHOD_CALL:
                case N.FUNCTION_CALL:
                    if (this.targets.of(node) === null && STORED.has(node.identifier.name)) {
                        flows.push({ site: POINTERS, value: node.arguments[STORED.get(node.identifier.name)] });
                    }
                    // De lo que hay en un arreglo no se sabe a qué lleva.
                    for (const { parameters } of this.targets.receivedBy(node)) {
                        parameters.forEach(({ identifier }) => flows.push({ site: this.model.getSymbol(identifier), value: ANYTHING }));
                    }
                    for (const declaration of this.targets.of(node) ?? []) {
                        const values = node.type === N.METHOD_CALL ? [node.object, ...node.arguments] : node.arguments;

                        called.add(declaration);
                        receivedParameters(declaration).slice(0, values.length)
                            .forEach(({ identifier }, index) => flows.push({ site: this.model.getSymbol(identifier), value: values[index] }));
                    }
            }
        });

        for (const declaration of this.targets.declarations) {
            if (!called.has(declaration)) {
                declaration.parameters.forEach(({ identifier }) => flows.push({ site: this.model.getSymbol(identifier), value: ANYTHING }));
            }
        }

        return flows;
    }

    #siteOf(place) {
        return place.type === N.IDENTIFIER ? this.model.getSymbol(place)
            : place.type === N.FIELD_ACCESS && place.indexes.length === 0 ? place.field.name : POINTERS;
    }

    /** Sin nada, el puntero vale NULO o no lo es. */
    #typesOf(node) {
        const source = unwrapGroup(node);
        const { valueTypes } = this.model;
        const type = source == null ? 0 : valueTypes.typeOf(source);

        // Un número, un texto o un valor lógico no llevan a ninguna.
        if (!valueTypes.mayBePointer(type) && (type & ValueType.ARRAY) === 0) { return new Set(); }

        switch (source.type) {
            case N.IDENTIFIER: {
                const symbol = this.model.getSymbol(source);

                return this.#receivers.has(symbol) ? new Set([this.#receivers.get(symbol)]) : this.#typesAt(symbol);
            }
            case N.FIELD_ACCESS:
                return source.indexes.reduce(types => this.#elementsOf(types), this.#knownAt(source.field.name));
            case N.ACCESS:
                return source.indexes.reduce(types => this.#elementsOf(types), this.#knownAt(this.model.getSymbol(source.identifier)));
            case N.DEREFERENCE:
                return this.#elementsOf(this.#typesOf(source.pointer));
            case N.ARRAY_EXPRESSION:
                return new Set([POINTERS]);
            case N.LOGICAL_EXPRESSION:
            case N.BINARY_EXPRESSION:
                return new Set([...this.#typesOf(source.left), ...this.#typesOf(source.right)]);
            case N.METHOD_CALL:
            case N.FUNCTION_CALL:
                return this.#typesOfCall(source);
            default:
                return new Set();
        }
    }

    /** Un campo al que nadie asigna nada puede tener cualquier cosa. */
    #knownAt(site) {
        const types = this.#typesAt(site);

        return types.size === 0 ? new Set([ANYTHING]) : types;
    }

    /** Lo que hay en una posición: en un bloque de estructuras, una de ellas. */
    #elementsOf(types) {
        return new Set([...types].flatMap(type => type === POINTERS ? [...this.#knownAt(POINTERS)] : [type]));
    }

    #typesOfCall(call) {
        const functions = this.targets.of(call);

        if (functions !== null) { return new Set(functions.flatMap(declaration => [...this.#typesAt(declaration)])); }

        const { identifier: { name }, arguments: [first] } = call;

        if (this.model.getSymbol(call.identifier)?.library !== LibraryModule.MEMORY) {
            return GIVING_ELEMENT.has(name) ? this.#elementsOf(this.#typesOf(first)) : new Set([ANYTHING]);
        }
        if (SAME.has(name)) { return this.#typesOf(first); }
        if (name === M.ADDRESS) { return this.#typesOfAddress(first); }
        if (!RESERVES.has(name)) { return new Set(); }

        const type = this.model.getSymbol(first);

        return new Set([isStructure(type) ? type : first?.name === MemoryTypeName.POINTER ? POINTERS : VALUES]);
    }

    /** `Direccion(datos[2])` lleva al mismo bloque que `datos`. */
    #typesOfAddress(place) {
        switch (place?.type) {
            case N.ACCESS:
                return this.#typesOf({ ...place, indexes: place.indexes.slice(0, -1) });
            case N.FIELD_ACCESS: {
                if (place.indexes.length > 0) { return this.#typesOf({ ...place, indexes: place.indexes.slice(0, -1) }); }

                const inner = this.#innerStructures.get(place.field.name) ?? new Set();

                // La dirección de una estructura que va dentro de otra es la de ella; la de cualquier otro campo, la de un dato.
                return inner.size > 0 ? inner : new Set([POINTERS]);
            }
            default:
                return this.#typesOf(place?.pointer);
        }
    }
}
