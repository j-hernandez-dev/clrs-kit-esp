import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { unwrapGroup } from "../../ast/expressions/unwrapGroup.js";
import { CALLING } from "../../standard-library/ArrayFunctions.js";
import { libraryArity } from "../../standard-library/LibraryFunctions.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { INTERNAL_NAME_MARK, isAddedFunction, receivedDepth, receivingFunctionName } from "../algebra/InternalNameMark.js";
import { copyOf, identifier, parameter, withChanges } from "../ir/SyntaxNodes.js";
import { argumentsGiven, arrayWalk } from "./ArrayWalks.js";
import { attemptedCall } from "./AttemptedCalls.js";
import { arrayRank, changedOutside, changesParameter, freeNames, innerFunctions, ownNames, singleValues, takesArray } from "./FunctionScopes.js";

/** Con más, las que faltan se quedan sin seguir: cada una se analiza entera. */
const MAXIMUM_FUNCTIONS = 200;
/** Una recursión puede envolver en cada llamada la función que recibe: habría una versión distinta por cada nivel. */
const MAXIMUM_DEPTH = 8;

/**
 * Una función que se conoce sin ejecutar. `extra`: las variables que hay que darle además de sus argumentos, con los nombres que
 * tienen donde se la nombra y los niveles de arreglos de cada una.
 *
 * @typedef {{ name: string, arity: number, extra: ReadonlyArray<{ name: string, rank: number }> }} Value
 *
 * Una función del programa, sin cambiar. `outer`: las que se conocen fuera de ella. `captured`: las variables de quien la contiene
 * que recibe como parámetros.
 *
 * @typedef {{ declaration: any, outer: ReadonlyMap<string, Value>, captured: Value["extra"] }} Source
 *
 * Lo que se ve dentro de una función, o en el nivel principal. `raised`: las que se declaran dentro y se sacan de ella.
 *
 * @typedef {{ declaration: any, variables: ReadonlySet<string>, values: Map<string, Value>, raised: Set<string> }} Scope
 */

/**
 * Programa que analiza el motor de costos cuando alguna función recibe otra.
 *
 * El motor sabe lo que cuesta llamar a una función por su nombre. Aquí cada función que se recibe se cambia por la que es:
 *
 * - `Mapear(A, Doble)` pasa a llamar a una función con su ciclo, que llama a `Doble` con cada elemento. Lo mismo las demás que
 *   recorren un arreglo (ver `ArrayWalks.js`).
 * - Lo que llama `Intentar` lo llama una función, que da NULO si falla (ver `AttemptedCalls.js`).
 * - Una función del programa que recibe otra tiene una versión por cada una que recibe: en la de `Aplicar(f, x)` que recibe
 *   `Doble`, `f(x)` es `Doble(x)`.
 * - Una función que se declara dentro de otra es una más, que recibe también las variables de la otra que usa. No, si cambia alguna.
 *
 * Lo que no se sabe qué función es se queda como está, y su costo es desconocido. El AST del documento no se modifica: lo que no
 * cambia conserva sus nodos, y las funciones que se añaden tienen los suyos.
 *
 * @param {any} ast Programa.
 */
export function followReceivedFunctions(ast) {
    return usesFunctionValues(ast) ? new ReceivedFunctions(ast).program : ast;
}

const isFunction = node => node?.type === N.FUNCTION_DECLARATION;
const nameOf = ({ identifier: { name } }) => name;

/** Si alguna función se nombra sin llamarla, o se declara dentro de otra. */
function usesFunctionValues(ast) {
    const names = new Set(ast.statements.filter(isFunction).map(nameOf));
    const isValue = (node, parent) => node.type === N.IDENTIFIER && names.has(node.name) &&
        parent?.type !== N.FUNCTION_CALL && !isFunction(parent);
    const visit = (node, parent, isInside) => Array.isArray(node) ? node.some(item => visit(item, parent, isInside))
        : node !== null && typeof node === "object" && (
            isValue(node, parent) || isInside && isFunction(node) ||
            node.type === N.FUNCTION_CALL && (CALLING.has(nameOf(node)) || node.isAttempt || node.arguments.some(argument => isValue(unwrapGroup(argument), node.arguments))) ||
            Object.entries(node).some(([key, value]) => key !== "location" && visit(value, node, isInside || isFunction(node))));

    return visit(ast.statements, null, false);
}

class ReceivedFunctions {
    /** @type {Map<string, Source>} Las funciones a las que se puede llamar por su nombre. */
    #sources = new Map();
    /** Las que se añaden, por lo que distingue a cada una. */
    #added = new Map();
    /** Todos los nombres de función. */
    #names;
    /** Las variables del nivel principal. */
    #globals;

