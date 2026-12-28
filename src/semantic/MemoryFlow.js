import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { unwrapGroup } from "../ast/expressions/GroupExpressionNode.js";
import { walkAST } from "../ast/visitors/walkAST.js";
import { explainMemoryValue } from "../language/MemoryTypes.js";
import { decodeLanguageStringLiteral } from "../language/StringLiteralSemantics.js";
import { isLibraryType, MemoryFunctionName as M, TestingFunctionName as T } from "../standard-library/LibraryNames.js";
import { StandardLibraryReturnType } from "../standard-library/StandardLibraryCatalog.js";
import { getStandardLibraryContract } from "../standard-library/StandardLibraryContracts.js";
import { findSimilarName } from "../text/SimilarName.js";
import { isFromLibrary } from "./LibraryTypeRules.js";
import { EndCause, joinFacts, MemoryState, NOTHING, Ownership, UNKNOWN } from "./MemoryFacts.js";
import { isStructure } from "./SemanticSymbol.js";
import { isOnlyFunction } from "./SynchronousFunctions.js";

/** Lo que siempre fallará, o se perderá, si el programa llega a ese punto. */
export const MemoryProblem = Object.freeze({
    /** Usar una variable que ya no tiene su bloque. */
    ENDED: "ended",
    /** Usar NULO como si fuera un bloque. */
    NULL: "null",
    /** `b = a` con un bloque que tiene dueño. */
    COPY: "copy",
    /** Un campo o un método que no tiene aquello a lo que apunta esa variable. */
    MEMBER: "member",
    /** Un índice fijo fuera de un bloque de tamaño fijo. */
    INDEX: "index",
    /** Un valor fijo que no cabe en su tipo. */
    MISFIT: "misfit",
    /** Cambiar algo con un préstamo de lectura. */
    READ_ONLY: "read-only",
    /** Devolver un préstamo de una variable que termina con la función. */
    LOCAL_LOAN: "local-loan",
    /** Una reserva que nadie guarda. */
    UNSTORED: "unstored"
});

const RESERVES = new Map([
    [M.RESERVE, Ownership.MANUAL], [M.RESERVE_ZEROED, Ownership.MANUAL], [M.RESERVE_ALIGNED, Ownership.MANUAL],
    [M.RESERVE_OWNED, Ownership.OWNED], [M.RESERVE_SHARED, Ownership.SHARED]
]);
/** Las que reciben un bloque y con NULO fallan; las demás dan NULO o no hacen nada. */
const NEED_BLOCK = new Set([M.COPY, M.MOVE, M.FILL, M.COMPARE, M.FIND, M.SIZE, M.COUNT_OWNERS]);
const OWNED = new Set([Ownership.OWNED, Ownership.SHARED]);
/** Más vueltas que ésas a un ciclo o a las funciones que se llaman entre sí: no se afirma nada. */
const MAXIMUM_ROUNDS = 24;

/**
 * Sigue qué tiene cada variable en cada punto de un programa, para encontrar lo que siempre
 * fallará al llegar ahí. Sólo afirma algo si es así por todos los caminos: lo que recibe una
 * función, lo que hay en un campo y lo que cambia otra función no se sabe.
 *
 * Cada función se recorre sin conocer a quien la llama. Lo que devuelve se calcula antes, y vale
 * para todas sus llamadas.
 *
 * Una reserva manual sólo da NULO si no queda memoria: aquí se cuenta con que la hay.
 *
 * @param {any} ast
 * @param {import("./SemanticModel.js").SemanticModel} model
 * @returns {ReadonlyArray<{ kind: string, node: any, [detail: string]: any }>}
 */
export function findMemoryProblems(ast, model) {
    return model.usesMemory ? new MemoryFlow(ast, model).problems : [];
}

class MemoryFlow {
    problems = [];
    /** Lo que devuelve cada función, por su símbolo; sin nada todavía, null. */
    #results = new Map();
    #functions = [];
    /** La función que se recorre, o null en el nivel principal. */
    #current = null;
    /** Mientras se busca qué vale en todas las vueltas, no se avisa de nada. */
    #isSearching = true;

