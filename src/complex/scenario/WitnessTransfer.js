import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { canonicalCostExpressionKey } from "../algebra/CostExpressionCanonicalizer.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { evaluatedEntries } from "../ir/ExpressionEvaluation.js";
import { lengthSymbol } from "../../standard-library/LibraryNames.js";
import { toAffine } from "./AffineReading.js";
import { costNameOf } from "../algebra/CostName.js";

/**
 * Qué casos extremos de un auxiliar puede provocar quien lo llama.
 *
 * El mejor y el peor caso de `BUSCAR(A, x)` existen para algún `A` y algún `x`,
 * pero una función que antes hizo `A[0] = x` no puede darle los del peor caso,
 * y `G(A) + H(A)` no abarata las dos llamadas si piden datos contrarios. Un
 * sitio de llamada transfiere los casos del auxiliar:
 *
 * - si le pasa sus propios parámetros intactos: cualquier entrada del auxiliar
 *   es entonces una de quien llama;
 * - si el testigo son arreglos constantes y quien llama sólo mueve elementos: el
 *   arreglo sigue siendo constante aunque se intercambien sus posiciones.
 */

const CONSTANT_WITNESS = /^pool-/u;

/**
 * Llamadas de una función a otras del programa, con lo que hace falta para
 * saber si llegan con los datos intactos.
 *
 * @param {any} functionNode Declaración analizada.
 * @param {Map<string, any>} functions Funciones del programa.
 * @param {(node: any) => Set<string>} writtenIn Arreglos que puede escribir un
 *   fragmento, también a través de llamadas.
 * @param {(node: any) => object|null} costOf Expresión de costo de una llamada.
 */
export function callSiteData(functionNode, functions, writtenIn, costOf) {
    const sites = [];
    const writes = [];
    const visit = (node, inLoop) => {
        if (node == null || typeof node !== "object") {
            return;
        }

        if (Array.isArray(node)) {
            node.forEach(item => visit(item, inLoop));
            return;
        }

        const repeats = inLoop ||
            node.type === NodeTypes.WHILE_STATEMENT ||
            node.type === NodeTypes.FOR_STATEMENT;

        if (node.type === NodeTypes.FUNCTION_CALL && functions.has(node.identifier.name)) {
            const written = writtenIn(node);

            sites.push({
                callee: node.identifier.name,
                arguments: node.arguments.map(unwrapGroup),
                cost: costOf(node),
                inLoop,
                written,
                node
            });
            writes.push({ node, written });
        } else if (node.type === NodeTypes.FUNCTION_CALL) {
            writes.push({ node, written: writtenIn(node) });
        } else if (node.type === NodeTypes.ASSIGNMENT && node.left.type === NodeTypes.ACCESS) {
            writes.push({ node, written: writtenIn(node) });
        } else if (node.type === NodeTypes.READ_STATEMENT) {
            writes.push({ node, written: writtenIn(node) });
        }

        for (const [key, value] of evaluatedEntries(node)) {
            if (key !== "location") {
                visit(value, repeats);
            }
        }
    };

    visit(functionNode.body, false);

    return Object.freeze(sites.map(site => Object.freeze({
        ...site,
        // Arreglos que otra instrucción puede haber cambiado, o esta misma
        // llamada en una vuelta anterior.
        touched: new Set(writes.flatMap(({ node, written }) =>
            node === site.node && !site.inLoop ? [] : [...written]
        ))
    })));
}

/** El costo propio es el mismo con cualquier testigo: no lo deciden los datos. */
function ownCostIgnoresData(node) {
    const bounds = node.executionBounds ?? {};
    const keys = side => new Set(Object.values(bounds).map(bound =>
        canonicalCostExpressionKey(bound[side])
    ));

    return keys("low").size <= 1 && keys("high").size <= 1;
}

/** Parámetros del auxiliar que son datos: los demás sólo fijan tamaños, o no deciden nada. */
function dataPositions({ parameters, inputs }) {
    return parameters
        .map((name, index) => ({ name, index }))
        .filter(({ name }) => !inputs.sizeParameters.has(name) && !inputs.unusedParameters.has(name));
}

