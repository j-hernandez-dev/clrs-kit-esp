import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { receivedParameters } from "../../ast/declarations/Receivers.js";
import { unwrapGroup } from "../../ast/expressions/unwrapGroup.js";
import { describeExpression } from "../../ast/utils/ExpressionText.js";
import { CallTargets } from "../../semantic/CallTargets.js";
import { PointedStructures } from "../../semantic/PointedStructures.js";
import { createSemanticModel } from "../../semantic/createSemanticModel.js";
import { ValueType } from "../../semantic/ValueTypes.js";
import { INTERNAL_NAME_MARK, methodChoiceName } from "../algebra/InternalNameMark.js";
import { LibraryModule, MemoryFunctionName as M, StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { describePath, FieldVariables, givenArguments, SIZE } from "./FieldVariables.js";
import { givesNewBlock, givesSameBlock, MemoryName } from "./MemoryNames.js";
import { ReleaseFlow } from "./ReleaseFlow.js";

/**
 * Programa que analiza el motor de costos cuando el del usuario usa `clrs.lib.mem`.
 *
 * El motor razona con variables, arreglos y funciones. Aquí la memoria se escribe con ellos, sin que
 * ninguna instrucción cueste otra cosa:
 *
 * - Un campo que se comporta como una variable pasa a serlo (ver `FieldVariables`). Si una función lo
 *   necesita de lo que recibe, lo recibe aparte.
 * - Lo demás que se lee con un puntero es un dato que no se conoce, como `A[i]`: una posición de
 *   `MemoryName.CONTENTS`.
 * - Lo que se escribe con uno puede ser parte de cualquier bloque: lleva una llamada a
 *   `MemoryName.WRITE`, y el motor olvida lo que sabía de todos.
 * - Un método es una función que recibe también `este`. Si varios se llaman igual, se llama a una
 *   función que elige uno: cuesta entre lo que el más barato y lo que el más caro.
 * - Si se libera algo que nadie escribió y no se sabe cuánto es, lleva una llamada a
 *   `MemoryName.RELEASE`, de costo desconocido (ver `ReleaseFlow`).
 *
 * Sin la biblioteca es el mismo árbol. Basta con que se incluya: aunque el programa no use nada de ella, lo que
 * recibe una función puede ser un puntero, y `p + 1`, otro al mismo bloque. El del documento no se modifica, y lo
 * que no cambia conserva sus nodos: el modelo semántico los sigue reconociendo.
 *
 * @param {any} ast Programa.
 * @param {import("../../semantic/SemanticModel.js").SemanticModel|null} [semanticModel] el del mismo árbol. Sin él, si hace
 * falta se calcula: ningún puntero llega al motor.
 */
export function describeMemory(ast, semanticModel = null) {
    const model = semanticModel ??
        (ast.includes?.some(({ path }) => path.value === LibraryModule.MEMORY) ? createSemanticModel(ast) : null);

    return model?.valueTypes?.hasPointers ? new MemoryProgram(ast, model).program : ast;
}

/** De los métodos con un nombre, sólo aquellos a los que puede llevar la llamada. */
class KnownTargets extends CallTargets {
    #methods = new Map();

    constructor(ast, model) {
        super(ast, model);
        this.structures = new PointedStructures(ast, model, new CallTargets(ast, model));
        this.program = { targets: this, structures: this.structures };
    }

    of(call) {
        if (call.type !== N.METHOD_CALL) { return super.of(call); }
        if (!this.#methods.has(call)) { this.#methods.set(call, this.structures.chooseMethods(call)); }

        return this.#methods.get(call);
    }
}

const CONTROLS = new Set([N.IF_STATEMENT, N.WHILE_STATEMENT, N.FOR_STATEMENT]);

class MemoryProgram {
    /** Para cada nombre de método, la función que elige entre los que se llaman así. */
    #choices = new Map();

    constructor(ast, model) {
        this.model = model;
        this.targets = new KnownTargets(ast, model);
        this.fields = new FieldVariables(ast, model, this.targets.program);
        this.releases = new ReleaseFlow(ast, model, { ...this.targets.program, fields: this.fields }).unknown;

        const program = this.#rebuild(ast, null);

        this.program = withChanges(program, { statements: [...program.statements, ...this.#choices.values()] });
    }

    #rebuild(node, owner) {
        if (Array.isArray(node)) {
            const items = node.map(item => this.#rebuild(item, owner));

            return items.every((item, index) => item === node[index]) ? node : items;
        }

        switch (node?.type) {
            case undefined:
                // Una rama `sino si` no es un nodo, pero contiene dos.
                return node !== null && typeof node === "object" ? this.#copy(node, owner) : node;
            case N.PROGRAM:
            case N.BLOCK:
                return withChanges(node, { statements: [...node.statements.flatMap(statement => this.#statement(statement, owner)), ...this.#release(node)] });
            case N.FUNCTION_DECLARATION:
                return this.#function(node);
            case N.ASSIGNMENT:
                return this.#assignment(node, owner);
            case N.READ_STATEMENT:
                return withChanges(node, { identifiers: node.identifiers.map(target => this.#target(target, owner)) });
            case N.DEREFERENCE:
            case N.FIELD_ACCESS:
                return this.#variable(node, owner) ?? contents(this.#parts(node, owner), node, describeExpression(node));
            case N.METHOD_CALL:
            case N.FUNCTION_CALL:
                return this.#call(node, owner);
            case N.BINARY_EXPRESSION:
                return this.#binary(node, owner);
            default:
                return this.#copy(node, owner);
        }
    }

    /** El mismo nodo si no cambia nada de lo que contiene. */
    #copy(node, owner) {
        const changes = {};

        for (const key of Object.keys(node)) {
            const value = key === "location" ? node[key] : this.#rebuild(node[key], owner);

            if (value !== node[key]) { changes[key] = value; }
        }

        return Object.keys(changes).length === 0 ? node : withChanges(node, changes);
    }

    #statement(statement, owner) {
        const released = this.#release(statement);
        const rebuilt = this.#rebuild(statement, owner);
        const started = statement.type === N.ASSIGNMENT ? this.fields.startedBy(statement.left, owner) : [];

        // Lo que se libera es parte de la instrucción; el de una condición no cabe en ella.
        return [...(CONTROLS.has(statement.type) ? [...released, rebuilt] : [released.length === 0 ? rebuilt : withChanges(rebuilt, { released })]),
        // Si una variable o un campo reciben otra estructura, también son otros los campos que se siguen con ellos.
        ...started.map(({ name, path }) => ({
            type: N.ASSIGNMENT, left: identifier(name, statement), location: statement.location, isImplicit: true,
            right: (path[0] === SIZE ? this.#sizeOf(statement.right, owner) : null) ?? contents([], statement, name)
        }))];
    }

    /** Cuántos elementos tiene el bloque que da una expresión, o null si no se sabe. */
    #sizeOf(node, owner) {
        const source = unwrapGroup(node);
        const known = this.#given(source, [SIZE], source, owner);

        if (known !== null) { return known; }
        if (source.type !== N.FUNCTION_CALL || this.targets.of(source) !== null) { return null; }

        const { identifier: { name }, arguments: [first, count] } = source;

        return name === M.CLONE || givesSameBlock(name) ? this.#sizeOf(first, owner)
            : name !== M.RESIZE && !givesNewBlock(name) ? null
                : count === undefined ? number(1, source) : this.#rebuild(count, owner);
    }

    /** Lo que se libera con una instrucción o al terminar un bloque de código, si no se sabe cuánto es. */
    #release(node) {
        // Lo que libera una función de la biblioteca es parte de su propia llamada.
        const unknown = node.type === N.FUNCTION_CALL && this.targets.of(node) === null ? undefined : this.releases.get(node);

        return unknown === undefined ? [] : [{ ...call(MemoryName.RELEASE, [], unknown), reason: unknown.reason }];
    }

    #function(node) {
        const parameters = receivedParameters(node).map(parameter => {
            const dimensions = this.fields.dimensionsOf(parameter.identifier, node);

            return dimensions > parameter.dimensions.length ? withChanges(parameter, { dimensions: Array(dimensions).fill(null) }) : parameter;
        });

        return withChanges(node, {
            method: null, parameters: [...parameters, ...this.fields.neededBy([node]).map(field => parameterOf(field, node.identifier))], body: this.#rebuild(node.body, node)
        });
    }

    // --- Lo que se lee y se escribe con un puntero -------------------------------------

    /** `x.campo` o `x.campo[índice]`, si el campo se comporta como una variable; si no, null. */
    #variable(node, owner) {
        return node.type === N.FIELD_ACCESS ? this.#place(this.fields.find(node, owner), describeExpression(node), node, owner) : null;
    }

    /** Lo mismo para un campo de lo que se pasa a una función. */
    #given(argument, path, node, owner) {
        return this.#place(this.fields.findGiven(argument, path, owner), this.#describeGiven(argument, path), node, owner);
    }

    /** `text`: cómo se lee en el programa, para poder decirlo si es una posición de un bloque: de ellas no se sabe qué valen. */
    #place(found, text, node, owner) {
        return found === null ? null
            : found.indexes.length === 0 ? identifier(found.name, node)
                : { ...access(found.name, this.#rebuild(found.indexes, owner), node), text };
    }

    #describeGiven(argument, path) {
        return describePath(describeExpression(this.fields.pointerIn(argument)), path);
    }

    /** Lo que se calcula para llegar a un sitio. */
    #parts(node, owner) {
        return this.#rebuild(node.type === N.DEREFERENCE ? [node.pointer] : [node.object, ...node.indexes], owner);
    }

    #assignment(node, owner) {
        const { left } = node;

        if (left.type === N.IDENTIFIER || left.type === N.ACCESS) {
            const copy = this.#copy(node, owner);
            const isPointer = left.type === N.IDENTIFIER && (this.model.valueTypes.typeOf(node.right) & ValueType.POINTER) !== 0;

            // Un puntero se conoce por la variable que lo guarda, y no por la llamada que lo dio.
            return isPointer && copy.right.type === N.FUNCTION_CALL ? withChanges(copy, { right: withChanges(copy.right, { givesPointer: true }) }) : copy;
        }

        const variable = this.#variable(left, owner);
        const right = this.#rebuild(node.right, owner);

        return withChanges(node, variable !== null ? { left: variable, right }
            // Un campo no es ninguna posición de `nombre[índice]`, así que nada de lo que se sabe cambia.
            : this.fields.isApart(left) ? { left: access(MemoryName.STORED, this.#parts(left, owner), left), right }
                : { left: access(MemoryName.STORED, [], left), right: call(MemoryName.WRITE, [...this.#written(left, owner), right], node) });
    }

    /** El bloque que cambia una escritura, y después lo demás que se calcula para llegar a él. */
    #written(target, owner) {
        return target.type === N.DEREFERENCE || target.indexes.length === 0
            ? this.#parts(target, owner)
            : [contents([this.#rebuild(target.object, owner)], target, describeExpression({ ...target, indexes: [] })), ...this.#rebuild(target.indexes, owner)];
    }

    /** Lo que recibe un valor en `leer`. */
    #target(target, owner) {
        if (target.type === N.IDENTIFIER || target.type === N.ACCESS) { return this.#copy(target, owner); }

        return this.#variable(target, owner) ?? access(MemoryName.STORED, this.fields.isApart(target)
            ? this.#parts(target, owner)
            : [call(MemoryName.WRITE, this.#written(target, owner), target)], target);
    }

    /** `p + 1` es otro puntero al mismo bloque, y no un número. */
    #binary(node, owner) {
        const types = this.model.valueTypes;
        const isPointer = "+-".includes(node.operator) && [node.left, node.right].some(side => types.mayBePointer(types.typeOf(side)));
        const copy = this.#copy(node, owner);

        return isPointer ? withChanges(copy, { movesPointer: true }) : copy;
    }

    // --- Llamadas -----------------------------------------------------------------------

    #call(node, owner) {
        const functions = this.targets.of(node);
        const isMethod = node.type === N.METHOD_CALL;

        // De una biblioteca, o de una función guardada en una variable.
        if (functions === null || (!isMethod && functions[0] !== this.targets.named(node.identifier))) {
            const copy = this.#copy(node, owner);
            const reason = this.releases.get(node)?.reason;
            const name = functions === null ? node.identifier.name : null;

            return name === M.CLONE
                ? withChanges(copy, { arguments: [...copy.arguments, this.#sizeOf(node.arguments[0], owner) ?? contents([], node, "el bloque")], reason })
                : name === S.COPY || name === S.FILL ? withChanges(copy, { copied: this.#copied(node.arguments[name === S.COPY ? 0 : 1]) })
                    : reason === undefined ? copy : withChanges(copy, { reason });
        }

        const given = givenArguments(node);
        const values = [...this.#rebuild(given, owner), ...this.fields.neededBy(functions).map(({ index, path }) =>
            this.#given(given[index], path, node, owner) ?? contents([], node, this.#describeGiven(given[index], path))
        )];

        return isMethod
            ? { type: N.FUNCTION_CALL, identifier: this.#methodName(functions, node), arguments: values, location: node.location }
            : withChanges(node, { arguments: values });
    }

    /**
     * Qué puede haber en un arreglo que se copia: de un arreglo de dentro se hace otro, y un puntero sigue
     * llevando al mismo bloque.
     */
    #copied(array) {
        const types = this.model.valueTypes;
        const type = types.typeOfContents(array);
        const holdsArrays = (type & (ValueType.ARRAY | ValueType.UNKNOWN)) !== 0;

        return { holdsArrays, holdsPointers: holdsArrays || types.mayBePointer(type) };
    }

    #methodName(functions, { method }) {
        if (functions.length === 1) { return functions[0].identifier; }
        if (!this.#choices.has(method.name)) { this.#choices.set(method.name, this.#choose(functions, method)); }

        return this.#choices.get(method.name).identifier;
    }

    /** La función que llama a uno de esos métodos, sin que se sepa a cuál. */
    #choose(functions, method) {
        const { location } = functions[0];
        const needed = this.fields.neededBy(functions);
        const count = Math.max(...functions.map(declaration => receivedParameters(declaration).length));
        const own = Array.from({ length: count }, (_, index) => `${INTERNAL_NAME_MARK}${index === 0 ? "este" : `dato ${index}`}`);
        const parameters = [
            ...own.map((name, index) => parameterOf({
                name, dimensions: Math.max(...functions.map(declaration => this.#dimensionsAt(declaration, index)))
            }, method)),
            ...needed.map(field => parameterOf(field, method))
        ];
        const callTo = declaration => ({
            type: N.RETURN_STATEMENT, location, expression: {
                type: N.FUNCTION_CALL, identifier: declaration.identifier, location, arguments: [
                    ...own.slice(0, receivedParameters(declaration).length).map(name => identifier(name, method)),
                    ...this.fields.neededBy([declaration]).map(({ index, path }) =>
                        identifier(needed.find(field => field.index === index && field.path.join(".") === path.join(".")).name, method))
                ]
            }
        });
        const isThis = { type: N.BINARY_EXPRESSION, operator: "==", left: contents([], method, "este"), right: number(0, method), location };
        const block = declaration => ({ type: N.BLOCK, statements: [callTo(declaration)], location });
        const [first, ...others] = functions;

        return {
            type: N.FUNCTION_DECLARATION, identifier: identifier(methodChoiceName(method.name), method), parameters, method: null, location,
            body: {
                type: N.BLOCK, location, statements: [{
                    type: N.IF_STATEMENT, location, condition: isThis, thenBlock: block(first),
                    elseIfBranches: others.slice(0, -1).map(declaration => ({ condition: isThis, block: block(declaration), location })),
                    elseBlock: block(others.at(-1))
                }]
            }
        };
    }

    #dimensionsAt(declaration, index) {
        const parameter = receivedParameters(declaration)[index];

        return parameter === undefined ? 0 : Math.max(parameter.dimensions.length, this.fields.dimensionsOf(parameter.identifier, declaration));
    }
}

const withChanges = (node, changes) => Object.assign(Object.create(Object.getPrototypeOf(node)), node, changes);

const identifier = (name, { location }) => ({ type: N.IDENTIFIER, name, location });

const number = (value, { location }) => ({ type: N.NUMBER_LITERAL, value, location });

const access = (name, indexes, node) => ({
    type: N.ACCESS, identifier: identifier(name, node), indexes: indexes.length === 0 ? [number(0, node)] : indexes, location: node.location
});

/** Lo que se lee con un puntero. `text`: cómo está escrito. */
const contents = (parts, node, text) => ({ ...access(MemoryName.CONTENTS, parts, node), text });

const call = (name, values, node) => ({ type: N.FUNCTION_CALL, identifier: identifier(name, node), arguments: values, location: node.location });

const parameterOf = ({ name, dimensions }, node) => ({
    type: N.PARAMETER, identifier: identifier(name, node), dimensions: Array(dimensions).fill(null), location: node.location
});