    constructor(ast, model) {
        this.model = model;

        const expected = new Set();

        walkAST(ast, node => {
            if (node.type === N.FUNCTION_DECLARATION) { this.#functions.push(node); }
            // Lo que se espera que falle en una prueba.
            if (node.type === N.FUNCTION_CALL && node.identifier.name === T.ASSERT_ERROR) { expected.add(this.#symbolOf(node.arguments[0])); }
        });
        this.#solveResults();
        this.#isSearching = false;
        this.#block(ast.statements, new MemoryState());
        for (const declaration of this.#functions) {
            if (!expected.has(this.#symbolOf(declaration.identifier))) { this.#run(declaration); }
        }
    }

    // Funciones -----------------------------------------------------------------------------

    /** Repite hasta que lo que devuelve cada función no cambia: una puede llamar a otra. */
    #solveResults() {
        for (let round = 0, changed = true; changed; round += 1) {
            changed = false;

            for (const declaration of this.#functions) {
                const symbol = this.#symbolOf(declaration.identifier);
                const known = this.#results.get(symbol) ?? null;
                const found = round < MAXIMUM_ROUNDS ? this.#run(declaration) : UNKNOWN;
                const result = known === null ? found : found === null ? known : joinFacts(known, found);

                if (JSON.stringify(describeFact(result)) !== JSON.stringify(describeFact(known))) {
                    this.#results.set(symbol, result);
                    changed = true;
                }
            }
        }
    }

    /** @returns {import("./MemoryFacts.js").MemoryFact|null} lo que devuelve, o null si nunca termina */
    #run(declaration) {
        const state = new MemoryState();
        const { method = null, parameters = [], body } = declaration;

        this.#current = { node: declaration, result: null };
        for (const { identifier } of parameters) { state.set(this.#symbolOf(identifier), { ...UNKNOWN, site: identifier }); }
        if (method !== null) {
            state.set(this.#symbolOf(method.receiver.identifier),
                { ...UNKNOWN, type: this.#symbolOf(method.structure), isNullable: false, site: method.receiver });
        }
        this.#block(body?.statements, state);
        if (state.isReachable) { this.#return(NOTHING); }

        const { result } = this.#current;

        this.#current = null;

        return result;
    }

    #return(fact) {
        const { result } = this.#current;
        // Quien llama recibe algo que no comparte con ninguna variable suya.
        const given = { ...fact, site: null, owner: null, ended: null };

        this.#current.result = result === null ? given : joinFacts(result, given);
    }

    /** Lo que da una llamada a alguna de esas funciones. */
    #resultOf(symbols, call) {
        const results = symbols.map(symbol => this.#results.get(symbol) ?? null).filter(result => result !== null);

        return symbols.length === 0 || results.length === 0 ? UNKNOWN : { ...results.reduce(joinFacts), site: call };
    }

    // Instrucciones --------------------------------------------------------------------------------

    #block(statements, state) {
        for (const statement of statements ?? []) {
            if (!state.isReachable) { return; }
            this.#statement(statement, state);
        }
    }

    #statement(node, state) {
        switch (node.type) {
            case N.ASSIGNMENT:
                this.#assignment(node, state);
                break;
            case N.IF_STATEMENT:
                this.#if(node, state);
                break;
            case N.WHILE_STATEMENT:
                this.#loop(state, turn => {
                    const { whenTrue, whenFalse } = this.#condition(node.condition, turn);

                    this.#block(node.body?.statements, whenTrue);

                    return { end: whenTrue, exit: whenFalse };
                });
                break;
            case N.FOR_STATEMENT:
                this.#for(node, state);
                break;
            case N.RETURN_STATEMENT:
                this.#returnStatement(node, state);
                break;
            case N.READ_STATEMENT:
                node.identifiers.forEach(target => {
                    if (target.type === N.IDENTIFIER) { state.set(this.#symbolOf(target), UNKNOWN); } else { this.#write(target, null, state); }
                });
                break;
            case N.WRITE_STATEMENT:
                node.expressions.forEach(expression => this.#read(expression, state));
                break;
            case N.FUNCTION_CALL:
                this.#checkStored(node, state);
                this.#read(node, state);
                break;
            case N.METHOD_CALL:
                this.#read(node, state);
        }
    }

    #assignment({ left, right }, state) {
        if (left.type !== N.IDENTIFIER) {
            this.#write(left, right, state);

            return;
        }

        const fact = this.#store(right, state);

        state.set(this.#symbolOf(left), fact);
    }

    #if({ condition, thenBlock, elseIfBranches = [], elseBlock }, state) {
        const ends = [];
        let rest = state.copy();

        for (const [test, block] of [[condition, thenBlock], ...elseIfBranches.map(branch => [branch.condition, branch.block])]) {
            const { whenTrue, whenFalse } = this.#condition(test, rest);

            this.#block(block?.statements, whenTrue);
            ends.push(whenTrue);
            rest = whenFalse;
        }
        this.#block(elseBlock?.statements, rest);
        state.replaceWith(ends.reduce(MemoryState.join, rest));
    }

    #for({ initializer, condition, body }, state) {
        this.#read(initializer.right, state);
        this.#read(condition.right, state);

        const variable = this.#symbolOf(initializer.left);

        this.#loop(state, turn => {
            const exit = turn.copy();

            // Qué valor tiene en cada vuelta no se sigue.
            for (const each of [turn, exit]) { each.set(variable, UNKNOWN); }
            this.#block(body?.statements, turn);

            return { end: turn, exit };
        });
    }

    /**
     * Busca lo que vale al comenzar cualquier vuelta y, con eso, recorre el ciclo una vez.
     *
     * @param {(turn: MemoryState) => { end: MemoryState, exit: MemoryState }} run una vuelta;
     * `exit` es como queda si el ciclo termina ahí
     */
    #loop(state, run) {
        const start = state.copy();
        const wasSearching = this.#isSearching;
        let head = start;

        this.#isSearching = true;
        for (let round = 0, isStable = false; !isStable; round += 1) {
            const next = round < MAXIMUM_ROUNDS ? MemoryState.join(start, run(head.copy()).end) : new MemoryState();

            isStable = next.equals(head);
            head = next;
        }
        this.#isSearching = wasSearching;
        state.replaceWith(run(head.copy()).exit);
    }

    #returnStatement({ expression }, state) {
        const fact = this.#read(expression, state, { isStored: true });

        if (fact.owner !== null) {
            this.#report(MemoryProblem.LOCAL_LOAN, expression, state, { owner: fact.owner.name });
        }
        this.#return(fact);
        state.isReachable = false;
    }

