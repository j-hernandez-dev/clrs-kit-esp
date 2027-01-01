import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { walkAST } from "../../ast/visitors/walkAST.js";
import { StandardFunctionName as S, TestingFunctionName as T } from "../../standard-library/LibraryNames.js";
import { evaluatedCalls, staticTruth } from "../ir/ExpressionEvaluation.js";
import { isHarmlessCall, isPlain, negated, withValues } from "./ErrorConditions.js";

/** Cómo puede terminar una llamada sin volver: con un error, que `Intentar` atrapa, o terminando el programa o la prueba, que no. */
export const Ending = Object.freeze({ NONE: 0, FAILS: 1, EXITS: 2 });

/** Nunca vuelven. */
const NEVER = new Map([
    [S.THROW_ERROR, Ending.FAILS], [S.EXIT, Ending.EXITS], [T.FAIL_TEST, Ending.EXITS], [T.SKIP_TEST, Ending.EXITS]
]);

/** Si una función de la biblioteca puede terminar a quien la llama. */
export const endsCaller = name => name === S.ENSURE || NEVER.has(name);

/** Lo que no cabe en una función que sólo comprueba algo. */
const COSTLY = new Set([N.WHILE_STATEMENT, N.FOR_STATEMENT, N.READ_STATEMENT, N.ARRAY_EXPRESSION, N.FUNCTION_DECLARATION]);

/** Las expresiones que calcula una instrucción antes de entrar en lo que contiene. Todas, menos la primera, pueden no llegar a calcularse. */
export function expressionsOf(statement) {
    switch (statement.type) {
        case N.IF_STATEMENT:
            return [statement.condition, ...statement.elseIfBranches.map(({ condition }) => condition)];
        case N.WHILE_STATEMENT:
            return [statement.condition];
        case N.FOR_STATEMENT:
            return [statement.initializer.right, statement.condition, statement.increment.right];
        default:
            return [statement];
    }
}

/** Los bloques de código de una instrucción. */
export const blocksOf = statement => [
    statement.thenBlock, ...(statement.elseIfBranches ?? []).map(({ block }) => block), statement.elseBlock, statement.body
].filter(block => block?.type === N.BLOCK);

/**
 * Las llamadas de una instrucción, en el orden en que se hacen. `isCertain`: si se hace siempre que se llega a ella.
 *
 * @returns {{ node: any, isCertain: boolean }[]}
 */
export function callsOf(statement) {
    // El límite de un `para` se calcula siempre.
    const certain = statement.type === N.FOR_STATEMENT ? 2 : 1;

    return expressionsOf(statement).flatMap((expression, index) =>
        evaluatedCalls(expression).map(({ node, guards }) => ({ node, isCertain: index < certain && guards.length === 0 })));
}

/**
 * Qué funciones de un programa pueden terminar sin volver a quien las llama, y cuándo.
 *
 * Muchas lo deciden al empezar: `si n < 0`, `LanzarError("…")`. De ésas se sabe desde fuera si fallarán: con `F(k - 1)`, si
 * `k - 1 < 0`. De las demás sólo se sabe que pueden hacerlo.
 */
export class EndingFunctions {
    #functions;
    #kinds = new Map();
    #never = new Set();
    #simple = new Map();

    /** @param {any[]} declarations Las funciones del programa. */
    constructor(declarations) {
        this.#functions = new Map(declarations.map(declaration => [declaration.identifier.name, declaration]));
        this.#findKinds();
        this.#findNever();
    }

    /** La función del programa a la que llama. */
    calledBy({ identifier: { name } }) {
        return this.#functions.get(name) ?? null;
    }

    get canEnd() {
        return [...this.#kinds.values()].some(kinds => kinds !== Ending.NONE);
    }

    /** Cómo puede terminar lo que se llama, también si `Intentar` lo atrapa. */
    ownKindsOf({ identifier: { name } }) {
        return this.#kinds.get(name) ?? (name === S.ENSURE ? Ending.FAILS : NEVER.get(name) ?? Ending.NONE);
    }

    /** Cómo puede terminar quien hace esa llamada. */
    kindsOf(call) {
        return this.ownKindsOf(call) & (call.isAttempt ? Ending.EXITS : Ending.FAILS | Ending.EXITS);
    }

    /** Si lo que se llama nunca vuelve. */
    neverReturns({ identifier: { name } }) {
        return this.#never.has(name) || !this.#functions.has(name) && NEVER.has(name);
    }

    /** Si quien hace esa llamada nunca sigue después. */
    endsCaller(call) {
        return this.neverReturns(call) && this.kindsOf(call) === this.ownKindsOf(call);
    }

    #findKinds() {
        const calls = new Map([...this.#functions].map(([name, { body }]) => {
            const found = [];

            walkAST(body, node => { if (node.type === N.FUNCTION_CALL) { found.push(node); } });

            return [name, found];
        }));