    constructor(ast) {
        const declarations = ast.statements.filter(isFunction);
        const counts = Map.groupBy(declarations, nameOf);

        this.#names = new Set(counts.keys());
        this.#globals = ownNames({ parameters: [], body: ast.statements });

        /** @type {Scope} */
        const main = { declaration: null, variables: this.#globals, values: new Map(), raised: new Set() };

        for (const [name, [declaration, ...others]] of counts) {
            // De una repetida, o que también es una variable, no se sabe cuál es.
            if (others.length === 0 && !this.#globals.has(name)) { this.#sources.set(name, { declaration, outer: main.values, captured: [] }); }
        }
        this.#findAliases(ast.statements, main);

        const statements = ast.statements.map(statement => isFunction(statement)
            ? this.#follow(statement, { outer: main.values })
            : this.#rewrite(statement, main));
        const added = [...this.#added.values()];
        // Las que se declaran dentro de otra van después de ella, como en el código.
        const withInner = declaration => [declaration, ...added.filter(({ container }) => container === nameOf(declaration))
            .flatMap(inner => withInner(inner.declaration))];

        this.program = withChanges(ast, { statements: [
            ...statements.flatMap(statement => isFunction(statement) ? withInner(statement) : [statement]),
            ...added.filter(({ container }) => container === null).map(({ declaration }) => declaration)
        ] });
    }

    // --- Qué función es cada nombre ------------------------------------------------------

    /** La función que nombra una expresión, o null si no se sabe. */
    #valueOf(node, scope) {
        const source = unwrapGroup(node);

        return source?.type === N.IDENTIFIER ? this.#named(source.name, scope) : null;
    }

    #named(name, scope) {
        if (scope.values.has(name)) { return scope.values.get(name); }
        if (scope.variables.has(name) || this.#globals.has(name)) { return null; }
        if (this.#names.has(name)) {
            const declaration = this.#sources.get(name)?.declaration;

            return declaration === undefined ? null : { name, arity: declaration.parameters.length, extra: [] };
        }

        const arity = CALLING.has(name) ? null : libraryArity(name);

        return arity === null ? null : { name, arity, extra: [] };
    }

    /** Las variables que siempre tienen la misma función: se asignan una sola vez, a su nombre. */
    #findAliases(body, scope) {
        for (const [name, right] of singleValues(body)) {
            const isParameter = scope.declaration?.parameters.some(item => nameOf(item) === name);
            const value = right === null || isParameter ? null : this.#valueOf(right, scope);

            // La que usa variables de otra es distinta cada vez que se declara.
            if (value?.extra.length === 0) { scope.values.set(name, value); }
        }
    }

    // --- Las funciones del programa ------------------------------------------------------

    /**
     * Una función, con lo que recibe ya cambiado.
     *
     * @param {any} declaration
     * @param {{ outer: ReadonlyMap<string, Value>, bound?: ReadonlyMap<string, Value>, more?: any[], name?: string }} options
     * `outer`: las que se conocen fuera de ella. `bound`: las que reciben sus parámetros, que dejan de serlo. `more`: los parámetros
     * que se le añaden. `name`: cómo se llama, si no es la misma.
     */
    #follow(declaration, { outer, bound = new Map(), more = [], name = null }) {
        const parameters = [...declaration.parameters.filter(item => !bound.has(nameOf(item))), ...more];
        const own = { ...declaration, parameters };
        const variables = ownNames(own);
        /** @type {Scope} */
        const scope = {
            declaration: own, variables, raised: new Set(),
            values: new Map([...[...outer].filter(([known]) => !variables.has(known) && !declaration.parameters.some(item => nameOf(item) === known)), ...bound])
        };

        this.#findAliases(declaration.body, scope);
        this.#raise(declaration, scope, name ?? nameOf(declaration), isAddedFunction(name ?? "") ? name : null);

        const body = this.#rewrite(name === null ? declaration.body : copyOf(declaration.body), scope);

        return name !== null ? withChanges(declaration, { identifier: identifier(name, declaration), parameters: copyOf(parameters), body })
            : body === declaration.body ? declaration : withChanges(declaration, { body });
    }

    /** Saca de una función las que se declaran dentro. `container`: cómo se llama ella. `version`: lo mismo, si es una versión de otra. */
    #raise(declaration, scope, container, version) {
        const inner = innerFunctions(declaration.body);
        // Lo que cambia una variable de quien la contiene no se puede decir con parámetros.
        const isApart = item => inner.filter(other => nameOf(other) === nameOf(item)).length === 1 && !scope.variables.has(nameOf(item)) &&
            [...changedOutside(item)].every(name => !scope.variables.has(name));
        const candidates = this.#added.size + inner.length > MAXIMUM_FUNCTIONS ? [] : inner.filter(isApart);
        const captured = this.#findCaptured(candidates, scope);
        // Si llama a otra que usa una variable de fuera, y ella tiene una que se llama igual, no puede dársela.
        const own = candidates.filter(item => ![...captured.get(nameOf(item))].some(name => ownNames(item).has(name)));

        // Las que se quedan no son la del programa que se llame igual.
        for (const item of inner.filter(other => !own.includes(other) && !scope.variables.has(nameOf(other)))) {
            scope.values.set(nameOf(item), { name: this.#newName(nameOf(item)), arity: item.parameters.length, extra: [] });
        }
        for (const item of own) {
            const name = nameOf(item);
            const extra = [...captured.get(name)].map(free => ({ name: free, rank: arrayRank(scope.declaration, free) }));

            scope.raised.add(name);
            scope.values.set(name, {
                name: this.#newName(version === null ? name : receivingFunctionName(version, [name])), arity: item.parameters.length, extra
            });
        }
        for (const item of own) {
            const { name, extra } = scope.values.get(nameOf(item));

            this.#sources.set(name, { declaration: item, outer: scope.values, captured: extra });
            this.#add(name, name, () => this.#follow(item, { outer: scope.values, more: describe(extra, item), name }),
                version === null ? container : null);
        }
    }

    /** Las variables de una función que usa cada una de las que contiene, también por medio de otras. */
    #findCaptured(own, scope) {
        const captured = new Map(own.map(item => [nameOf(item), new Set()]));
        const needed = free => captured.get(free) ?? scope.values.get(free)?.extra.map(item => item.name) ?? (scope.variables.has(free) ? [free] : []);

        for (let changed = true; changed;) {
            changed = false;
            for (const item of own) {
                const names = captured.get(nameOf(item));
                const { size } = names;

                freeNames(item).forEach(free => [...needed(free)].forEach(name => names.add(name)));
                changed ||= names.size !== size;
            }
        }

        return captured;
    }

