import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { walkAST } from "../../ast/visitors/walkAST.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { staticTruth } from "../ir/ExpressionEvaluation.js";
import { isIdentifier, semanticGuard } from "../ir/SemanticExpression.js";
import { call, withChanges } from "../ir/SyntaxNodes.js";
import { anyOf, betweenIntegers, equalityKey, isCheapCall, isInteger, isNever, isPlain, namesIn, negated, withoutKinds } from "./ErrorConditions.js";
import { blocksOf, callsOf, Ending, EndingFunctions, guardsAt } from "./EndingFunctions.js";

/** Para que cada nodo que se añade tenga su propio lugar: ninguna línea de un programa es tan larga. */
const FIRST_COLUMN = 7000;
const LAST_COLUMN = 9999;
/** Con más vueltas, lo que falta por demostrar se da por desconocido. */
const MAXIMUM_ROUNDS = 12;

const isFunction = ({ type }) => type === N.FUNCTION_DECLARATION;
const isLoop = ({ type }) => type === N.WHILE_STATEMENT || type === N.FOR_STATEMENT;

/**
 * Programa que analiza el motor de costos cuando algo puede terminar con un error.
 *
 * El motor sabe lo que es salir de una función con `retornar`. Aquí cada error se escribe así, sin que cueste nada más:
 *
 * - Después de `LanzarError` y de `TerminarPrograma` se sale de la función. Lo que sale no es un valor: nadie lo recibe.
 * - Después de `Asegurar(n > 0, "…")` se sale si `n <= 0`.
 * - Quien llama a una función que puede fallar también puede salir ahí. Si ella lo decide al empezar, con una condición que se puede
 *   escribir en la llamada, es con ésa; si no, con una que no se conoce, y el motor sólo afirma lo que vale en los dos casos.
 * - Si se demuestra que una llamada no falla, como `F(n - 1)` después de `si n == 0`, no se añade nada.
 * - El error de la función que llama `Intentar` termina en ella, que da NULO.
 *
 * No se cuenta con los errores que el programa no lanza, como los de un índice que no es válido. El AST del documento no se modifica.
 *
 * @param {any} ast Programa.
 * @param {(program: any) => (node: any, condition: any) => boolean|null} analyze Con el flujo de un programa, si una condición se
 * cumple al llegar a una instrucción.
 */
export function followErrors(ast, analyze) {
    const endings = new EndingFunctions(ast.statements.filter(isFunction));
    let hasErrors = endings.canEnd;

    for (const statement of ast.statements) { hasErrors ||= mayEnd(statement, endings); }

    return hasErrors ? new ErrorFlow(ast, endings, analyze).program : ast;
}

const mayEnd = (statement, endings) => callsOf(statement).some(({ node }) => endings.ownKindsOf(node) !== Ending.NONE ||
    node.isAttempt && endings.calledBy(node) === null) ||
    blocksOf(statement).some(block => block.statements.some(inner => mayEnd(inner, endings)));

class ErrorFlow {
    #endings;
    #analyze;
    #column = FIRST_COLUMN;
    /** Las condiciones con las que falla cada función que sólo falla al empezar. */
    #guards = new Map();
    /** Las llamadas que no pueden fallar. */
    #safe = new Set();
    /** Mientras se busca cuáles son, qué condición se mira para cada una. */
    #probes = null;

    constructor(ast, endings, analyze) {
        this.#endings = endings;
        this.#analyze = analyze;
        this.#proveSafety(ast);
        this.program = this.#rewrite(ast);
    }