function passesInputs(site, callee, caller) {
    const data = dataPositions(callee);
    const names = data.map(({ index }) => site.arguments[index])
        .map(argument => argument?.type === NodeTypes.IDENTIFIER ? argument.name : null);
    const free = name => name != null &&
        caller.parameters.includes(name) &&
        !caller.inputs.sizeParameters.has(name) &&
        !site.touched.has(name);
    // Un literal que sólo se compara con los elementos del arreglo no ata
    // nada: el arreglo puede contenerlo o no.
    const literal = ({ name, index }) =>
        site.arguments[index]?.type === NodeTypes.NUMBER_LITERAL &&
        callee.inputs.freeScalars.has(name);
    const literals = data.filter(literal);

    return literals.length <= 1 &&
        data.every((item, position) => literal(item) || free(names[position])) &&
        new Set(names.filter(Boolean)).size === names.filter(Boolean).length;
}

function passesConstants(site, callee, caller) {
    const { inputs } = caller;

    return dataPositions(callee).every(({ name, index }) => {
        const argument = site.arguments[index];
        const given = argument?.type === NodeTypes.IDENTIFIER ? argument.name : null;

        if (given == null) {
            return false;
        }

        // Un arreglo declarado sin corchetes se reconoce por sus elementos.
        return callee.inputs.arrayParameters.has(name) || callee.inputs.poolArrays.has(name)
            ? inputs.poolArrays.has(given)
            : inputs.freeScalars.has(given) || inputs.valueParameters.has(given) ||
                inputs.freeFlags.has(given);
    });
}

/**
 * Qué conserva una recursión de un nivel al siguiente.
 *
 * `T(n) = T(n - 1) + n` describe a `R(x, n)` cuando `x` manda trabajar en todos
 * los niveles. `R(0, n - 1)` sólo trabaja en el primero: el caso extremo de un
 * nivel no es entonces el de la recursión.
 *
 * @param {object[]} members Nodos de costo de las funciones que se llaman entre
 *   sí; uno solo si la recursión es directa.
 * @param {(member: object) => Iterable<string>} measured Parámetros de la medida:
 *   disminuyen, y lo que se decide sobre ellos sólo falla en los últimos niveles.
 * @returns {{ data: boolean, constants: boolean, scale: boolean, keeps: (oracle: object) => boolean }}
 *   Cada nivel recibe los mismos datos; al menos, un arreglo constante lo sigue
 *   siendo; lo decidido para valores grandes se mantiene; todos los niveles
 *   reciben ese testigo constante.
 */
export function keptByLevels(members, measured) {
    const byName = new Map(members.map(member => [member.functionName, member]));
    const calls = members.flatMap(caller => (caller.dataSites ?? [])
        .filter(({ callee }) => byName.has(callee))
        .map(site => ({ site, caller, callee: byName.get(site.callee) }))
    );
    const argumentName = (site, index) =>
        site.arguments[index]?.type === NodeTypes.IDENTIFIER ? site.arguments[index].name : null;
    const scaleWith = pool => calls.every(({ site, caller, callee }) => {
        const decreasing = new Set(measured(callee));
        const { sizeParameters, arrayParameters } = callee.inputData.inputs;

        // Lo que no es un tamaño no se decide a escala: lo prueban los testigos.
        return callee.inputData.parameters.every((name, index) =>
            !callee.scaleDecided.has(name) ||
            !sizeParameters.has(name) && !arrayParameters.has(name) ||
            decreasing.has(name) ||
            neverBelow(withElements(site.arguments[index], caller.inputData.inputs.poolArrays, pool), name)
        );
    });
    const constantsWith = oracle => calls.every(({ site, caller, callee }) =>
        dataPositions(callee.inputData).every(({ name, index }) => {
            const [given, inputs] = [callee, caller].map(node => node.inputData.inputs);

            return staysConstant(name, argumentName(site, index), given, inputs) ||
                oracle?.extreme === true && staysExtreme(
                    name, withElements(site.arguments[index], inputs.poolArrays, oracle.pool), given
                );
        })
    );
    const scale = scaleWith(null);

    return Object.freeze({
        data: calls.every(({ site, callee }) =>
            dataPositions(callee.inputData).every(({ name, index }) =>
                argumentName(site, index) === name && !site.touched.has(name)
            )
        ),
        constants: constantsWith(null),
        scale,
        keeps: oracle => constantsWith(oracle) && (scale || scaleWith(oracle.pool))
    });
}

/**
 * Un escalar mayor que todo lo demás lo sigue siendo aunque cada nivel le sume o
 * le reste algo: basta que empiece siendo bastante grande. No vale si se compara
 * con otro escalar, que se movería a la vez.
 */
