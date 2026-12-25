import { NodeTypes } from "../ast/core/NodeTypes.js";
import { ENTRY_FUNCTION_NAME, LibraryModule, TestingFunctionName as T } from "../standard-library/LibraryNames.js";
import {
    isCasesFunction, isTestFile, isTestFunction, TEST_FILE_SUFFIX, testFunctionOf
} from "../standard-library/testing/TestConventions.js";
import { readTestProgram } from "./TestProgramReader.js";

export const TestDiagnosticCode = Object.freeze({
    WITHOUT_ASSERTIONS: "CLRS_TEST_WITHOUT_ASSERTIONS",
    WITHOUT_CASES: "CLRS_TEST_WITHOUT_CASES",
    UNUSED_CASES: "CLRS_TEST_UNUSED_CASES",
    EMPTY_FILE: "CLRS_TEST_EMPTY_FILE",
    NESTED: "CLRS_TEST_NESTED",
    OUTSIDE_FILE: "CLRS_TEST_OUTSIDE_FILE",
    TAGS: "CLRS_TEST_TAGS"
});

const NO_DIAGNOSTICS = Object.freeze([]);
const FIRST_LINE = Object.freeze({ startLine: 1, startColumn: 1, endLine: 1, endColumn: 1 });
// Preparar la entrada u obtener la salida no comprueba nada.
const CHECKS = new Set(Object.values(T).filter(name => name !== T.SET_INPUT && name !== T.GET_OUTPUT));

const TAG_MESSAGES = Object.freeze({
    singular: () => "Escribe «@etiquetas», en plural, aunque sólo haya una.",
    empty: () => "Faltan las etiquetas, separadas por comas: «@etiquetas humo, integracion».",
    invalid: text => `«${text}» no es una etiqueta: es una sola palabra, y varias se separan con comas.`,
    "line-comment": () => "Las etiquetas sólo se leen en un comentario de bloque: /* @etiquetas humo */.",
    misplaced: () => "Estas etiquetas no son de ninguna prueba: escríbelas justo antes de una función «Probar…»."
});

/**
 * Avisos sobre las pruebas de un archivo. Ninguno impide ejecutarlo, y sólo se
 * dan en un programa sin errores.
 */
export class TestDiagnosticsService {

    /** @param {{ ok: boolean, ast: any, semanticModel: any, sourceCode: string, sourcePath: string|null, linked: any }} snapshot */
    diagnose(snapshot) {
        // Un documento sin guardar todavía no tiene nombre.
        if (snapshot?.ok !== true || snapshot.semanticModel == null || snapshot.sourcePath == null) {
            return NO_DIAGNOSTICS;
        }

        const program = readTestProgram(snapshot);

        return Object.freeze(isTestFile(snapshot.sourcePath)
            ? diagnoseTestFile(program, snapshot)
            : diagnoseOtherFile(program, snapshot));
    }
}

function diagnoseTestFile({ tests, cases, tagProblems }, { ast, linked, semanticModel }) {
    // Una función auxiliar puede hacer la comprobación, y estar en otro archivo.
    const functions = ((linked?.ast ?? ast).statements ?? []).filter(isFunction);
    const checking = findCheckingFunctions(functions, semanticModel);
    const declared = new Set(functions.map(node => node.identifier.name));
    const byName = new Map(tests.map(test => [test.name, test]));

    return [
        ...(tests.length > 0 ? [] : [notice(TestDiagnosticCode.EMPTY_FILE, "information", FIRST_LINE,
            "Este archivo no tiene pruebas. Cada una es una función cuyo nombre empieza con «Probar», como «ProbarOrdenar».")]),
        ...tests
            .filter(test => !checking.has(test.name))
            .map(test => notice(TestDiagnosticCode.WITHOUT_ASSERTIONS, "warning", test.nameLocation,
                `«${test.name}» no comprueba ningún resultado: sólo fallará si se produce un error. Usa una función como «${T.ASSERT_EQUAL}».`)),
        ...tests
            .filter(({ casesFunction }) => casesFunction != null && !declared.has(casesFunction))
            .map(({ name, casesFunction, nameLocation }) => notice(TestDiagnosticCode.WITHOUT_CASES, "warning", nameLocation,
                `«${name}» tiene parámetros, y falta la función «${casesFunction}» que retorna sus casos.`)),
        ...cases.flatMap(({ name, parameters, nameLocation }) => {
            const test = testFunctionOf(name);
            const message = !byName.has(test) ? `Ninguna prueba usa estos casos: falta la función «${test}».`
                : byName.get(test).casesFunction == null ? `«${test}» no tiene parámetros para recibir estos casos.`
                    : parameters.length > 0 ? `«${name}» no puede tener parámetros: se llama sola, antes de la prueba.`
                        : null;

            return message == null ? [] : [notice(TestDiagnosticCode.UNUSED_CASES, "warning", nameLocation, message)];
        }),
        // Al escribir una prueba después de otra es fácil conservar la sangría.
        ...findNestedFunctions(ast)
            .filter(({ node: { identifier: { name } } }) => isTestFunction(name) || isCasesFunction(name))
            .map(({ node: { identifier }, owner }) => notice(TestDiagnosticCode.NESTED, "warning", identifier.location,
                `«${identifier.name}» no se ejecutará, porque está dentro de «${owner}». Quítale la sangría.`)),
        ...tagProblems.map(({ kind, text, location }) =>
            notice(TestDiagnosticCode.TAGS, "warning", location, TAG_MESSAGES[kind](text)))
    ];
}