        this.#functions.forEach((_, name) => this.#kinds.set(name, Ending.NONE));
        for (let changed = true; changed;) {
            changed = false;
            for (const [name, found] of calls) {
                const kinds = found.reduce((all, call) => all | this.kindsOf(call), Ending.NONE);

                changed ||= kinds !== this.#kinds.get(name);
                this.#kinds.set(name, kinds);
            }
        }
    }

    /** Las que no tienen ningún camino hasta un `retornar` ni hasta su final. */
    #findNever() {
        this.#never = new Set([...this.#kinds].filter(([, kinds]) => kinds !== Ending.NONE).map(([name]) => name));
        for (let changed = true; changed;) {
            changed = false;
            for (const name of this.#never) {
                const { completes, returns } = this.#endOf(this.#functions.get(name).body.statements);

                if (completes || returns) {
                    this.#never.delete(name);
                    changed = true;
                }
            }
        }
    }

    /** Si se puede llegar al final de unas instrucciones, y si alguna puede retornar. */
    #endOf(statements) {
        let returns = false;

        for (const statement of statements) {
            if (callsOf(statement).some(({ node, isCertain }) => isCertain && this.endsCaller(node))) { return { completes: false, returns }; }
            if (statement.type === N.RETURN_STATEMENT) { return { completes: false, returns: true }; }

            const inside = blocksOf(statement).map(block => this.#endOf(block.statements));

            returns ||= inside.some(end => end.returns);
            if (statement.type === N.IF_STATEMENT && statement.elseBlock != null && inside.every(end => !end.completes) ||
                statement.type === N.WHILE_STATEMENT && staticTruth(statement.condition) === true) { return { completes: false, returns }; }
        }

        return { completes: true, returns };
    }

    // ---- Las que lo deciden al empezar

    /**
     * Las condiciones con las que una función falla al empezar, antes de hacer ningún trabajo, y cuántas instrucciones son. Todas
     * hablan sólo de sus parámetros.
     *
     * @param {any} declaration
     * @param {(call: any) => any[]|null} conditionsOf las de una llamada, si se conocen todas.
     */
    guardsOf(declaration, conditionsOf) {
        const known = new Set(declaration.parameters.map(({ identifier }) => identifier.name));
        const allows = name => known.has(name);
        const guards = [];
        let count = 0;

        for (const statement of declaration.body.statements) {
            const found = this.#guardsIn(statement, allows, conditionsOf);

            if (found === null) { break; }
            // Lo que se compara después es otro valor.
            if (statement.type === N.ASSIGNMENT) { known.delete(statement.left.name); }
            guards.push(...found);
            count += 1;
        }

        return { guards, count };
    }

    #guardsIn(statement, allows, conditionsOf) {
        switch (statement.type) {
            case N.FUNCTION_CALL: {
                const { identifier: { name }, arguments: given } = statement;

                if (!this.#isSimple(given) || this.neverReturns(statement)) { return null; }
                if (name === S.ENSURE) { return isPlain(given[0], allows) ? [negated(given[0])] : null; }
                if (this.#isQuiet(statement)) { return []; }

                // Otra que comprueba lo mismo por ella.
                return this.#isSimple(statement) && isPlain(given, allows) ? conditionsOf(statement) : null;
            }
            case N.ASSIGNMENT:
                return statement.left.type === N.IDENTIFIER && this.#isQuiet(statement.right) ? [] : null;
            case N.WRITE_STATEMENT:
                return this.#isQuiet(statement) ? [] : null;
            case N.IF_STATEMENT:
                return statement.elseBlock == null && statement.elseIfBranches.length === 0 && isPlain(statement.condition, allows) &&
                    this.#endsSimply(statement.thenBlock.statements) ? [statement.condition] : null;
            default:
                return null;
        }
    }

    #endsSimply(statements) {
        const last = statements.at(-1);

        return last?.type === N.FUNCTION_CALL && this.endsCaller(last) && this.#isSimple(last) &&
            statements.slice(0, -1).every(statement => [N.WRITE_STATEMENT, N.FUNCTION_CALL].includes(statement.type) && this.#isQuiet(statement));
    }

    /** Si además no puede terminar nada. */
    #isQuiet(node) {
        return this.#isSimple(node) && evaluatedCalls(node).every(({ node: call }) => this.kindsOf(call) === Ending.NONE);
    }

    /** Si calcular algo cuesta siempre lo mismo y no cambia nada. */
    #isSimple(node) {
        return evaluatedCalls(node).every(({ node: call }) => this.#isSimpleCall(call.identifier.name));
    }

    #isSimpleCall(name) {
        if (!this.#functions.has(name)) { return NEVER.has(name) || name === S.ENSURE || isHarmlessCall(name); }
        if (!this.#simple.has(name)) {
            let isSimple = true;

            // Una que se llama a sí misma no lo es.
            this.#simple.set(name, false);
            walkAST(this.#functions.get(name).body, node => {
                isSimple &&= !COSTLY.has(node.type) && (node.type !== N.FUNCTION_CALL || this.#isSimpleCall(node.identifier.name)) &&
                    (node.type !== N.ASSIGNMENT || node.left.type === N.IDENTIFIER);
            });
            this.#simple.set(name, isSimple);
        }

        return this.#simple.get(name);
    }
}

/** Las condiciones de una función, con lo que recibe en una llamada. Null, si no se pueden escribir donde se la llama. */
export function guardsAt(call, { parameters }, guards) {
    if (call.arguments.length !== parameters.length || !isPlain(call.arguments)) { return null; }

    const values = new Map(parameters.map(({ identifier }, index) => [identifier.name, call.arguments[index]]));
    const found = guards.map(guard => withValues(guard, values));

    return found.includes(null) ? null : found;
}
