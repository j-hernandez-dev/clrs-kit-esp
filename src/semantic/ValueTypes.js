import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { StandardLibraryReturnType } from "../standard-library/StandardLibraryCatalog.js";
import { getStandardLibraryContract } from "../standard-library/StandardLibraryContracts.js";
import { isLibraryType, MemoryTypeName as T, StandardFunctionName as S } from "../standard-library/LibraryNames.js";
import { walkAST } from "../ast/visitors/walkAST.js";
import { SemanticScopeType } from "./SemanticScope.js";
import { SemanticSymbolKind as Kind } from "./SemanticSymbol.js";

/** Las clases de valor que puede tener una expresión, como un conjunto de bits. */
export const ValueType = Object.freeze({
    NUMBER: 1, STRING: 2, BOOLEAN: 4, NULL: 8, ARRAY: 16, FUNCTION: 32, UNKNOWN: 64, POINTER: 128
});

const { NUMBER, STRING, BOOLEAN, NULL, ARRAY, FUNCTION, UNKNOWN, POINTER } = ValueType;
const TYPED_VALUE = NUMBER | STRING | BOOLEAN;
const RETURN_TYPES = new Map([
    [StandardLibraryReturnType.NUMBER, NUMBER],
    [StandardLibraryReturnType.STRING, STRING],
    [StandardLibraryReturnType.BOOLEAN, BOOLEAN],
    [StandardLibraryReturnType.ARRAY, ARRAY],
    [StandardLibraryReturnType.POINTER, POINTER | NULL],
    [StandardLibraryReturnType.VOID, NULL],
    [StandardLibraryReturnType.NEVER, 0]
]);
/** Qué se lee de un campo de cada tipo; los demás guardan números. */
const FIELD_TYPES = new Map([[T.BOOLEAN, BOOLEAN], [T.CHARACTER, STRING], [T.POINTER, POINTER | NULL]]);
const COMPARISONS = new Set(["==", "!=", "<", ">", "<=", ">="]);
const KIND_NAMES = [
    [NUMBER, "un número"], [STRING, "una cadena"], [BOOLEAN, "un valor lógico"], [NULL, "NULO"], [ARRAY, "un arreglo"], [FUNCTION, "una función"]
];