    // Condiciones ------------------------------------------------------------------------------------

    /** Lo que se sabe después de una condición, según resulte. */
    #condition(node, state) {
        switch (node.type) {
            case N.GROUP_EXPRESSION:
                return this.#condition(node.expression, state);
            case N.LOGICAL_NOT: {
                const { whenTrue, whenFalse } = this.#condition(node.operand, state);

                return { whenTrue: whenFalse, whenFalse: whenTrue };
            }
            case N.LOGICAL_EXPRESSION: {
                const isAnd = node.operator === "&&";
                const left = this.#condition(node.left, state);
                const right = this.#condition(node.right, isAnd ? left.whenTrue : left.whenFalse);

                return isAnd
                    ? { whenTrue: right.whenTrue, whenFalse: MemoryState.join(left.whenFalse, right.whenFalse) }
                    : { whenTrue: MemoryState.join(left.whenTrue, right.whenTrue), whenFalse: right.whenFalse };
            }
            default: {
                this.#read(node, state);

                const compared = comparedWithNull(node);
                const other = state.copy();

                if (compared === null) { return { whenTrue: state, whenFalse: other }; }

                const symbol = this.#symbolOf(compared);

                this.#assume(symbol, state, node.operator === "==");
                this.#assume(symbol, other, node.operator !== "==");

                return { whenTrue: state, whenFalse: other };
            }
        }
    }

    /** La variable vale NULO, o no. */
    #assume(symbol, state, isNull) {
        const fact = state.get(symbol);

        if (isNull) { state.set(symbol, NOTHING); } else if (fact.isNull) { state.isReachable = false; } else {
            state.set(symbol, { ...fact, isNullable: false });
        }
    }

    // Expresiones -----------------------------------------------------------------------------------------

    /**
     * Recorre una expresión en el orden en que se calcula.
     *
     * @param {{ isStored?: boolean }} [options] `isStored`: su valor se va a guardar
     * @returns {import("./MemoryFacts.js").MemoryFact}
     */
    #read(node, state, { isStored = false } = {}) {
        switch (node?.type) {
            case N.NULL_LITERAL:
                return NOTHING;
            case N.IDENTIFIER:
                return this.#use(node, state, { isStored });
            case N.GROUP_EXPRESSION:
                return this.#read(node.expression, state, { isStored });
            case N.UNARY:
            case N.LOGICAL_NOT:
                this.#read(node.operand, state);

                return UNKNOWN;
            case N.LOGICAL_EXPRESSION: {
                const { whenTrue, whenFalse } = this.#condition(node, state);

                state.replaceWith(MemoryState.join(whenTrue, whenFalse));

                return UNKNOWN;
            }
            case N.BINARY_EXPRESSION:
                return this.#binary(node, state);
            case N.ARRAY_EXPRESSION:
                node.elements.forEach(element => this.#read(element, state));

                return UNKNOWN;
            case N.FUNCTION_CALL:
                return this.#call(node, state);
            case N.METHOD_CALL:
                return this.#methodCall(node, state);
            case N.ACCESS:
                this.#element(node, state);

                return UNKNOWN;
            case N.DEREFERENCE:
                this.#target(node.pointer, state);

                return UNKNOWN;
            case N.FIELD_ACCESS:
                this.#member(node, state);
                node.indexes.forEach(index => this.#read(index, state));

                return UNKNOWN;
            default:
                return UNKNOWN;
        }
    }

    /** `p + 1` apunta a otro elemento del mismo bloque. */
    #binary({ operator, left, right }, state) {
        const [first, second] = [this.#read(left, state), this.#read(right, state)];
        const pointer = operator !== "+" && operator !== "-" ? UNKNOWN : first.type !== null ? first : second;

        return { ...UNKNOWN, type: pointer.type, site: pointer.type === null ? null : pointer.site, isNullable: pointer.type === null };
    }

    /** Un valor que se guarda. Un dueño no se copia así; `isPlace`: no va a una variable. */
    #store(node, state, { isPlace = false } = {}) {
        const fact = this.#read(node, state, { isStored: true });
        const source = unwrapGroup(node);

        if (source.type !== N.IDENTIFIER || !OWNED.has(fact.ownership) || fact.isNullable || fact.ended !== null) { return fact; }
        this.#report(MemoryProblem.COPY, source, state, { isShared: fact.ownership === Ownership.SHARED, isPlace });

        return { ...UNKNOWN, type: fact.type };
    }

    /** Una variable que se lee, sin llegar a su bloque. */
    #use(node, state, { isStored }) {
        const fact = state.get(this.#symbolOf(node));
        const { ended } = fact;
        const fails = ended?.isCertain === true && (ended.cause === EndCause.MOVED || ended.cause === EndCause.LOAN ||
            (isStored && OWNED.has(fact.ownership)));

        return fails ? this.#reject(MemoryProblem.ENDED, node, state, { ended }) : fact;
    }

    /**
     * Lo que va delante de `[ ]`, de `*` o de un punto: hace falta llegar a su bloque.
     *
     * @returns {import("./MemoryFacts.js").MemoryFact}
     */
    #target(node, state, { isWrite = false } = {}) {
        const source = unwrapGroup(node);

        if (source.type !== N.IDENTIFIER) { return this.#read(source, state); }

        const symbol = this.#symbolOf(source);
        const fact = state.get(symbol);

        if (fact.ended !== null) { return this.#reject(MemoryProblem.ENDED, source, state, { ended: fact.ended }); }
        if (fact.isNull) { return this.#reject(MemoryProblem.NULL, source, state); }
        if (isWrite && fact.ownership === Ownership.READ_LOAN) { return this.#reject(MemoryProblem.READ_ONLY, source, state); }
        if (fact.isNullable) { state.set(symbol, { ...fact, isNullable: false }); }

        return state.get(symbol);
    }

    /** `nombre[índice]…`: el elemento, si es una estructura. */
    #element({ identifier, indexes }, state, options = {}) {
        const fact = this.#target(identifier, state, options);
        const [first] = indexes;
        const index = constantOf(first)?.value;

        indexes.forEach(item => this.#read(item, state));
        if (fact.count !== null && Number.isInteger(index) && (index < 0 || index >= fact.count)) {
            this.#report(MemoryProblem.INDEX, first, state, { name: identifier.name, index, count: fact.count });
        }

        return indexes.length === 1 && typeof fact.type === "object" ? { ...UNKNOWN, type: fact.type, isNullable: fact.type === null } : UNKNOWN;
    }

    /** El puntero a la estructura que va antes de un punto. */
    #structure(object, state, options) {
        const node = unwrapGroup(object);

        switch (node.type) {
            case N.ACCESS:
                return this.#element(node, state, options);
            case N.DEREFERENCE: {
                const { type } = this.#target(node.pointer, state, options);

                return typeof type === "object" ? { ...UNKNOWN, type } : UNKNOWN;
            }
            default:
                return this.#target(node, state, options);
        }
    }

    /** `nodo.campo`: comprueba que lo tenga. Devuelve lo que se sabe de la estructura. */
    #member({ object, field, indexes }, state, options = {}) {
        const owner = this.#structure(object, state, indexes.length === 0 ? options : {});
        const fields = this.model.structures.get(owner.type)?.fields ?? [];

        if (owner.type !== null) {
            this.#checkMember(field, fields.map(item => item.field.name), state, { object, type: owner.type, isMethod: false });
        }

        return owner;
    }

    /** `names`: los campos, o los métodos, que tiene. */
    #checkMember(node, names, state, details) {
        if (!names.includes(node.name)) {
            this.#report(MemoryProblem.MEMBER, node, state, { ...details, similar: findSimilarName(node.name, names) });
        }
    }

    #methodCall(node, state) {
        const { object, method, arguments: values } = node;
        const { type } = this.#structure(object, state);
        const own = this.model.methods.get(type)?.get(method.name);

        if (type !== null) {
            this.#checkMember(method, [...this.model.methods.get(type)?.keys() ?? []], state, { object, type, isMethod: true });
        }
        values.forEach(value => this.#store(value, state));

        return this.#resultOf(own === undefined ? this.model.methodsNamed(method.name) : [own], node);
    }

    /** `nombre[índice] = valor`, `*nombre = valor` o `nombre.campo = valor`; `value` es null en `leer`. */
    #write(place, value, state) {
        let types = [];

        // Primero se lee dónde, después el valor, y al guardarlo se comprueba todo.
        switch (place.type) {
            case N.ACCESS: {
                this.#element(place, state, { isWrite: true });

                const { type } = state.get(this.#symbolOf(place.identifier));

                types = place.indexes.length === 1 && type !== null ? [type] : [];
                break;
            }
            case N.DEREFERENCE: {
                const { type } = this.#target(place.pointer, state, { isWrite: true });

                types = type === null ? [] : [type];
                break;
            }
            case N.FIELD_ACCESS: {
                const { type } = this.#member(place, state, { isWrite: true });

                place.indexes.forEach(index => this.#read(index, state));
                types = place.indexes.length > 0 ? [] : this.#fieldTypes(type, place.field.name);
            }
        }
        if (value === null) { return; }

        const constant = constantOf(value);

        this.#store(value, state, { isPlace: true });

        const problems = constant === null || !types.every(isLibraryType) ? [] : types.map(type => explainMemoryValue(type, constant.value));

        if (problems.length > 0 && !problems.includes(null)) { this.#report(MemoryProblem.MISFIT, value, state, { reason: problems[0] }); }
    }

    /** Los tipos que puede tener un campo: el de su estructura o, si no se sabe cuál es, los de todas. */
    #fieldTypes(structure, name) {
        const declarations = this.model.structures.has(structure) ? [this.model.structures.get(structure)] : [...this.model.structures.values()];

        return declarations.flatMap(({ fields }) => fields).filter(({ field }) => field.name === name).map(({ valueType }) => valueType.name);
    }

    // Llamadas -------------------------------------------------------------------------------------------------

    #call(node, state) {
        const symbol = this.#symbolOf(node.identifier);

        if (!isFromLibrary(symbol)) {
            this.#read(node.identifier, state);
            node.arguments.forEach(argument => this.#store(argument, state));

            return isOnlyFunction(symbol) ? this.#resultOf([symbol], node) : UNKNOWN;
        }

        const result = this.#libraryCall(node, state);

        if (getStandardLibraryContract(node.identifier.name)?.returnType === StandardLibraryReturnType.NEVER) { state.isReachable = false; }

        return result;
    }

    #libraryCall(node, state) {
        const { identifier: { name }, arguments: values } = node;
        const [first, ...rest] = values;
        const variable = first?.type === N.IDENTIFIER ? this.#symbolOf(first) : null;

        if (RESERVES.has(name)) {
            rest.forEach(value => this.#read(value, state));

            return this.#reserved(node, state, {
                type: this.#typeNamed(first), count: values.length < 2 ? 1 : wholeNumber(constantOf(values[1])?.value), ownership: RESERVES.get(name)
            });
        }

        switch (name) {
            case M.RELEASE:
                this.#release(first, variable, node, state);

                return NOTHING;
            case M.TRANSFER:
                return variable === null ? this.#read(first, state) : this.#transfer(first, variable, node, state);
            case M.RESIZE: {
                const fact = this.#received(first, state);

                rest.forEach(value => this.#read(value, state));
                this.#end(variable, fact, { cause: EndCause.RESIZED, location: node.location }, state);

                return this.#reserved(node, state, { type: fact.type, count: wholeNumber(constantOf(values[1])?.value), ownership: fact.ownership });
            }
            case M.CLONE: {
                const { type, count, ownership, isNull, isNullable } = this.#received(first, state);

                return { ...UNKNOWN, type, count, ownership: OWNED.has(ownership) ? ownership : null, isNull, isNullable, site: node };
            }
            case M.SHARE:
            case M.WEAKEN: {
                const { type, count, isNull, isNullable } = this.#received(first, state);

                return { ...UNKNOWN, type, count, ownership: name === M.SHARE ? Ownership.SHARED : Ownership.WEAK, isNull, isNullable, site: node };
            }
            case M.LEND:
            case M.LEND_MUTABLE: {
                const { type, count, ownership, isNull, isNullable } = this.#received(first, state);

                return {
                    ...UNKNOWN, type, count, isNull, isNullable, ownership: name === M.LEND ? Ownership.READ_LOAN : Ownership.WRITE_LOAN,
                    owner: ownership === Ownership.OWNED ? variable : null
                };
            }
            case M.END_LOAN: {
                const fact = this.#received(first, state);

                this.#end(variable, fact, { cause: EndCause.LOAN, location: node.location }, state);

                return NOTHING;
            }
            case M.ADDRESS:
                return this.#address(first, state);
            case M.OFFSET:
                return UNKNOWN;
            default:
                if (NEED_BLOCK.has(name) && variable !== null && !isStructure(variable) && !isLibraryType(first.name)) {
                    this.#target(first, state);
                } else {
                    this.#read(first, state);
                }
                rest.forEach(value => this.#read(value, state));

                return UNKNOWN;
        }
    }

    /** Un bloque que recibe una función de la biblioteca; con NULO no falla. */
    #received(node, state) {
        const source = unwrapGroup(node);
        const { ended } = source?.type === N.IDENTIFIER ? state.get(this.#symbolOf(source)) : UNKNOWN;

        return ended?.isCertain === true ? this.#reject(MemoryProblem.ENDED, source, state, { ended }) : this.#read(node, state);
    }

    /**
     * El puntero que da una reserva. En otra vuelta de un ciclo, el que dio antes esa misma línea
     * es de otro bloque.
     */
    #reserved(node, state, facts) {
        state.updateSite(node, ({ type }) => ({ ...UNKNOWN, type }));

        return { ...UNKNOWN, ...facts, isNullable: false, site: node };
    }

    #transfer(node, variable, call, state) {
        const fact = this.#received(node, state);

        if (!fact.isNull) {
            this.#end(variable, fact, { cause: EndCause.MOVED, location: call.location }, state);
        }

        return { ...fact, ended: null };
    }

    #release(node, variable, call, state) {
        const { ended } = variable === null ? UNKNOWN : state.get(variable);

        if (ended?.isCertain === true) {
            this.#reject(MemoryProblem.ENDED, node, state, { ended, isRelease: true });

            return;
        }

        const fact = this.#read(node, state);

        if (!fact.isNull) {
            this.#end(variable, fact, {
                cause: fact.ownership === Ownership.SHARED ? EndCause.LEFT : EndCause.RELEASED, location: call.location
            }, state);
        }
    }

    /** Un bloque deja de servir para una variable y para las demás que apuntan a él. */
    #end(variable, fact, { cause, location }, state) {
        const end = known => known.ended === null ? { ...known, ended: { cause, location, isCertain: !known.isNullable } } : known;

        if (variable === null) { return; }
        if (fact.site !== null) { state.updateSite(fact.site, end); }
        state.set(variable, end({ ...state.get(variable), isNullable: fact.isNullable }));
    }

    /** `Direccion(datos[2])` o `Direccion(x.clave)`. */
    #address(place, state) {
        if (place.type === N.ACCESS) {
            const { type } = this.#target(place.identifier, state);

            place.indexes.forEach(index => this.#read(index, state));

            return { ...UNKNOWN, type: place.indexes.length === 1 ? type : null, isNullable: false };
        }
        this.#read(place, state);

        return { ...UNKNOWN, isNullable: false };
    }

    /** El tipo o la estructura que nombra un argumento. */
    #typeNamed(node) {
        const symbol = this.#symbolOf(node);

        return isStructure(symbol) ? symbol : node?.type === N.IDENTIFIER && isLibraryType(node.name) ? node.name : null;
    }

    #checkStored({ identifier, location, arguments: values }, state) {
        const { name } = identifier;

        if ((RESERVES.has(name) || name === M.RESIZE) && isFromLibrary(this.#symbolOf(identifier))) {
            this.#report(MemoryProblem.UNSTORED, { location }, state, { name, isOwned: OWNED.has(RESERVES.get(name)), pointer: values[0] });
        }
    }

    // Avisos ----------------------------------------------------------------------------------------------------------

    #report(kind, node, state, details = {}) {
        if (!this.#isSearching && state.isReachable) { this.problems.push({ kind, node, ...details }); }
    }

    /** Avisa, y olvida lo que se sabía de la variable: lo que sigue fallaría por lo mismo. */
    #reject(kind, node, state, details) {
        const symbol = this.#symbolOf(node);
        const { type } = state.get(symbol);

        this.#report(kind, node, state, details);
        state.set(symbol, { ...UNKNOWN, type });

        return state.get(symbol);
    }

    #symbolOf(node) {
        return this.model.getSymbol(node);
    }
}

