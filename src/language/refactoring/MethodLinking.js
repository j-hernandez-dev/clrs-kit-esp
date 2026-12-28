import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { RECEIVER_NAME } from "../../ast/declarations/MethodHeaderNode.js";
import { isReceiverNameOf, receiverNameOf } from "../../ast/declarations/ReceiverNames.js";
import { unwrapGroup } from "../../ast/expressions/GroupExpressionNode.js";
import { walkAST } from "../../ast/visitors/walkAST.js";
import { scanTokens } from "../../lexer/Lexer.js";
import { Identifier } from "../../lexer/tokens/Index.js";
import { isStructure, SemanticSymbolKind } from "../../semantic/SemanticSymbol.js";
import {
    ENTRY_FUNCTION_NAME, LibraryModule, MemoryFunctionName as M, MemoryTypeName
} from "../../standard-library/LibraryNames.js";
import { SourceText } from "../CommentLines.js";
import { maskComments } from "../SourceComments.js";

/**
 * Convertir una función en método de una estructura, y al revés: su firma, lo que recibe y
 * sus llamadas, `CumplirAnios(p)` ↔ `p.CumplirAnios()`.
 *
 * Una llamada que no se puede traducir se queda como está: `describe` dice en qué líneas,
 * para avisar antes, y el editor la señala después como error.
 *
 * @typedef {{
 *   name: string, structure: string|null, method: string|null, parameters: readonly string[],
 *   callLines: readonly number[], keptLines: readonly number[], receiver: string|null,
 *   obstacles: readonly { kind: "value"|"receiver"|"assigned"|"taken", line: number|null }[]
 * }} LinkableFunction
 * `structure` y `method`: las dos partes del nombre, si ya es un método. `keptLines`: las
 * llamadas que no se pueden traducir. `receiver`: el parámetro que ocuparía el lugar de `este`,
 * si lo usa. `obstacles`: lo que impide convertirla. `value`: se usa sin llamarla. `receiver`: ya
 * tiene algo que se llama `este`. `assigned`: cambia el valor de su primer parámetro, y sólo
 * impide que pase a ser `este`. `taken`: ya hay otra cosa con el nombre que tendría como función.
 *
 * @typedef {{ startOffset: number, endOffset: number, newText: string }} TextEdit `endOffset` es exclusivo
 */

/** Lo que puede ir delante de un punto tal como está. */
const RECEIVERS = new Set([N.IDENTIFIER, N.ACCESS, N.FIELD_ACCESS, N.FUNCTION_CALL, N.METHOD_CALL, N.GROUP_EXPRESSION]);
/** Lo que necesita paréntesis delante de un punto. */
const WRAPPED = new Set([N.DEREFERENCE, N.BINARY_EXPRESSION]);
const MANUAL_RESERVES = new Set([M.RESERVE, M.RESERVE_ZEROED, M.RESERVE_ALIGNED]);
const CALLS = new Set([N.FUNCTION_CALL, N.METHOD_CALL]);

const isPosition = ({ type, indexes }) => (type === N.ACCESS || type === N.FIELD_ACCESS) && indexes.length > 0;
const keyOf = ({ location }) => `${location.startLine}:${location.startColumn}`;

export class MethodLinking {
    #text;
    #code;
    #model;
    #structures;
    /** Lo que se sabe de cada función del nivel principal, por su declaración. */
    #functions = new Map();
    /** Lo que se asigna a cada variable. */
    #assigned = new Map();