/** Las clases de un conjunto, como «un número o una cadena». */
export function describeKinds(type) {
    const names = KIND_NAMES.filter(([bit]) => (type & bit) !== 0).map(([, name]) => name);

    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} o ${names.at(-1)}`;
}

/**
 * Qué clases de valor puede tener cada expresión de un programa.
 *
 * Reúne todas las asignaciones de cada nombre, sin seguir el orden en que ocurren:
 * si falta una clase, la expresión nunca la tiene. Lo que no se puede saber, como
 * un parámetro, es `UNKNOWN`.
 */
export class ValueTypes {
    /** Los usos de `nombre[índice]` del programa, cada uno con el nodo que lo contiene. */
    accesses = [];
    /** Los usos de `*`, igual. */
    dereferences = [];
    /** Los usos de `nodo.campo`, igual. */
    fieldAccesses = [];
    /** Las funciones que declara el programa, también los métodos. */
    functions = [];
    /** Las llamadas del programa. */
    calls = [];
    /** Las llamadas a métodos, cada una con el nodo que la contiene. */
    methodCalls = [];
    /** Lo que se asigna a cada nombre, lo que devuelve cada función y lo que guarda cada arreglo. */
    #values = new Map();
    #returns = new Map();
    #items = new Map();
    /** Arreglos que otra parte del programa puede cambiar sin nombrarlos. */
    #shared = new Set();
    /** Globales leídas en una función: quien incluya el archivo puede reasignarlas antes de llamarla. */
    #late = new Set();
    #types = new Map();
    /** Lo que puede haber en los campos con cada nombre, sean de la estructura que sean. */
    #fields = new Map();
    /** Los métodos con cada nombre, por su símbolo: a cuál se llama se sabe al ejecutar. */
    #methods = new Map();

    /**
     * @param {any} ast
     * @param {(node: any) => any} getSymbol
     * @param {{ hasPointers?: boolean }} [options]
     * `hasPointers`: algún archivo del programa incluye la biblioteca de memoria, así que
     * lo que no se sabe qué es, como un parámetro, puede ser un puntero.
     */
    constructor(ast, getSymbol, { hasPointers = false } = {}) {
        this.getSymbol = getSymbol;
        this.hasPointers = hasPointers;
        walkAST(ast, (node, owner, parent) => this.#collect(node, owner, parent));
        this.#solve();
    }

    /** @returns {number} un conjunto de `ValueType`; 0 si la expresión nunca llega a tener valor */
    typeOf(node) {
        switch (node?.type) {
            case N.NUMBER_LITERAL:
            case N.SCIENTIFIC_LITERAL:
            case N.UNARY:
                return NUMBER;
            case N.STRING_LITERAL:
                return STRING;
            case N.BOOLEAN_LITERAL:
            case N.LOGICAL_NOT:
                return BOOLEAN;
            case N.NULL_LITERAL:
                return NULL;
            case N.ARRAY_EXPRESSION:
                return ARRAY;
            case N.GROUP_EXPRESSION:
                return this.typeOf(node.expression);
            case N.LOGICAL_EXPRESSION:
                // `y` y `o` devuelven uno de sus operandos.
                return this.typeOf(node.left) | this.typeOf(node.right);
            case N.BINARY_EXPRESSION:
                return this.#typeOfBinary(node);
            case N.IDENTIFIER:
                return this.#typeOfName(node);
            case N.FUNCTION_CALL:
                return this.#typeOfCall(node);
            case N.ACCESS:
                return node.indexes.length === 1 ? this.typeOfItems(node.identifier) : UNKNOWN;
            case N.FIELD_ACCESS:
                return node.indexes.length === 0 ? this.typeOfField(node.field.name) : UNKNOWN;
            case N.METHOD_CALL:
                return (this.#methods.get(node.method.name) ?? []).reduce((type, method) => type | this.#typeOfResult(method), 0) || UNKNOWN;
            default:
                return UNKNOWN;
        }
    }

    /** `acceptsUnknown`: también lo que no se sabe qué es, aunque el programa no pueda tener punteros. */
    mayBePointer(type, acceptsUnknown = this.hasPointers) {
        return (type & POINTER) !== 0 || (acceptsUnknown && (type & UNKNOWN) !== 0);
    }

    /**
     * Lo que se puede leer de un campo. Vale para cualquier objeto: sólo tienen campos
     * las estructuras del programa.
     */
    typeOfField(name) {
        return this.#fields.get(name) ?? UNKNOWN;
    }

    /** Lo que puede haber en las posiciones de una variable. */
    typeOfItems(identifier) {
        const symbol = this.getSymbol(identifier);
        const type = this.#typeOfName(identifier);

        if (type === STRING) {
            return STRING | NULL;
        }

        return this.#shared.has(symbol) || (type & (UNKNOWN | POINTER)) !== 0 ? UNKNOWN : (this.#types.get(this.#items.get(symbol)) ?? 0) | NULL;
    }

    /** Lo mismo para el arreglo que da una expresión. */
    typeOfContents(node) {
        return node.type === N.GROUP_EXPRESSION ? this.typeOfContents(node.expression)
            : node.type === N.IDENTIFIER ? this.typeOfItems(node) : this.#typeOfElements(node);
    }

    #collect(node, owner, parent) {
        switch (node.type) {
            case N.ASSIGNMENT:
                this.#collectWrite(node.left, node.right);
                break;
            case N.READ_STATEMENT:
                node.identifiers.forEach(target => this.#collectWrite(target, TYPED_VALUE));
                break;
            case N.RETURN_STATEMENT:
                add(this.#returns, this.getSymbol(owner?.identifier), node.expression);
                break;
            case N.ACCESS:
                this.accesses.push({ node, parent });
                break;
            case N.DEREFERENCE:
                this.dereferences.push({ node, parent });
                break;
            case N.FIELD_ACCESS:
                this.fieldAccesses.push({ node, parent });
                break;
            case N.STRUCTURE_FIELD:
                this.#fields.set(node.field.name, (this.#fields.get(node.field.name) ?? 0) | (FIELD_TYPES.get(node.valueType.name) ?? NUMBER));
                break;
            case N.FUNCTION_DECLARATION:
                this.functions.push(node);
                break;
            case N.FUNCTION_CALL:
                this.calls.push(node);
                break;
            case N.METHOD_CALL:
                this.methodCalls.push({ node, parent });
                break;
            case N.METHOD_HEADER:
                add(this.#methods, node.name.name, this.getSymbol(node.name));
                break;
            case N.IDENTIFIER: {
                const symbol = this.getSymbol(node);

                if (owner != null && symbol?.scope?.type === SemanticScopeType.GLOBAL) {
                    this.#late.add(node);
                }

                if (!this.#onlyLooksAt(node, parent)) {
                    this.#shared.add(symbol);
                }
            }
        }
    }

    #collectWrite(target, value) {
        if (target.type === N.IDENTIFIER) {
            add(this.#values, this.getSymbol(target), value);
        } else if (target.type === N.ACCESS && target.indexes.length === 1) {
            add(this.#items, this.getSymbol(target.identifier), value);
        }
    }

    /** Un uso que no deja el arreglo en otras manos: ni otra variable ni una función pueden cambiarlo. */
    #onlyLooksAt(node, parent) {
        switch (parent?.type) {
            case N.ACCESS:
            case N.FIELD_ACCESS:
            case N.WRITE_STATEMENT:
            case N.BINARY_EXPRESSION:
            case N.LOGICAL_NOT:
            case N.FUNCTION_DECLARATION:
            case N.METHOD_HEADER:
            case N.PARAMETER:
                return true;
            case N.ASSIGNMENT:
                return parent.left === node;
            case N.FUNCTION_CALL:
                return parent.identifier === node ||
                    (parent.identifier.name === S.LENGTH && this.getSymbol(parent.identifier)?.library != null);
            default:
                return false;
        }
    }

    /** Repite hasta que ningún nombre gana otra clase: una asignación puede depender de otra. */
    #solve() {
        const sources = [
            ...[...this.#values].map(([symbol, values]) => ({ key: symbol, values, type: value => this.typeOf(value) })),
            ...[...this.#returns].map(([, values]) => ({ key: values, values, type: value => this.typeOf(value) })),
            ...[...this.#items].map(([, values]) => ({ key: values, values, type: value => this.typeOf(value) }))
        ];

        // Los literales de arreglo también dicen qué hay en sus posiciones.
        for (const [symbol, values] of [...this.#values]) {
            const items = this.#items.get(symbol) ?? [];

            this.#items.set(symbol, items);
            sources.push({ key: items, values, type: value => this.#typeOfElements(value) });
        }

        for (let changed = true; changed;) {
            changed = false;

            for (const { key, values, type } of sources) {
                const known = this.#types.get(key) ?? 0;
                const found = values.reduce((types, value) => types | (typeof value === "number" ? value : type(value)), known);

                if (found !== known) {
                    this.#types.set(key, found);
                    changed = true;
                }
            }
        }
    }

    #typeOfElements(value) {
        if (typeof value === "number") {
            return 0;
        }

        if (value.type === N.GROUP_EXPRESSION) {
            return this.#typeOfElements(value.expression);
        }

        return value.type === N.ARRAY_EXPRESSION
            ? value.elements.reduce((types, element) => types | this.typeOf(element), 0)
            : (this.typeOf(value) & (ARRAY | UNKNOWN | POINTER)) !== 0 ? UNKNOWN : 0;
    }

    #typeOfName(node) {
        const symbol = this.getSymbol(node);

        if (symbol?.isReceiver) {
            return POINTER;
        }

        // Una estructura no es un valor: ver `checkLibraryTypes`.
        if (symbol == null || this.#late.has(node) || symbol.hasKind(Kind.PARAMETER) || symbol.hasKind(Kind.STRUCTURE)) {
            return UNKNOWN;
        }

        if (symbol.hasKind(Kind.BUILTIN)) {
            // Un tipo no es un valor: ver `checkLibraryTypes`.
            return symbol.library == null || isLibraryType(symbol.name) ? UNKNOWN : FUNCTION;
        }

        if (symbol.hasKind(Kind.FUNCTION)) {
            return symbol.hasKind(Kind.VARIABLE) ? UNKNOWN : FUNCTION;
        }

        return this.#types.get(symbol) ?? 0;
    }

    #typeOfCall({ identifier }) {
        const symbol = this.getSymbol(identifier);

        if (this.#typeOfName(identifier) !== FUNCTION && symbol?.kind !== Kind.FUNCTION) {
            return UNKNOWN;
        }

        if (symbol.hasKind(Kind.BUILTIN)) {
            return RETURN_TYPES.get(getStandardLibraryContract(symbol.name)?.returnType) ?? UNKNOWN;
        }

        return symbol.hasKind(Kind.VARIABLE) ? UNKNOWN : this.#typeOfResult(symbol);
    }

    /** Lo que devuelve una función del programa. Una que termina sin `retornar` da NULO. */
    #typeOfResult(symbol) {
        return (this.#types.get(this.#returns.get(symbol)) ?? 0) | NULL;
    }

    #typeOfBinary({ operator, left, right }) {
        if (COMPARISONS.has(operator)) {
            return BOOLEAN;
        }

        const [first, second] = [this.typeOf(left), this.typeOf(right)];
        // `p + 1` y `p - 1` son punteros.
        const pointer = (operator === "+" || operator === "-") && (this.mayBePointer(first) || this.mayBePointer(second)) ? POINTER : 0;

        if (operator !== "+") {
            return NUMBER | pointer;
        }

        const isText = type => (type & (STRING | ARRAY | FUNCTION | UNKNOWN)) !== 0;
        const isNumeric = type => (type & (NUMBER | BOOLEAN | NULL | UNKNOWN)) !== 0;

        return first === 0 || second === 0 ? 0
            : pointer | (isText(first) || isText(second) ? STRING : 0) | (isNumeric(first) && isNumeric(second) ? NUMBER : 0);
    }
}

function add(map, key, value) {
    const values = map.get(key);

    if (values == null) {
        map.set(key, [value]);
    } else {
        values.push(value);
    }
}