/** `x == NULO` o `x != NULO`: la variable, o null si no compara eso. */
function comparedWithNull({ type, operator, left, right }) {
    if (type !== N.BINARY_EXPRESSION || (operator !== "==" && operator !== "!=")) { return null; }

    const [first, second] = [unwrapGroup(left), unwrapGroup(right)];
    const other = first.type === N.NULL_LITERAL ? second : second.type === N.NULL_LITERAL ? first : null;

    return other?.type === N.IDENTIFIER ? other : null;
}

/** El valor de un literal, también con signo y entre paréntesis, o null si no lo es. */
function constantOf(node) {
    switch (node?.type) {
        case N.NUMBER_LITERAL:
        case N.SCIENTIFIC_LITERAL:
            return { value: Number(node.value) };
        case N.STRING_LITERAL:
            return { value: decodeLanguageStringLiteral(node.value) };
        case N.BOOLEAN_LITERAL:
            return { value: node.value === true || node.value === "TRUE" };
        case N.NULL_LITERAL:
            return { value: null };
        case N.GROUP_EXPRESSION:
            return constantOf(node.expression);
        case N.UNARY: {
            const constant = constantOf(node.operand);

            return typeof constant?.value === "number" ? { value: node.operator === "-" ? -constant.value : constant.value } : null;
        }
        default:
            return null;
    }
}

const wholeNumber = value => Number.isInteger(value) && value > 0 ? value : null;

/** Lo que distingue a dos resultados; un símbolo, por su nombre y su archivo. */
function describeFact(fact) {
    return fact === null ? null : {
        ...fact, site: null, owner: null, ended: null,
        type: typeof fact.type === "object" && fact.type !== null ? [fact.type.name, fact.type.declarations[0]?.node.location] : fact.type
    };
}