    /**
     * @param {{ ast: any, semanticModel: any, sourceCode: string }} document
     * `ast`: el del documento, sin lo que incluye. El modelo puede ser el del programa enlazado.
     */
    constructor({ ast, semanticModel, sourceCode }) {
        this.#text = new SourceText(sourceCode);
        this.#code = maskComments(sourceCode);
        this.#model = semanticModel;
        this.#structures = new Set(ast.structures.map(({ identifier }) => identifier.name));

        for (const declaration of ast.statements) {
            if (declaration.type !== N.FUNCTION_DECLARATION || declaration.identifier.name === ENTRY_FUNCTION_NAME) { continue; }

            this.#functions.set(declaration, {
                declaration, symbol: semanticModel.getSymbol(declaration.identifier), calls: new Map(), names: new Set(),
                /** Dónde se usa lo que pasaría a ser `este`, o el propio `este`. */
                receivers: new Map(), assigned: null, value: null, ownReceiver: null
            });
        }
        this.#collect(ast.statements);
    }

    /** @returns {LinkableFunction[]} en el orden del archivo */
    describe() {
        const names = [...this.#functions.keys()].map(({ identifier }) => identifier.name);

        // Mientras haya dos con el mismo nombre no se sabe a cuál se llama.
        return [...this.#functions.values()]
            .filter(({ declaration: { identifier } }) => names.filter(name => name === identifier.name).length === 1)
            .map(known => this.#describe(known));
    }

    /**
     * @param {{ structure: string|null, name: string, methods: ReadonlySet<string> }} change
     * `structure`: cómo se llama ahora, o null si es nueva. `name`: cómo se llamará. `methods`: los
     * nombres actuales de todas las funciones que serán métodos suyos.
     * @returns {{ edits: TextEdit[], headers: Map<any, { name: string, parameters: string[] }> }}
     * `edits`: separadas y de la última a la primera. `headers`: la firma nueva de cada función que cambia.
     */
    plan({ structure, name, methods }) {
        const edits = [];
        const headers = new Map();
        const replace = (startOffset, endOffset, newText, outer = 0) => { edits.push({ startOffset, endOffset, newText, outer }); };

        for (const known of this.#functions.values()) {
            const { declaration } = known;
            const isOwn = structure !== null && declaration.method?.structure.name === structure;
            const isMethod = methods.has(declaration.identifier.name);

            if (isMethod && isOwn && name !== structure) {
                const { startOffset, endOffset } = this.#range(declaration.method.structure);

                replace(startOffset, endOffset, name);
                headers.set(declaration, { name: `${name}.${declaration.method.name.name}`, parameters: parameterNames(declaration) });
            } else if (isMethod && !isOwn && declaration.method === null) {
                headers.set(declaration, this.#link(known, name, replace));
            } else if (!isMethod && isOwn) {
                headers.set(declaration, this.#unlink(known, replace));
            }
        }

        return { edits: mergeEdits(edits), headers };
    }

    // --- Lo que hay en el programa ---------------------------------------------------------

    #collect(statements) {
        const bySymbol = new Map([...this.#functions.values()].map(known => [known.symbol, known]));

        for (const statement of statements) {
            const owner = this.#functions.get(statement) ?? null;

            walkAST(statement, (node, _function, parent) => {
                if (node.type === N.METHOD_CALL) { this.#collectMethodCall(node, owner); }
                if (node.type === N.ASSIGNMENT && node.left.type === N.IDENTIFIER) {
                    const symbol = this.#model.getSymbol(node.left);

                    this.#assigned.set(symbol, [...this.#assigned.get(symbol) ?? [], node.right]);
                }
                if (node.type !== N.IDENTIFIER) { return; }

                const symbol = this.#model.getSymbol(node);

                if (owner !== null) { this.#collectName(owner, node, symbol, parent); }

                const known = bySymbol.get(symbol);

                if (known === undefined || node === known.declaration.identifier) { return; }
                if (parent?.type === N.FUNCTION_CALL && parent.identifier === node) {
                    known.calls.set(keyOf(parent), { node: parent, isCertain: true });
                } else {
                    known.value ??= node.location.startLine;
                }
            });
        }
    }

    #collectName(owner, node, symbol, parent) {
        const { declaration } = owner;
        const first = declaration.method === null ? declaration.parameters[0] : declaration.method.receiver;
        const isDeclared = first !== undefined && node === first.identifier;

        owner.names.add(node.name);
        if (node.name === RECEIVER_NAME && declaration.method === null) { owner.ownReceiver ??= node.location.startLine; }
        if (isDeclared || first === undefined || symbol === null || symbol !== this.#model.getSymbol(first.identifier)) { return; }

        owner.receivers.set(keyOf(node), node);
        if ((parent?.type === N.ASSIGNMENT && parent.left === node) || parent?.type === N.READ_STATEMENT) {
            owner.assigned ??= node.location.startLine;
        }
    }

    /** A qué método se llama se sabe al ejecutar: sólo es seguro si es el único con ese nombre, o con `este`. */
    #collectMethodCall(node, owner) {
        const candidates = this.#model.methodsNamed(node.method.name);
        const own = isReceiver(node.object, this.#model) ? owner?.declaration.method?.structure.name ?? null : null;

        for (const known of this.#functions.values()) {
            const { method } = known.declaration;

            if (method?.name.name === node.method.name && (own === null || own === method.structure.name)) {
                known.calls.set(keyOf(node) + node.location.endColumn, { node, isCertain: own !== null || candidates.length === 1 });
            }
        }
    }

    #describe(known) {
        const { declaration: { identifier, method, parameters }, calls, receivers } = known;
        const receiver = method !== null && receivers.size > 0 ? this.#newReceiver(known) : null;
        const all = [...calls.values()].map(({ node, isCertain }) => ({
            line: node.location.startLine,
            isKept: !isCertain || (method === null ? this.#toMethodCall(node, "") : this.#toFunctionCall(node, "", receiver !== null)) === null
        })).sort((left, right) => left.line - right.line);
        const obstacles = [
            ["value", known.value], ["receiver", known.ownReceiver], ["assigned", known.assigned]
        ].filter(([, line]) => line !== null).map(([kind, line]) => Object.freeze({ kind, line }));

        if (method !== null && this.#model.globalScope.resolveOwn(method.name.name)?.declarations.length > 0) {
            obstacles.push(Object.freeze({ kind: "taken", line: null }));
        }

        return Object.freeze({
            name: identifier.name,
            structure: method?.structure.name ?? null,
            method: method?.name.name ?? null,
            parameters: Object.freeze(parameters.map(parameter => parameter.identifier.name + "[]".repeat(parameter.dimensions.length))),
            callLines: Object.freeze(all.map(({ line }) => line)),
            keptLines: Object.freeze(all.filter(({ isKept }) => isKept).map(({ line }) => line)),
            receiver,
            obstacles: Object.freeze(obstacles)
        });
    }

    /** El parámetro que ocupa el lugar de `este`: `persona`, con un número si ese nombre ya se usa. */
    #newReceiver({ declaration: { method }, names }) {
        const base = receiverNameOf(method.structure.name);
        const isFree = name => !names.has(name) && !this.#structures.has(name) && scanTokens(name).tokens[0].tokenType === Identifier;

        for (let number = 1; ; number += 1) {
            const name = number === 1 ? base : `${base}${number}`;

            if (isFree(name)) { return name; }
        }
    }

    // --- Lo que se escribe -------------------------------------------------------------------

    /** `CumplirAnios(persona)` → `Persona.CumplirAnios()` */
    #link(known, structure, replace) {
        const { declaration: { identifier, parameters }, calls, receivers } = known;
        const [first, second] = parameters;
        const isReceived = first !== undefined && isReceiverParameter(first, structure);
        const { startOffset } = this.#range(identifier);

        replace(startOffset, startOffset, `${structure}.`);
        if (isReceived) {
            const range = this.#range(first);

            replace(range.startOffset, second === undefined ? range.endOffset : this.#range(second).startOffset, "");
            for (const node of receivers.values()) { this.#replaceNode(node, RECEIVER_NAME, replace); }
            for (const { node } of calls.values()) { this.#replaceCall(node, this.#toMethodCall(node, identifier.name), replace); }
        }

        return { name: `${structure}.${identifier.name}`, parameters: parameterNames({ parameters }).slice(isReceived ? 1 : 0) };
    }

    /** `Persona.CumplirAnios()` → `CumplirAnios(persona)`, o sin ningún parámetro nuevo si no usa `este` */
    #unlink(known, replace) {
        const { declaration, calls, receivers } = known;
        const { method: { structure, name } } = declaration;
        const receiver = receivers.size > 0 ? this.#newReceiver(known) : null;
        const parameters = parameterNames(declaration);

        replace(this.#range(structure).startOffset, this.#range(name).startOffset, "");
        if (receiver !== null) {
            const start = this.#code.indexOf("(", this.#range(name).endOffset) + 1;

            replace(start, start, receiver + (parameters.length > 0 ? ", " : ""));
            for (const node of receivers.values()) { this.#replaceNode(node, receiver, replace); }
        }
        for (const { node, isCertain } of calls.values()) {
            if (isCertain) { this.#replaceCall(node, this.#toFunctionCall(node, name.name, receiver !== null), replace); }
        }

        return { name: name.name, parameters: receiver === null ? parameters : [receiver, ...parameters] };
    }

    #replaceNode(node, text, replace) {
        const { startOffset, endOffset } = this.#range(node);

        replace(startOffset, endOffset, text);
    }

    #replaceCall(node, edits, replace) {
        edits?.forEach(edit => replace(...edit, this.#range(node).endOffset));
    }

    /** @returns {[number, number, string][]|null} null si su primer argumento no puede ir delante de un punto */
    #toMethodCall({ identifier, arguments: [first, second], location }, name) {
        const receiver = first === undefined ? null : this.#findReceiver(first);

        if (receiver === null) { return null; }

        const { startOffset, endOffset } = this.#range(receiver);
        const [open, close] = WRAPPED.has(receiver.type) ? ["(", ")"] : ["", ""];

        return this.#withoutComments([
            [this.#range(identifier).startOffset, startOffset, open],
            [endOffset, second === undefined ? this.#closing(location) : this.#range(second).startOffset, `${close}.${name}(`]
        ]);
    }

    /** `Direccion(v[2])` es el elemento `v[2]`, y así se escribe delante de un punto. */
    #findReceiver(argument) {
        if (argument.type === N.FUNCTION_CALL && this.#isMemoryFunction(argument, M.ADDRESS) && isPosition(argument.arguments[0] ?? {})) {
            return argument.arguments[0];
        }

        return RECEIVERS.has(argument.type) || WRAPPED.has(argument.type) ? argument : null;
    }

    /** @returns {[number, number, string][]|null} null si no se sabe cómo escribir lo que va delante del punto */
    #toFunctionCall({ object, arguments: [first], location }, name, isReceived) {
        const { startOffset: start } = this.#range({ location });
        const next = first === undefined ? this.#closing(location) : this.#range(first).startOffset;

        if (!isReceived) {
            // Lo que va delante del punto desaparece: no puede ser algo que haya que ejecutar.
            return containsCall(object) ? null : this.#withoutComments([[start, next, `${name}(`]]);
        }

        const inner = unwrapGroup(object);
        const argument = WRAPPED.has(inner.type) ? inner : object;
        const isElement = isPosition(inner) ? this.#isElement(inner) : false;

        if (isElement === null) { return null; }

        const { startOffset, endOffset } = this.#range(argument);
        const [open, close] = isElement ? [`${M.ADDRESS}(`, ")"] : ["", ""];

        return this.#withoutComments([
            [start, startOffset, `${name}(${open}`],
            [endOffset, next, close + (first === undefined ? "" : ", ")]
        ]);
    }

    /**
     * Si `v[2]` es un elemento de un bloque de estructuras, y no un puntero que esté guardado ahí. Lo dice
     * lo que se asignó a la variable; null si no se sabe.
     */
    #isElement({ type, identifier, indexes }) {
        const symbol = type === N.ACCESS ? this.#model.getSymbol(identifier) : null;
        const values = symbol === null || symbol.hasKind(SemanticSymbolKind.PARAMETER) ? [] : this.#assigned.get(symbol) ?? [];

        if (values.length > 0 && values.every(({ type: kind }) => kind === N.ARRAY_EXPRESSION)) { return false; }
        if (indexes.length > 1 || values.length === 0) { return null; }

        const reserved = values.map(value => value.type === N.FUNCTION_CALL && [...MANUAL_RESERVES].some(name => this.#isMemoryFunction(value, name))
            ? value.arguments[0] : null);

        if (reserved.every(node => node?.type === N.IDENTIFIER && isStructure(this.#model.getSymbol(node)))) { return true; }

        return reserved.every(node => node?.name === MemoryTypeName.POINTER) ? false : null;
    }

    #isMemoryFunction({ identifier }, name) {
        return identifier.name === name && this.#model.getSymbol(identifier)?.library === LibraryModule.MEMORY;
    }

    /** Lo que se quita no puede llevarse un comentario. */
    #withoutComments(edits) {
        return edits.every(([start, end]) => this.#text.source.slice(start, end) === this.#code.slice(start, end)) ? edits : null;
    }

    #range({ location: { startLine, startColumn, endLine, endColumn } }) {
        return {
            startOffset: this.#text.offsetAt({ line: startLine, column: startColumn }),
            endOffset: this.#text.offsetAt({ line: endLine, column: endColumn + 1 })
        };
    }

    /** El paréntesis que cierra una llamada. */
    #closing(location) {
        return this.#range({ location }).endOffset - 1;
    }
}

const parameterNames = ({ parameters }) => parameters.map(({ identifier }) => identifier.name);

const isReceiver = (node, model) => node.type === N.IDENTIFIER && model.getSymbol(node)?.isReceiver === true;

/** Si un parámetro se llama como la estructura: `persona`, o `persona2`. Un arreglo no lo es. */
function isReceiverParameter({ identifier, dimensions }, structure) {
    return dimensions.length === 0 && isReceiverNameOf(identifier.name, structure);
}

function containsCall(value) {
    let found = false;

    walkAST(value, ({ type }) => { found ||= CALLS.has(type); });

    return found;
}

/**
 * Une las que se tocan y las ordena de la última a la primera. Dos pueden empezar en el mismo
 * sitio: lo que sólo añade va antes que lo que sustituye y, si son de una llamada dentro de otra,
 * primero la de fuera, que es la que termina después.
 *
 * @param {(TextEdit & { outer?: number })[]} edits `outer`: dónde termina la llamada a la que pertenece
 * @returns {TextEdit[]}
 */
export function mergeEdits(edits) {
    const merged = [];
    // Dentro de algo que se quita entero, como `este.amigo` en `este.amigo.Saludar()`, no hay nada
    // que cambiar. Lo que sólo añade en uno de sus extremos queda fuera.
    const isInside = (inner, whole) => inner.startOffset === inner.endOffset
        ? whole.startOffset < inner.startOffset && inner.endOffset < whole.endOffset
        : whole.startOffset <= inner.startOffset && inner.endOffset <= whole.endOffset &&
            whole.endOffset - whole.startOffset > inner.endOffset - inner.startOffset;
    const inOrder = edits.filter(edit => !edits.some(other => isInside(edit, other))).toSorted((left, right) => left.startOffset - right.startOffset || left.endOffset - right.endOffset ||
        (right.outer ?? 0) - (left.outer ?? 0));

    for (const { startOffset, endOffset, newText } of inOrder) {
        const last = merged.at(-1);

        if (last !== undefined && startOffset <= last.endOffset) {
            last.endOffset = Math.max(last.endOffset, endOffset);
            last.newText += newText;
        } else {
            merged.push({ startOffset, endOffset, newText });
        }
    }

    return merged.reverse();
}