function staysExtreme(name, argument, { freeScalars, valueParameters }) {
    const affine = freeScalars.size + valueParameters.size === 1 && valueParameters.has(name)
        ? toAffine(argument)
        : null;
    const terms = Object.entries(affine?.coefficients ?? {}).filter(([, value]) => value !== 0);

    return terms.length === 1 && terms[0][0] === name && terms[0][1] >= 1;
}

/** La expresión con los elementos de los arreglos constantes sustituidos por su valor. */
function withElements(node, poolArrays, pool) {
    if (pool == null || node == null || typeof node !== "object") {
        return node;
    }

    if (Array.isArray(node)) {
        return node.map(item => withElements(item, poolArrays, pool));
    }

    return node.type === NodeTypes.ACCESS && poolArrays.has(node.identifier.name)
        ? { type: NodeTypes.NUMBER_LITERAL, value: pool }
        : Object.fromEntries(Object.entries(node).map(([key, value]) =>
            [key, key === "location" ? value : withElements(value, poolArrays, pool)]
        ));
}

/** El dato que recibe el nivel siguiente vale lo mismo que éste con cualquier testigo constante. */
function staysConstant(name, given, callee, caller) {
    const same = kind => callee[kind].has(name) && caller[kind].has(given);

    return given != null && (
        given === name && !callee.arrayParameters.has(name) ||
        same("poolArrays") || same("poolVariables") || same("freeFlags") ||
        [callee.freeScalars, callee.valueParameters].some(names => names.has(name)) &&
            [caller.freeScalars, caller.valueParameters].some(names => names.has(given))
    );
}

/** `x + 2` no queda por debajo de `x`. */
function neverBelow(argument, name) {
    const affine = argument == null ? null : toAffine(argument);
    const terms = Object.entries(affine?.coefficients ?? {}).filter(([, value]) => value !== 0);

    return terms.length === 1 && terms[0][0] === name && terms[0][1] >= 1 && affine.constant >= 0;
}

/**
 * Parámetros decididos a escala, también dentro de los auxiliares que los
 * reciben: con `H(k)` que hace `si k > 5`, llamarla con `x` decide sobre `x`.
 *
 * @param {Iterable<object>} nodes Nodos de costo de todas las funciones.
 */
export function propagateScaleDecisions(nodes) {
    const byName = new Map([...nodes].map(node => [node.functionName, node]));

    for (let changed = true; changed;) {
        changed = false;

        for (const caller of byName.values()) {
            for (const site of caller.dataSites ?? []) {
                const callee = byName.get(site.callee);

                callee?.inputData.parameters.forEach((parameter, index) => {
                    if (!callee.scaleDecided.has(parameter)) {
                        return;
                    }

                    const names = namesOutsideAccess(site.arguments[index]);

                    for (const [own, derived] of caller.derivedNames) {
                        if (!caller.scaleDecided.has(own) && [...names].some(name => derived.has(name))) {
                            caller.scaleDecided.add(own);
                            changed = true;
                        }
                    }
                });
            }
        }
    }
}

/**
 * Funciones llamadas cuyo caso extremo no se puede atribuir a quien llama.
 *
 * @param {object} caller Nodo de costo de quien llama.
 * @param {"best"|"worst"} scenario
 * @param {(costName: string) => object|null} nodeOf Nodo de una función.
 * @param {(call: object) => boolean} dependsOnData Con esos argumentos, el
 *   orden de la llamada (una expresión de costo) cambia según los datos.
 * @param {ReturnType<typeof keptByLevels>|null} levels Si quien llama es
 *   recursivo, lo que recibe cada nivel.
 * @returns {Set<string>} Nombres de costo (`TBUSCAR`).
 */