    /** La versión de una función que recibe otras en unos parámetros. Da su nombre, o null si ya hay demasiadas. */
    #versionOf(name, received) {
        if (received.some(({ value }) => receivedDepth(value.name) > MAXIMUM_DEPTH)) { return null; }

        const { declaration, outer, captured } = this.#sources.get(name);
        const key = JSON.stringify([name, ...received.map(({ index, value }) => [index, value.name])]);

        return this.#add(key, () => this.#newName(receivingFunctionName(name, received.map(({ value }) => value.name))), version => {
            const taken = new Set([...ownNames(declaration), ...freeNames(declaration), ...captured.map(item => item.name)]);
            const bound = new Map(received.map(({ index, value }) => [nameOf(declaration.parameters[index]), {
                ...value, extra: value.extra.map(item => ({ ...item, name: freshName(item.name, taken) }))
            }]));
            const extra = [...captured, ...[...bound.values()].flatMap(value => value.extra)];

            return this.#follow(declaration, { outer, bound, more: describe(extra, declaration), name: version });
        });
    }

    /**
     * Añade una función, si no está ya, y da su nombre. Se sabe antes que su código, por si se llama a sí misma. `container`: la
     * función en la que se declara, si se ve en el programa.
     */
    #add(key, name, build, container = null) {
        if (!this.#added.has(key)) {
            if (this.#added.size >= MAXIMUM_FUNCTIONS) { return null; }

            const entry = { name: typeof name === "string" ? name : name(), declaration: null, container };

            this.#added.set(key, entry);
            entry.declaration = build(entry.name);
        }

        return this.#added.get(key).name;
    }

    /** El mismo nombre, con marcas que no se ven para que no sea el de ninguna otra. */
    #newName(name) {
        let marked = name;

        do { marked += INTERNAL_NAME_MARK; } while (this.#names.has(marked));
        this.#names.add(marked);

        return marked;
    }

    // --- El código -----------------------------------------------------------------------

    /** El mismo nodo, si no cambia nada de lo que contiene. */
    #rewrite(node, scope) {
        if (Array.isArray(node)) {
            const items = node.filter(item => !isFunction(item) || !scope.raised.has(nameOf(item))).map(item => this.#rewrite(item, scope));

            return items.length === node.length && items.every((item, index) => item === node[index]) ? node : items;
        }
        if (node === null || typeof node !== "object" || isFunction(node)) { return node; }
        if (node.type === N.FUNCTION_CALL) { return this.#call(node, scope); }
        if (node.type === N.IDENTIFIER) {
            const value = scope.values.get(node.name);

            return value === undefined || value.name === node.name ? node : withChanges(node, { name: value.name });
        }

        const changes = {};

        for (const [key, value] of Object.entries(node)) {
            // Lo que recibe un valor y el nombre de un arreglo son variables.
            const isPlace = key === "identifier" || key === "left" && node.type === N.ASSIGNMENT && value.type === N.IDENTIFIER ||
                key === "identifiers" && value.every(({ type }) => type === N.IDENTIFIER);
            const rewritten = key === "location" || isPlace ? value : this.#rewrite(value, scope);

            if (rewritten !== value) { changes[key] = rewritten; }
        }

        return Object.keys(changes).length === 0 ? node : withChanges(node, changes);
    }

    #call(node, scope) {
        if (node.isAttempt) { return this.#attempt(node, scope); }

        const written = nameOf(node);
        const value = scope.values.get(written);
        const isKnown = value !== undefined || !scope.variables.has(written) && !this.#globals.has(written);
        const name = value?.name ?? written;
        const given = node.arguments;
        const extra = value?.extra ?? [];

        // Con otra cantidad de argumentos el programa se detiene.
        if (!isKnown || value !== undefined && value.arity !== given.length) { return this.#callTo(node, written, this.#rewrite(given, scope)); }
        if (CALLING.has(name) && !this.#names.has(name)) { return this.#walk(node, name, scope); }

        const source = this.#sources.get(name);
        const received = source === undefined || source.declaration.parameters.length !== given.length ? [] : given.flatMap((argument, index) => {
            const isFixed = !changesParameter(source.declaration, index);
            const found = isFixed ? this.#valueOf(argument, scope) : null;

            return found === null ? [] : [{ index, value: found }];
        });
        const version = received.length === 0 ? null : this.#versionOf(name, received);

        if (version === null) { return this.#callTo(node, name, [...this.#rewrite(given, scope), ...variablesIn(extra, node)]); }

        return this.#callTo(node, version, [
            ...this.#rewrite(given.filter((_, index) => !received.some(item => item.index === index)), scope),
            ...variablesIn([...extra, ...received.flatMap(item => item.value.extra)], node)
        ]);
    }

    /** `Mapear(A, Doble)` y las demás que recorren un arreglo. */
    #walk(node, walker, scope) {
        const [array, written, ...rest] = node.arguments;
        const value = this.#valueOf(written, scope);
        const count = argumentsGiven(walker);

        if (value === null || value.arity !== count || rest.length !== count - 1) {
            return this.#callTo(node, walker, this.#rewrite(node.arguments, scope));
        }

        const element = this.#sources.get(value.name)?.declaration.parameters[count - 1];
        const source = unwrapGroup(array);
        const rank = Math.max(1, (element?.dimensions.length ?? 0) + 1, source.type === N.IDENTIFIER ? arrayRank(scope.declaration, source.name) : 1);
        const name = this.#add(JSON.stringify([walker, value.name, rank]), () => this.#newName(receivingFunctionName(walker, [value.name])), own =>
            arrayWalk(walker, { name: own, received: value, rank, location: node.location }));

        return name === null ? this.#callTo(node, walker, this.#rewrite(node.arguments, scope))
            : this.#callTo(node, name, [...this.#rewrite([array, ...rest], scope), ...variablesIn(value.extra, node)]);
    }

    /** Una llamada que hace `Intentar`: a la función que se conoce la llama otra, que da lo mismo que ella o NULO. */
    #attempt(node, scope) {
        const found = this.#call(withChanges(node, { isAttempt: false }), scope);
        const name = nameOf(found);
        const isVariable = scope.variables.has(name) || this.#globals.has(name);

        if (isVariable || !this.#names.has(name) && libraryArity(name) === null) { return found; }

        const parameters = this.#sources.get(name)?.declaration.parameters;
        const ranks = found.arguments.map((argument, index) => {
            const source = unwrapGroup(argument);

            return Math.max(parameters?.[index]?.dimensions.length ?? 0, index === 0 && takesArray(name) ? 1 : 0,
                source.type === N.IDENTIFIER ? arrayRank(scope.declaration, source.name) : source.type === N.ARRAY_EXPRESSION ? 1 : 0);
        });
        const attempt = this.#add(JSON.stringify([S.TRY, name, ranks]), () => this.#newName(receivingFunctionName(S.TRY, [name])), own =>
            attemptedCall({ name: own, received: name, ranks, location: node.location }));

        return withChanges(found, { identifier: withChanges(found.identifier, { name: attempt ?? S.TRY }) });
    }

    #callTo(node, name, values) {
        return name === nameOf(node) && values.length === node.arguments.length && values.every((value, index) => value === node.arguments[index]) ? node
            : withChanges(node, { identifier: name === nameOf(node) ? node.identifier : withChanges(node.identifier, { name }), arguments: values });
    }
}

/** Las variables que se dan además de los argumentos. */
const variablesIn = (extra, node) => extra.map(({ name }) => identifier(name, node));

const describe = (extra, node) => extra.map(({ name, rank }) => parameter({ name, dimensions: rank }, node));

function freshName(name, taken) {
    let free = name;

    for (let count = 2; taken.has(free); count += 1) { free = `${name}${count}`; }
    taken.add(free);

    return free;
}
