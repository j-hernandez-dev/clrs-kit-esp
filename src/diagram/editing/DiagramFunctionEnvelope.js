import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { maskComments } from "../../language/SourceComments.js";
import { walkStatements } from "../model/ProgramPaths.js";

/**
 * Las funciones de un programa, con sus parámetros y su profundidad. Una edición
 * sólo cambia las que le corresponden: así se nota, por ejemplo, que un texto
 * escrito en un campo declaró otra.
 */
function listFunctions(statements) {
    return [...walkStatements(statements)]
        .filter(({ statement }) => statement.type === NodeTypes.FUNCTION_DECLARATION)
        .map(({ statement, depth }) => ({
            declaration: statement,
            signature: describe(statement.identifier?.name, (statement.parameters ?? []).map(({ identifier }) => identifier?.name), depth)
        }));
}

function describe(name, parameters, depth) {
    return JSON.stringify([name ?? null, parameters, depth]);
}

const same = (left, right) => left.length === right.length && left.every((signature, index) => signature === right[index]);

/** Todas las funciones siguen igual, salvo las que se eliminan con `removed`. */
export function keepsFunctions(before, after, removed = []) {
    const omitted = new Set(listFunctions(removed).map(({ declaration }) => declaration));

    return same(
        listFunctions(before.statements).filter(({ declaration }) => !omitted.has(declaration)).map(({ signature }) => signature),
        listFunctions(after.statements).map(({ signature }) => signature)
    );
}

/** Sólo hay una función más, con ese nombre y esos parámetros. */
export function addsFunction(before, after, values) {
    const created = readSignature(values, 0);
    const signatures = listFunctions(after.statements).map(({ signature }) => signature);
    const position = signatures.indexOf(created);

    return position >= 0 && same(listFunctions(before.statements).map(({ signature }) => signature), signatures.toSpliced(position, 1));
}

/** Sólo cambia la firma de esa función. */
export function updatesFunction(before, after, declaration, values) {
    return same(
        listFunctions(before.statements).map(item => item.declaration === declaration
            ? readSignature(values, JSON.parse(item.signature)[2]) : item.signature),
        listFunctions(after.statements).map(({ signature }) => signature)
    );
}

/** Ninguna edición del diagrama cambia las estructuras: no las dibuja. */
export function keepsStructures(before, after) {
    const describeAll = ({ structures = [] }) => structures.map(({ identifier, fields }) =>
        JSON.stringify([identifier.name, ...fields.map(({ field, valueType }) => [field.name, valueType.name])]));

    return same(describeAll(before), describeAll(after));
}

function readSignature({ identifier, parameters }, depth) {
    const written = maskComments(parameters).trim();
    const names = written === "" ? [] : written.split(",").map(name => name.replace(/(?:\s*\[\s*\])+\s*$/u, "").trim());

    return describe(identifier.trim(), names, depth);
}
