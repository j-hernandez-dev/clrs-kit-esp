import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { unwrapGroup } from "../ast/expressions/GroupExpressionNode.js";
import { SemanticError } from "../errors/SemanticError.js";
import { acceptsArguments, describeParameter, explainArguments } from "../standard-library/CallArguments.js";
import { ENTRY_FUNCTION_NAME, TestingFunctionName as T } from "../standard-library/LibraryNames.js";
import { getStandardLibraryHelp } from "../standard-library/StandardLibraryHelpCatalog.js";
import { isFromLibrary, namesLibrary } from "./LibraryTypeRules.js";
import { isOnlyFunction } from "./SynchronousFunctions.js";

/**
 * Busca las llamadas que no dan a la función un argumento por parámetro. Las de una variable que
 * contiene una función se comprueban al ejecutar.
 *
 * @param {import("./ValueTypes.js").ValueTypes} types
 * @param {(error: SemanticError) => void} report
 */
export function checkCalls(types, report) {
    const { getSymbol } = types;
    const declared = groupBySymbol(types.functions, getSymbol);

    /** La función que nombra un identificador, o null si no es siempre la misma o no se conoce. */
    function resolve(identifier) {
        const symbol = getSymbol(identifier);

        if (isFromLibrary(symbol)) { return getStandardLibraryHelp(identifier.name); }

        const declarations = isOnlyFunction(symbol) ? declared.get(symbol) ?? [] : [];

        // De un nombre repetido ya se avisó.
        return declarations.length === 1 ? describe(declarations[0]) : null;
    }

    for (const call of types.calls) {
        const { identifier, arguments: values } = call;
        const callable = resolve(identifier);

        if (callable === null) { continue; }

        const problem = explainArguments(callable, values.length);

        if (problem !== null) {
            report(SemanticError.argumentCount(locate(call, callable), problem));
        } else if (namesLibrary(identifier, getSymbol, T.ASSERT_ERROR)) {
            checkErrorAssertion(values);
        }
    }

    /** `AfirmarError(Retirar, [100])`: los argumentos de la función van en el arreglo. */
    function checkErrorAssertion([target, list]) {
        const callable = target.type === N.IDENTIFIER ? resolve(target) : null;
        const array = unwrapGroup(list);

        if (callable === null || array.type !== N.ARRAY_EXPRESSION) { return; }

        const problem = explainArguments(callable, array.elements.length, "en el arreglo");

        if (problem !== null) { report(SemanticError.argumentCount(array, problem)); }
    }

    for (const { identifier, parameters } of types.functions) {
        if (identifier.name === ENTRY_FUNCTION_NAME && parameters.length > 0) {
            report(SemanticError.entryWithParameters(parameters[0]));
        }
    }
}

/**
 * Lo mismo de `x.F(…)`, o null. A cuál de los métodos con ese nombre se llama lo dice, al ejecutar, la
 * estructura a la que apunte: aquí basta con que alguno admita los argumentos.
 *
 * @param {any} call
 * @param {readonly any[]} declarations las de esos métodos
 */
export function explainMethodArguments(call, declarations) {
    const received = call.arguments.length;
    const callables = declarations.map(describe);

    if (callables.length === 0 || callables.some(callable => acceptsArguments(callable, received))) { return null; }

    return callables.length === 1
        ? SemanticError.argumentCount(locate(call, callables[0]), explainArguments(callables[0], received))
        : SemanticError.noMethodAccepts(call, callables, received);
}

function groupBySymbol(functions, getSymbol) {
    const grouped = new Map();

    for (const declaration of functions) {
        const symbol = getSymbol(declaration.identifier);

        grouped.set(symbol, [...grouped.get(symbol) ?? [], declaration]);
    }

    return grouped;
}

const describe = ({ identifier, parameters }) => ({ name: identifier.name, parameters: parameters.map(describeParameter) });

/** Los argumentos que sobran o, si faltan, la llamada. */
function locate(call, { parameters }) {
    const extra = call.arguments.slice(parameters.length);

    return extra.length === 0 ? call : {
        ...extra[0],
        location: { ...extra[0].location, endLine: extra.at(-1).location.endLine, endColumn: extra.at(-1).location.endColumn }
    };
}