export function untransferredCallees(caller, scenario, nodeOf, dependsOnData, levels = null) {
    const sites = (caller.dataSites ?? [])
        .map(site => ({ ...site, costName: costNameOf(site.callee), callee: nodeOf(costNameOf(site.callee)) }))
        .filter(({ callee, cost }) =>
            callee != null && callee !== caller && cost != null && dependsOnData(cost)
        );

    if (sites.length === 0) {
        return new Set();
    }

    // Si los datos deciden también el costo propio, su caso favorable puede
    // pedir lo contrario que el del auxiliar.
    if (!ownCostIgnoresData(caller) || levels?.scale === false) {
        return new Set(sites.map(({ costName }) => costName));
    }

    const intact = site => levels?.data !== false &&
        passesInputs(site, site.callee.inputData, caller.inputData);
    const witnessOf = node => node.scenarioAsymptoticAnalysis?.witnesses?.[scenario]?.id ?? null;
    const constant = site => levels?.constants !== false &&
        CONSTANT_WITNESS.test(witnessOf(site.callee) ?? "") &&
        passesConstants(site, site.callee.inputData, caller.inputData);

    // Para el peor caso basta que cada llamada lo alcance con alguna entrada:
    // el máximo de varias no baja del promedio. El mejor exige una misma
    // entrada que abarate todas a la vez.
    if (scenario === "worst") {
        return new Set(sites
            .filter(site => !intact(site) && !constant(site))
            .map(({ costName }) => costName));
    }

    const witnesses = new Set(sites.map(({ callee }) => witnessOf(callee)));
    const together = sites.length === 1 && intact(sites[0]) ||
        witnesses.size === 1 && sites.every(constant);

    return together ? new Set() : new Set(sites.map(({ costName }) => costName));
}

/**
 * Las variables que se calculan con cada parámetro, empezando por él mismo.
 *
 * @param {any} functionNode Declaración analizada.
 * @returns {Map<string, Set<string>>}
 */
export function derivedNames(functionNode) {
    const assignments = [];
    const visit = node => {
        if (node == null || typeof node !== "object") {
            return;
        }

        if (node.type === NodeTypes.ASSIGNMENT && node.left.type === NodeTypes.IDENTIFIER) {
            assignments.push({ name: node.left.name, sources: namesOutsideAccess(node.right) });
        }

        Object.entries(node).forEach(([key, value]) => key !== "location" && visit(value));
    };

    visit(functionNode.body);

    return new Map(functionNode.parameters.map(({ identifier }) => {
        const derived = new Set([identifier.name]);

        for (let size = 0; size !== derived.size;) {
            size = derived.size;

            for (const { name, sources } of assignments) {
                if ([...sources].some(source => derived.has(source))) {
                    derived.add(name);
                }
            }
        }

        return [identifier.name, derived];
    }));
}

/** Parámetros con los que alguna condición se decidió suponiendo que crecen. */
export function scaleDecidedParameters({ parameters }, { measures, arrayParameters }) {
    return new Set(parameters
        .map(({ identifier }) => identifier.name)
        .filter(name => measures.decided.has(arrayParameters.has(name) ? lengthSymbol(name) : name)));
}

/**
 * La condición se decide sólo porque se supone que los parámetros crecen: `k < 5`,
 * y no `k + 1 > 0`.
 *
 * @param {object} oracle Testigo (ver WitnessEvaluation.js).
 * @param {object} condition
 * @param {import("./FactContext.js").FactContext} context
 */
export function isDecidedByGrowth(oracle, condition, context) {
    return oracle.evaluate(condition, context) != null &&
        oracle.evaluateAnySize?.(condition, context) == null;
}

/**
 * Parámetros que, al suponerlos grandes, dejan trabajo fuera de los casos extremos.
 *
 * @param {Map<string, Set<string>>} derived Ver `derivedNames`.
 * @param {object[]} conditions Las que descartaron una rama o un ciclo por eso.
 */
export function parametersThatLoseWork(derived, conditions) {
    const names = new Set(conditions.flatMap(condition => [...namesOutsideAccess(condition)]));

    return new Set([...derived]
        .filter(([, values]) => [...values].some(name => names.has(name)))
        .map(([parameter]) => parameter));
}

/** Variables cuyo valor interviene; un índice sólo elige un dato. */
function namesOutsideAccess(node, names = new Set()) {
    if (node == null || typeof node !== "object") {
        return names;
    }

    if (Array.isArray(node)) {
        node.forEach(item => namesOutsideAccess(item, names));
        return names;
    }

    if (node.type === NodeTypes.IDENTIFIER) {
        names.add(node.name);
    } else if (node.type !== NodeTypes.ACCESS) {
        for (const [key, value] of evaluatedEntries(node)) {
            if (key !== "location" && !(node.type === NodeTypes.FUNCTION_CALL && key === "identifier")) {
                namesOutsideAccess(value, names);
            }
        }
    }

    return names;
}
