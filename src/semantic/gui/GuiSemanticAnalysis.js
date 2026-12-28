import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { SemanticError } from "../../errors/SemanticError.js";
import { decodeLanguageStringLiteral } from "../../language/StringLiteralSemantics.js";
import { isGuiValueInDomain } from "../../standard-library/gui/GuiContractValidation.js";
import { GUI_COMPONENTS } from "../../standard-library/gui/GuiComponentCatalog.js";
import { walkAST } from "../../ast/visitors/walkAST.js";
import { findSynchronousFunctions, isOnlyFunction } from "../SynchronousFunctions.js";
import { detectGuiUsage, resolvedGuiDefinition, resolvedGuiIdentifierDefinition } from "./GuiUsageDetector.js";
import { GuiFunctionName as G } from "../../standard-library/LibraryNames.js";

const immediateEvents = new Set(Object.values(GUI_COMPONENTS).flatMap(component =>
    Object.values(component.events).filter(event => event.returnPolicy === "synchronous-boolean").map(event => event.name)));

/** Lo que da cada evento a su función. El mismo nombre puede dar más en un componente que en otro. */
const eventParameters = new Map();
for (const { name, parameters } of Object.values(GUI_COMPONENTS).flatMap(component => Object.values(component.events))) {
    const names = parameters.map(parameter => parameter.name);
    const known = eventParameters.get(name);

    eventParameters.set(name, {
        name, count: Math.max(names.length, known?.count ?? 0),
        names, isAlwaysSame: known === undefined || (known.isAlwaysSame && known.names.join() === names.join())
    });
}

export function analyzeGuiSemantics(ast, context) {
    const model = { getSymbol: node => context.symbolByNode.get(node) ?? null,
        methodsNamed: name => context.methodsNamed(name),
        librariesFrom: () => context.librariesFrom(), linkage: context.linkage };
    const usage = detectGuiUsage(ast, model);
    const callbacks = new WeakMap();
    const synchronousFunctions = new Set();
    if (!usage.requiresGui) { return { usage, callbacks, synchronousFunctions }; }
    walkAST(ast, (node, _owner, parent) => {
        if (node.type !== N.IDENTIFIER || !resolvedGuiIdentifierDefinition(node, model)) { return; }
        if (parent?.type === N.FUNCTION_CALL && parent.identifier === node) { return; }
        if (resolvedGuiDefinition(parent, model)?.name === G.CONNECT && parent.arguments[2] === node) { return; }
        context.report(new SemanticError("Las funciones GUI deben invocarse directamente; no pueden almacenarse ni pasarse como valores.", node,
            { code: "CLRS_GUI_FUNCTION_REFERENCE_NOT_ALLOWED" }));
    });
    const callbackCalls = [];
    const parameterCounts = new Map();
    walkAST(ast, node => {
        if (node.type === N.FUNCTION_DECLARATION) { parameterCounts.set(model.getSymbol(node.identifier), node.parameters.length); }
    });
    const report = (code, message, node) => context.report(new SemanticError(message, node, { code }));

    for (const { node, definition } of usage.calls) {
        const args = node.arguments ?? [];
        // De los que faltan o sobran avisa `checkCalls`, como en cualquier llamada.
        if (args.length !== definition.arity) { continue; }
        args.forEach((argument, index) => {
            const domain = definition.parameters[index].domain;
            if (domain.role === "resolved-clrs-function") { return; }
            const constant = guiConstantValue(argument);
            if (constant.known && !isGuiValueInDomain(constant.value, domain)) {
                const code = domain.role === "component-id" ? "CLRS_GUI_INVALID_ID"
                    : definition.name === G.SET_THEME ? "CLRS_GUI_INVALID_THEME_NAME"
                    : definition.name === G.SET_THEME_MODE ? "CLRS_GUI_INVALID_THEME_MODE" : "CLRS_GUI_INVALID_ARGUMENT";
                report(code, `El argumento «${definition.parameters[index].name}» no es válido para ${definition.name}.`, argument);
            }
        });
        for (const rule of definition.constraints) {
            if (rule.kind !== "ordered-range") { continue; }
            const at = name => guiConstantValue(args[definition.parameters.findIndex(parameter => parameter.name === name)]);
            const minimum = at(rule.minimum), maximum = at(rule.maximum);
            if (minimum.known && maximum.known && minimum.value > maximum.value) {
                report("CLRS_GUI_INVALID_ARGUMENT", "El mínimo no puede superar al máximo del rango GUI.", node);
            }
        }
        if (definition.name !== G.CONNECT) { continue; }
        const argument = args[2];
        const symbol = argument.type === N.IDENTIFIER ? model.getSymbol(argument) : null;
        if (!isOnlyFunction(symbol)) {
            report("CLRS_GUI_INVALID_CALLBACK", `${G.CONNECT} requiere un identificador de función CLRS, no una cadena, llamada ni variable.`, argument);
            continue;
        }
        const event = guiConstantValue(args[1]);
        const problem = event.known ? explainCallback(symbol.declarations[0].node, parameterCounts.get(symbol), eventParameters.get(event.value)) : null;

        if (problem !== null) { report("CLRS_GUI_CALLBACK_PARAMETERS", problem, argument); }
        callbackCalls.push({ node, argument, symbol, event });
    }

    const candidates = findSynchronousFunctions(ast, model);
    const markSynchronous = symbol => {
        if (synchronousFunctions.has(symbol)) { return; }
        synchronousFunctions.add(symbol);
        candidates.get(symbol).calls.forEach(markSynchronous);
    };
    for (const call of callbackCalls) {
        const synchronous = candidates.has(call.symbol);
        callbacks.set(call.node, Object.freeze({ symbol: call.symbol, synchronous, location: call.argument.location }));
        if (synchronous) { markSynchronous(call.symbol); }
        else if (call.event.known && immediateEvents.has(call.event.value)) {
            report("CLRS_GUI_CALLBACK_REQUIRES_SYNC", `El evento «${call.event.value}» requiere respuesta inmediata. Su callback no puede leer entrada, esperar archivos/diálogos ni realizar llamadas potencialmente asíncronas.`, call.argument);
        }
    }
    return { usage, callbacks, synchronousFunctions };
}