    #rewrite(ast) {
        const own = ast.statements.filter(statement => !isFunction(statement));
        // El nivel principal no es una función: sólo se sabe lo que nunca se ejecuta.
        const reached = new Set(this.#reached(own));

        return withChanges(ast, {
            statements: ast.statements
                .filter(statement => isFunction(statement) || reached.has(statement))
                .map(statement => isFunction(statement)
                    ? withChanges(statement, { body: this.#block(statement.body, statement, new Set()) })
                    : this.#cut(statement))
        });
    }

    /** Las instrucciones del nivel principal hasta la primera después de la que no sigue nada. */
    #reached(statements) {
        const last = statements.findIndex(statement => callsOf(statement).some(({ node, isCertain }) => isCertain && this.#endings.endsCaller(node)));

        return last < 0 ? statements : statements.slice(0, last + 1);
    }

    #cut(statement) {
        return this.#withBlocks(statement, block => withChanges(block, { statements: this.#reached(block.statements).map(inner => this.#cut(inner)) }));
    }

    #withBlocks(statement, change) {
        if (blocksOf(statement).length === 0) { return statement; }

        return withChanges(statement, statement.type === N.IF_STATEMENT ? {
            thenBlock: change(statement.thenBlock),
            elseIfBranches: statement.elseIfBranches.map(branch => withChanges(branch, { block: change(branch.block) })),
            elseBlock: statement.elseBlock == null ? statement.elseBlock : change(statement.elseBlock)
        } : { body: change(statement.body) });
    }

    // ---- Qué llamadas no pueden fallar

    /**
     * Se empieza por suponer que cada función sólo falla al empezar. Con eso se busca en cada llamada si su condición es falsa. Una
     * función con alguna que no lo es puede fallar además por ella: se quita, y se vuelve a mirar. Lo que queda vale también en una
     * recursión: cada llamada la hace otra que empezó antes.
     */
    #proveSafety(ast) {
        const functions = ast.statements.filter(isFunction);

        for (let round = 0, changed = true; changed; round += 1) {
            if (round === MAXIMUM_ROUNDS) { return this.#forget(); }
            this.#findGuards(functions.filter(declaration => round === 0 || this.#guards.has(declaration)));
            this.#safe = new Set();
            this.#probes = [];

            const program = this.#rewrite(ast);
            const probes = this.#probes;

            this.#probes = null;
            if (probes.length > 0) {
                const holds = this.#analyze(program);

                probes.forEach(({ call: node, guard, integers, discarded }) => {
                    const isFalse = condition => staticTruth(condition, part => truthOf(part, item =>
                        item.operator === "==" && discarded.has(equalityKey(item)) ? false : holds(guard, item))) === false;

                    if (guard === null || isFalse(guard.condition) || integers !== null && isFalse(betweenIntegers(guard.condition, integers))) { this.#safe.add(node); }
                });
            }
            changed = false;
            for (const [declaration, { rest }] of this.#guards) {
                if (!rest.every(node => this.#safe.has(node))) {
                    this.#guards.delete(declaration);
                    changed = true;
                }
            }
        }
    }

    #forget() {
        this.#guards.clear();
        this.#safe.clear();
    }

    #findGuards(functions) {
        let pending = functions.filter(declaration => {
            const own = this.#callTo(declaration);

            return this.#endings.ownKindsOf(own) !== Ending.NONE && !this.#endings.neverReturns(own);
        });

        // Una puede comprobar lo suyo con otra: las que no se conocen todavía se miran después.
        this.#guards = new Map();
        for (let size = -1; size !== pending.length;) {
            size = pending.length;
            pending = pending.filter(declaration => {
                let isReady = true;
                const { guards, count } = this.#endings.guardsOf(declaration, node => {
                    const conditions = this.#conditionsAt(node, declaration);

                    isReady &&= conditions !== null || !pending.includes(this.#endings.calledBy(node));

                    return conditions;
                });

                if (isReady) { this.#keep(declaration, guards, count); }

                return !isReady;
            });
        }
        pending.forEach(declaration => {
            const { guards, count } = this.#endings.guardsOf(declaration, () => null);

            this.#keep(declaration, guards, count);
        });
    }

    #keep(declaration, guards, count) {
        const rest = declaration.body.statements.slice(count).flatMap(statement => this.#endingCalls(statement));

        // Un error que no es al empezar no se sabe cuándo ocurre.
        if (rest.every(node => this.#endings.calledBy(node) !== null && !this.#endings.neverReturns(node))) { this.#guards.set(declaration, { guards, rest }); }
    }

    #endingCalls(statement) {
        return [
            ...callsOf(statement).map(({ node }) => node).filter(node => this.#endings.kindsOf(node) !== Ending.NONE),
            ...blocksOf(statement).flatMap(block => block.statements.flatMap(inner => this.#endingCalls(inner)))
        ];
    }

    #callTo = ({ identifier, location }) => call(identifier.name, [], { location });

    /** Las condiciones con las que falla una llamada que hace esa función, o null si no se conocen. */
    #conditionsAt(node, owner) {
        const declaration = this.#endings.calledBy(node);
        const known = this.#guards.get(declaration);

        if (known === undefined) { return null; }

        const conditions = guardsAt(node, declaration, known.guards)?.map(condition => withoutKinds(condition, steadyParameters(owner)));

        return conditions?.filter(condition => !isNever(condition)) ?? null;
    }

    // ---- El código

    /** `discarded`: las igualdades que aquí ya no se cumplen. */
    #block(block, owner, discarded) {
        let known = discarded;
        const statements = block.statements.flatMap(statement => {
            if (isFunction(statement)) { return [statement]; }

            const rebuilt = this.#statement(statement, owner, known);

            // Después de `si n == 0`, `retornar`, `n` no es 0.
            if (statement.type === N.IF_STATEMENT && blocksOf(statement)[0].statements.some(inner => this.#leaves(inner))) {
                known = withEquality(known, statement.condition, steadyParameters(owner));
            }

            return rebuilt;
        });

        return withChanges(block, { statements });
    }

    #leaves(statement) {
        return statement.type === N.RETURN_STATEMENT || callsOf(statement).some(({ node, isCertain }) => isCertain && this.#endings.endsCaller(node));
    }

    /** Una instrucción, con las salidas que puede haber antes y después. */
    #statement(statement, owner, discarded) {
        const calls = callsOf(statement);
        const before = [], after = [];

        const otherwise = statement.type === N.IF_STATEMENT ? withEquality(discarded, statement.condition, steadyParameters(owner)) : discarded;
        const isSimple = blocksOf(statement).length === 0;
        // No se sabe si `A[F(n)] = G(n)` llama antes a `F` o a `G`.
        const isOrdered = statement.type !== N.ASSIGNMENT || statement.left.type === N.IDENTIFIER;
        let result = this.#withBlocks(this.#withoutKindChecks(statement, owner), block =>
            this.#block(block, owner, block === statement.elseBlock ? otherwise : discarded));

        for (const [index, { node, isCertain }] of calls.entries()) {
            const others = calls.filter(other => other.node !== node);
            const isAlone = isSimple && isCertain && others.every(other => this.#isCheap(other.node));
            const isFirst = isCertain && others.every(other => isOrdered && calls.indexOf(other) > index || isPlain(other.node));
            const place = { statement, owner, discarded, node, isCertain, isAlone, isFirst };

            if (node.isAttempt) { this.#attempt(place, after); }
            if (this.#endings.kindsOf(node) === Ending.NONE || node.isAttempt || this.#safe.has(node)) { continue; }
            if (this.#endings.neverReturns(node)) {
                if (!isAlone) { before.push(this.#maybe(node, this.#leave(node))); }
                if (isSimple && isCertain) {
                    // `LanzarError("…")`, o `retornar LanzarError("…")`, es ella misma la salida.
                    if (statement === node || statement.type === N.RETURN_STATEMENT && statement.expression === node) {
                        result = { type: N.RETURN_STATEMENT, expression: node, isAbrupt: true, location: statement.location };
                    } else if (statement.type !== N.RETURN_STATEMENT) { after.push(this.#leave(node)); }
                }
            } else if (node.identifier.name === S.ENSURE && this.#endings.calledBy(node) === null) {
                this.#ensure(place, before, after);
            } else {
                this.#call(place, before, after);
            }
        }

        return [...before, result, ...after];
    }

    /** `si no EsNumero(n)`, `LanzarError("…")`: se da por hecho que los datos son de la clase que la función comprueba. */
    #withoutKindChecks(statement, owner) {
        if (statement.type !== N.IF_STATEMENT || statement.elseBlock != null || statement.elseIfBranches.length > 0) { return statement; }

        const last = statement.thenBlock.statements.at(-1);
        const condition = last?.type === N.FUNCTION_CALL && this.#endings.endsCaller(last) ? withoutKinds(statement.condition, steadyParameters(owner)) : statement.condition;

        return condition === statement.condition ? statement : withChanges(statement, { condition });
    }

    /** `Asegurar(c, m)`: se sale si no se cumple. */
    #ensure({ owner, node, isAlone }, before, after) {
        const [condition] = node.arguments;

        if (!isAlone) {
            before.push(this.#maybe(node, this.#leave(node)));
        } else {
            const exit = isPlain(condition) ? withoutKinds(negated(condition), steadyParameters(owner)) : null;

            if (exit === null) {
                after.push(this.#maybe(node, this.#leave(node)));
            } else if (!isNever(exit)) { after.push(this.#when(exit, this.#leave(node), node)); }
        }
    }

    /** Una función del programa que puede fallar. */
    #call({ statement, owner, discarded, node, isCertain, isFirst, isAlone }, before, after) {
        const conditions = this.#conditionsAt(node, owner);
        const isKnown = conditions !== null && (!isLoop(statement) || isSteady(conditions, statement));

        if (this.#probes !== null && isKnown && (isFirst || !conditions.some(condition => namesIn(condition).readsArrays))) {
            const guard = conditions.length === 0 ? null
                : this.#when(anyOf(conditions), isCertain && isFirst ? this.#leave(node) : null, node);

            this.#probes.push({ call: node, guard, discarded, integers: guard === null ? null : this.#integersIn(node, owner) });
            if (guard !== null) { before.push(guard); }
            if (guard === null || isCertain && isFirst) { return; }
        }
        if (isKnown && isCertain && isFirst) {
            if (conditions.length > 0) { before.push(this.#when(anyOf(conditions), this.#leave(node), node)); }
        } else if (!isAlone) {
            before.push(this.#maybe(node, this.#leave(node)));
        } else if (statement.type !== N.RETURN_STATEMENT) {
            after.push(this.#maybe(node, this.#leave(node)));
        }
    }

    /** La función que llama `Intentar`: lo que costó hasta fallar ya lo cuenta ella. Entonces lo que da es NULO. */
    #attempt({ statement: { left }, node }, after) {
        const kinds = this.#endings.ownKindsOf(node);
        const neverReturns = this.#endings.neverReturns(node);
        const give = right => after.push({ type: N.ASSIGNMENT, left, right, isImplicit: true, ...this.#here(node) });

        if (kinds & Ending.EXITS) { after.push(neverReturns && kinds === Ending.EXITS ? this.#leave(node) : this.#maybe(node, this.#leave(node))); }
        if (neverReturns) {
            give(this.#null(node));
        } else if (kinds & Ending.FAILS || this.#endings.calledBy(node) === null) {
            // Las de la biblioteca también pueden fallar, aunque no se sabe cuándo.
            give({ type: N.LOGICAL_EXPRESSION, operator: "||", left, right: this.#null(node), ...this.#here(node) });
        }
    }

    /**
     * Las variables enteras de una función que se llama a sí misma y sólo falla por lo que cambia en cada llamada, que es su tamaño.
     * Entonces, con `n > 1`, `n - 2` no es negativo. Null, si no es una de ésas.
     */
    #integersIn(node, owner) {
        if (this.#endings.calledBy(node) !== owner || !this.#guards.has(owner)) { return null; }

        const { guards, rest } = this.#guards.get(owner);
        const calls = rest.filter(other => this.#endings.calledBy(other) === owner);
        const sizes = new Set(owner.parameters.map(({ identifier: { name } }) => name).filter((name, index) =>
            calls.some(other => !isIdentifier(other.arguments[index], name))));

        return guards.every(guard => [...namesIn(guard).names].every(name => sizes.has(name))) ? integerNames(owner, sizes) : null;
    }

    #isCheap(node) {
        return this.#endings.calledBy(node) === null && isCheapCall(node.identifier.name);
    }

    // ---- Lo que se añade

    #here({ location }) {
        this.#column = this.#column === LAST_COLUMN ? FIRST_COLUMN : this.#column + 1;

        return { location: { ...location, startColumn: this.#column } };
    }

    #null(node) {
        return { type: N.NULL_LITERAL, value: null, ...this.#here(node) };
    }

    /** No cuesta nada, y no se ve en el informe. */
    #leave(node) {
        return { type: N.RETURN_STATEMENT, expression: this.#null(node), isFree: true, isAbrupt: true, ...this.#here(node) };
    }

    #when(condition, exit, node) {
        return {
            type: N.IF_STATEMENT, condition, thenBlock: { type: N.BLOCK, statements: exit === null ? [] : [exit], ...this.#here(node) },
            elseIfBranches: [], elseBlock: null, isFree: true, ...this.#here(node)
        };
    }

    /** Con una condición de la que no se sabe nada. */
    #maybe(node, exit) {
        return this.#when({
            type: N.BINARY_EXPRESSION, operator: "!=", left: call(S.LAST_ERROR, [], this.#here(node)),
            right: this.#null(node), ...this.#here(node)
        }, exit, node);
    }
}

/** Las igualdades que no se cumplen, con una más si `condition` lo es y habla sólo de esas variables. */
function withEquality(known, condition, names) {
    const source = semanticGuard(condition);
    const key = source.type === N.BINARY_EXPRESSION && source.operator === "==" && isPlain(source, name => names.has(name)) ? equalityKey(source) : null;

    return key === null ? known : new Set([...known, key]);
}

/** Si una comparación se cumple. También es falsa `a <= b` si lo son `a < b` y `a == b`. */
function truthOf(part, holds) {
    const known = holds(part);

    return known !== null || part.type !== N.BINARY_EXPRESSION || !["<=", ">="].includes(part.operator) ||
        ![part.operator[0], "=="].every(operator => holds(withChanges(part, { operator })) === false) ? known : false;
}

/** Las variables de una función que siempre son enteras, si lo son esos parámetros. */
function integerNames(declaration, sizes) {
    const values = new Map();
    const unknown = new Set();
    const names = new Set(sizes);

    walkAST(declaration.body, node => {
        if (node.type === N.READ_STATEMENT) { node.identifiers.forEach(({ name }) => unknown.add(name)); }
        if (node.type === N.ASSIGNMENT && node.left.type === N.IDENTIFIER) { values.set(node.left.name, [...values.get(node.left.name) ?? [], node.right]); }
    });
    values.forEach((_, name) => names.add(name));
    declaration.parameters.forEach(({ identifier: { name } }) => { if (!sizes.has(name)) { names.delete(name); } });
    unknown.forEach(name => names.delete(name));
    for (let size = -1; size !== names.size;) {
        size = names.size;
        values.forEach((found, name) => { if (!found.every(value => isInteger(value, other => names.has(other)))) { names.delete(name); } });
    }

    return names;
}

const steady = new WeakMap();

/** Los parámetros que no cambian en una función. */
function steadyParameters(declaration) {
    if (!steady.has(declaration)) { steady.set(declaration, findSteadyParameters(declaration)); }

    return steady.get(declaration);
}

function findSteadyParameters(declaration) {
    const names = new Set(declaration.parameters.map(({ identifier: { name } }) => name));

    walkAST(declaration.body, node => {
        if (node.type === N.ASSIGNMENT) { names.delete(node.left.name); }
        if (node.type === N.READ_STATEMENT) { node.identifiers.forEach(({ name }) => names.delete(name)); }
    });

    return names;
}

/** Si unas condiciones no cambian mientras se repite un ciclo. */
function isSteady(conditions, loop) {
    const written = new Set();
    const visit = block => block.statements.forEach(statement => {
        if (statement.type === N.ASSIGNMENT && statement.left.type === N.IDENTIFIER) { written.add(statement.left.name); }
        if (statement.type === N.FOR_STATEMENT) { written.add(statement.initializer.left.name); }
        if (statement.type === N.READ_STATEMENT) { statement.identifiers.forEach(({ name }) => written.add(name)); }
        blocksOf(statement).forEach(visit);
    });

    visit({ statements: [loop] });

    return conditions.every(condition => {
        const { names, readsArrays } = namesIn(condition);

        return !readsArrays && [...names].every(name => !written.has(name));
    });
}
