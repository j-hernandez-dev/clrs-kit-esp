import { NodeTypes } from "../../ast/core/NodeTypes.js";
import {
    casesFunctionOf, describeTestName, isCasesFunction, isTestFunction
} from "../../standard-library/testing/TestConventions.js";
import { readTestTags } from "./TestTags.js";

/**
 * Las pruebas que declara un archivo. No ejecuta nada ni mira los archivos que
 * incluye: sus funciones `Probar…` son de ellos.
 *
 * @typedef {import("./TestTags.js").Location} Location
 * @typedef {{
 *   name: string, title: string, parameters: readonly string[], casesFunction: string|null,
 *   tags: readonly string[], location: Location, nameLocation: Location
 * }} ProgramTest `casesFunction` es la que da sus datos, si tiene parámetros.
 * @typedef {{ name: string, parameters: readonly string[], nameLocation: Location }} CasesFunction
 *
 * @param {{ ast: any, sourceCode: string }} document `ast` es el del archivo, sin los que incluye
 * @returns {Readonly<{
 *   tests: readonly ProgramTest[],
 *   cases: readonly CasesFunction[],
 *   tagProblems: readonly (import("./TestTags.js").TagProblem | { kind: "misplaced", text: string, location: Location })[]
 * }>}
 */
export function readTestProgram({ ast, sourceCode }) {
    const functions = (ast?.statements ?? []).filter(node => node.type === NodeTypes.FUNCTION_DECLARATION);
    const { lines, problems } = readTestTags(sourceCode);
    const tagsByStart = new Map();

    for (const { tags, target } of lines) {
        const start = startOf(target);

        tagsByStart.set(start, [...tagsByStart.get(start) ?? [], ...tags]);
    }

    const tests = functions
        .filter(node => isTestFunction(node.identifier.name))
        .map(node => {
            const { name } = node.identifier;
            const parameters = parametersOf(node);

            return Object.freeze({
                name,
                title: describeTestName(name),
                parameters,
                casesFunction: parameters.length === 0 ? null : casesFunctionOf(name),
                tags: Object.freeze([...new Set(tagsByStart.get(startOf(node.location)))]),
                location: node.location,
                nameLocation: node.identifier.location
            });
        });
    const testStarts = new Set(tests.map(test => startOf(test.location)));

    return Object.freeze({
        tests: Object.freeze(tests),
        cases: Object.freeze(functions
            .filter(node => isCasesFunction(node.identifier.name))
            .map(node => Object.freeze({
                name: node.identifier.name,
                parameters: parametersOf(node),
                nameLocation: node.identifier.location
            }))),
        tagProblems: Object.freeze([
            ...problems,
            ...lines
                .filter(({ tags, target }) => tags.length > 0 && !testStarts.has(startOf(target)))
                .map(({ location }) => ({ kind: "misplaced", text: "", location }))
        ])
    });
}

function parametersOf(node) {
    return Object.freeze((node.parameters ?? []).map(parameter => parameter.identifier.name));
}

function startOf(location) {
    return location == null ? null : `${location.startLine}:${location.startColumn}`;
}
