import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { ASTFactory } from "../../ast/utils/ASTFactory.js";
import { LocationHelper } from "../../ast/utils/LocationHelper.js";
import { forLoopStep } from "../../ast/statements/ForNode.js";
import { DIAGRAM_EDITABLE_FIGURES, DIAGRAM_STRUCTURAL_FIGURES } from "../editing/DiagramEditSchema.js";

/**
 * De qué se compone cada figura editable. El modelo toma de aquí lo que enseñan
 * las figuras y sus formularios; la edición, dónde está escrito cada campo.
 */
const forNodes = statement => ({
    variable: [statement.initializer.left],
    initialValue: [statement.initializer.right],
    finalValue: [statement.condition.right],
    // Vacío si el ciclo usa el paso implícito 1.
    step: [forLoopStep(statement)].filter(step => step != null)
});

/** `p.CumplirAnios`, sin sus paréntesis: ocupa el lugar del nombre de una función. */
const methodName = ({ object, method }) => ASTFactory.fieldAccess(object, method, [],
    LocationHelper.fromMerge(object.location, method.location));

const FIELD_NODES = Object.freeze({
    [DIAGRAM_EDITABLE_FIGURES.RETURN]: ({ expression }) => ({ expression: [expression] }),
    [DIAGRAM_EDITABLE_FIGURES.ASSIGNMENT]: ({ left, right }) => ({ target: [left], expression: [right] }),
    [DIAGRAM_EDITABLE_FIGURES.READ]: ({ identifiers }) => ({ variables: identifiers ?? [] }),
    [DIAGRAM_EDITABLE_FIGURES.WRITE]: ({ expressions }) => ({ expressions: expressions ?? [] }),
    [DIAGRAM_EDITABLE_FIGURES.IF]: ({ condition, elseIfBranches }, part) => ({
        condition: [part === 0 ? condition : elseIfBranches[part - 1].condition]
    }),
    [DIAGRAM_EDITABLE_FIGURES.WHILE]: ({ condition }) => ({ condition: [condition] }),
    [DIAGRAM_EDITABLE_FIGURES.FOR_TO]: forNodes,
    [DIAGRAM_EDITABLE_FIGURES.FOR_DOWNTO]: forNodes,
    [DIAGRAM_EDITABLE_FIGURES.FUNCTION_CALL]: statement => ({
        identifier: [statement.type === NodeTypes.METHOD_CALL ? methodName(statement) : statement.identifier],
        arguments: statement.arguments ?? []
    }),
    [DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION]: ({ identifier, parameters }) => ({
        identifier: [identifier], parameters: parameters ?? []
    })
});

/**
 * Los nodos del árbol que forman cada campo.
 *
 * @param {string} figure
 * @param {any} statement
 * @param {number} [part] la decisión `sino si`, desde 1
 * @returns {Record<string, readonly any[]>}
 */
export function getFieldNodes(figure, statement, part = 0) {
    return FIELD_NODES[figure](statement, part);
}

/**
 * El texto de cada campo.
 *
 * @param {{ visit(node: any): string }} expressionVisitor
 * @param {string} figure
 * @param {any} statement
 * @param {number} [part]
 * @returns {Record<string, string>}
 */
export function describeFields(expressionVisitor, figure, statement, part = 0) {
    const fields = getFieldNodes(figure, statement, part);

    for (const name in fields) {
        fields[name] = fields[name].map(node => expressionVisitor.visit(node)).join(", ");
    }

    return fields;
}