/**
 * Pruebas escritas en un archivo que no se ejecutará como tal. Un archivo que
 * sólo declara funciones auxiliares no se avisa: lo incluyen los de pruebas.
 */
function diagnoseOtherFile({ tests }, { ast, semanticModel, sourcePath }) {
    const uses = node => findIdentifiers(node).find(identifier => isCheck(semanticModel.getSymbol(identifier)));
    const located = (ast.statements ?? []).flatMap(node => {
        const isTest = isFunction(node) && isTestFunction(node.identifier.name);
        const isProgram = !isFunction(node) || node.identifier.name === ENTRY_FUNCTION_NAME;
        const use = isTest || isProgram ? uses(node) : null;

        return use == null ? [] : [{ isTest, location: isTest ? node.identifier.location : use.location }];
    });
    const first = located.find(({ isTest }) => isTest) ?? located[0];

    if (first == null) {
        return NO_DIAGNOSTICS;
    }

    const fileName = sourcePath.split(/[\\/]/u).at(-1).replace(/\.clrs$/u, "");

    return [notice(TestDiagnosticCode.OUTSIDE_FILE, "information", first.location,
        `${tests.length > 0 ? "Esta función no se ejecutará como una prueba" : "Las pruebas van en su propio archivo"}: ` +
        `su nombre debe terminar en «${TEST_FILE_SUFFIX}», como «${fileName}${TEST_FILE_SUFFIX}».`)];
}

/** Los nombres de las funciones que comprueban algo, por sí mismas o a través de otras. */
function findCheckingFunctions(functions, semanticModel) {
    const callers = new Map();
    const checking = new Set();
    const pending = [];
    const add = name => {
        if (!checking.has(name)) {
            checking.add(name);
            pending.push(name);
        }
    };

    for (const node of functions) {
        const { name } = node.identifier;

        for (const identifier of findIdentifiers(node.body)) {
            const symbol = semanticModel.getSymbol(identifier);

            if (isCheck(symbol)) {
                add(name);
            } else if (symbol != null && symbol.library == null) {
                callers.set(symbol.name, [...callers.get(symbol.name) ?? [], name]);
            }
        }
    }
    while (pending.length > 0) {
        callers.get(pending.pop())?.forEach(add);
    }

    return checking;
}

function isCheck(symbol) {
    return symbol?.library === LibraryModule.TESTING && symbol.declarations.length === 0 && CHECKS.has(symbol.name);
}

function isFunction(node) {
    return node.type === NodeTypes.FUNCTION_DECLARATION;
}

/** Las funciones escritas dentro de otra, con el nombre de la que las contiene. */
function findNestedFunctions(ast) {
    const found = [];
    const visit = (value, owner) => {
        if (Array.isArray(value)) {
            value.forEach(item => visit(item, owner));
        } else if (value != null && typeof value === "object") {
            const isDeclaration = isFunction(value);

            if (isDeclaration && owner != null) { found.push({ node: value, owner }); }
            for (const [key, child] of Object.entries(value)) {
                if (key !== "location") { visit(child, isDeclaration ? value.identifier.name : owner); }
            }
        }
    };

    visit(ast.statements, null);

    return found;
}

function findIdentifiers(root) {
    const found = [];
    const visit = value => {
        if (Array.isArray(value)) {
            value.forEach(visit);
        } else if (value != null && typeof value === "object") {
            if (value.type === NodeTypes.IDENTIFIER) { found.push(value); }
            for (const [key, child] of Object.entries(value)) {
                if (key !== "location") { visit(child); }
            }
        }
    };

    visit(root);

    return found;
}

function notice(code, severity, location, message) {
    return Object.freeze({ code, severity, phase: "testing", message, location });
}