/**
 * Por qué una función no sirve para un evento, o null. Puede declarar menos parámetros, si no le interesa
 * todo lo que da; con más, los últimos no tendrían ningún valor.
 */
function explainCallback({ name }, count, given) {
    if (given === undefined || count <= given.count) { return null; }

    return `«${name}» tiene ${count} parámetros, y el evento «${given.name}» sólo da ${given.count === 1 ? "1 valor" : `${given.count} valores`}` +
        `${given.isAlwaysSame ? `: ${given.names.join(", ")}` : ""}.`;
}

export function guiConstantValue(node) {
    if (!node) { return { known: false }; }
    switch (node.type) {
        case N.STRING_LITERAL: return { known: true, value: decodeLanguageStringLiteral(node.value) };
        case N.NUMBER_LITERAL:
        case N.SCIENTIFIC_LITERAL: return { known: true, value: Number(node.value) };
        case N.BOOLEAN_LITERAL: return { known: true, value: node.value === true || node.value === "TRUE" };
        case N.NULL_LITERAL: return { known: true, value: null };
        case N.GROUP_EXPRESSION: return guiConstantValue(node.expression);
        case N.UNARY: {
            const operand = guiConstantValue(node.operand);
            if (operand.known && typeof operand.value === "number" && ["-", "+"].includes(node.operator)) {
                return { known: true, value: node.operator === "-" ? -operand.value : operand.value };
            }
            break;
        }
        case N.ARRAY_EXPRESSION: {
            const values = node.elements.map(guiConstantValue);
            if (values.every(item => item.known)) { return { known: true, value: values.map(item => item.value) }; }
            break;
        }
    }
    return { known: false };
}
