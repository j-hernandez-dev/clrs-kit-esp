import test from "node:test";
import assert from "node:assert/strict";

import {
    parseSource
} from "../src/language/LanguageFrontend.js";
import {
    RuntimeStateInstrumentation
} from "../src/compiler/runtime/RuntimeStateInstrumentation.js";
import { JavaScriptIdentifierResolver } from "../src/compiler/JavaScriptIdentifierResolver.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import {
    CLRSDebugStateStore
} from "../extension/debug/CLRSDebugStateStore.js";

test("la instrumentación separa globales, parámetros y variables de cada bloque", () => {
    const { ast } = parseSource([
        "base = 10",
        "A = [5]",
        "si VERDAD",
        "    interna = 1",
        "Calcula(x)",
        "    local = x + base",
        "    si x > 0",
        "        local = local + 1",
        "        extra = 2",
        "    retornar local",
        "Principal()",
        "    resultado = Calcula(A[0])"
    ].join("\n"));
    const instrumentation =
        new RuntimeStateInstrumentation({
            registerGlobalsName:
                "registerGlobals",
            enterFrameName: "enterFrame",
            leaveFrameName: "leaveFrame",
            enterBlockName: "enterBlock",
            leaveBlockName: "leaveBlock",
            observedName: "observed",
            identifierResolver: new JavaScriptIdentifierResolver(
                new SemanticAnalyzer().analyze(ast)
            )
        });
    const calcula = ast.statements[3];
    const [, conditional] = calcula.body.statements;

    assert.match(
        instrumentation.registerGlobals(ast.statements),
        /^registerGlobals\(\(\) => \(\{"base": .*"A": .*\}\)\);\n$/u
    );
    assert.doesNotMatch(
        instrumentation.registerGlobals(ast.statements),
        /interna/u
    );
    assert.match(
        instrumentation.enterFrame(calcula),
        /^observed && enterFrame\("Calcula", .*, \["x"\], \(\) => \(\{"x": /u
    );
    assert.match(
        instrumentation.enterBlock(calcula.body.statements),
        /^observed && enterBlock\(\["local"\], /u
    );
    // «local» se reasigna en el si; el bloque sólo declara «extra».
    assert.match(
        instrumentation.enterBlock(conditional.thenBlock.statements),
        /^observed && enterBlock\(\["extra"\], /u
    );
    assert.equal(instrumentation.enterBlock([]), "");
    assert.equal(instrumentation.leaveBlock(), "observed && leaveBlock();\n");
    assert.equal(
        instrumentation.leaveFrame(),
        "observed && leaveFrame();\n"
    );
});

test("el store DAP publica pila, ámbitos y valores expandibles", () => {
    const store = new CLRSDebugStateStore();
    const line = value => ({
        startLine: value,
        startColumn: 1,
        endLine: value,
        endColumn: 10
    });

    store.update(
        {
            globalLocation: line(7),
            globals: [{
                name: "A",
                type: "arreglo",
                value: "Arreglo(1)",
                indexed: true,
                children: [{
                    name: "0",
                    type: "número",
                    value: "5",
                    children: []
                }]
            }],
            frames: [{
                id: 1,
                name: "Principal",
                location: line(7),
                parameters: [],
                locals: [{
                    name: "resultado",
                    type: "nulo",
                    value: "NULO",
                    children: []
                }]
            }, {
                id: 2,
                name: "CALCULA",
                location: line(5),
                parameters: [{
                    name: "x",
                    type: "número",
                    value: "5",
                    children: []
                }],
                locals: [{
                    name: "local",
                    type: "número",
                    value: "15",
                    children: []
                }]
            }]
        },
        "/workspace/programa.clrs",
        line(5)
    );

    const frames = store.getStackFrames();

    assert.deepEqual(
        frames.map(frame => frame.name),
        [
            "CALCULA",
            "Principal",
            "Programa CLRS"
        ]
    );
    assert.deepEqual(
        frames.map(frame => frame.line),
        [5, 7, 7]
    );
    // Con su final, VS Code dejaría la instrucción seleccionada, y el diagrama sólo dibujaría eso.
    assert.deepEqual(frames.filter(frame => "endLine" in frame || "endColumn" in frame), []);

    const scopes =
        store.getScopes(frames[0].id);
    const parameters =
        store.getVariables(
            scopes[0].variablesReference
        );
    const locals =
        store.getVariables(
            scopes[1].variablesReference
        );
    const globals =
        store.getVariables(
            scopes[2].variablesReference
        );
    const arrayItems =
        store.getVariables(
            globals[0].variablesReference
        );

    assert.deepEqual(
        scopes.map(scope => scope.name),
        [
            "Parámetros",
            "Variables locales",
            "Variables globales"
        ]
    );
    assert.deepEqual(
        parameters.map(item =>
            [item.name, item.value]
        ),
        [["x", "5"]]
    );
    assert.deepEqual(
        locals.map(item =>
            [item.name, item.value]
        ),
        [["local", "15"]]
    );
    assert.equal(globals[0].name, "A");
    assert.equal(globals[0].indexedVariables, 1);
    assert.deepEqual(
        arrayItems.map(item =>
            [item.name, item.value]
        ),
        [["0", "5"]]
    );
});

test("el store DAP permite expandir arreglos literales anidados", () => {
    const store = new CLRSDebugStateStore();
    const location = {
        startLine: 3,
        startColumn: 5,
        endLine: 3,
        endColumn: 35
    };
    const nestedArray = {
        name: "matriz",
        type: "arreglo",
        value: "Arreglo(1)",
        indexed: true,
        children: [{
            name: "0",
            type: "arreglo",
            value: "Arreglo(2)",
            indexed: true,
            children: [{
                name: "0",
                type: "número",
                value: "1",
                children: []
            }, {
                name: "1",
                type: "número",
                value: "2",
                children: []
            }]
        }]
    };

    store.update(
        {
            globalLocation: location,
            globals: [nestedArray],
            frames: [{
                id: 1,
                name: "Principal",
                location,
                parameters: [],
                locals: [{
                    ...nestedArray,
                    name: "local"
                }]
            }]
        },
        "/workspace/literales.clrs",
        location
    );

    const frame =
        store.getStackFrames()[0];
    const scopes =
        store.getScopes(frame.id);
    const local = store.getVariables(
        scopes[0].variablesReference
    )[0];
    const firstDimension =
        store.getVariables(
            local.variablesReference
        )[0];
    const values = store.getVariables(
        firstDimension.variablesReference
    );

    assert.equal(local.indexedVariables, 1);
    assert.equal(
        firstDimension.indexedVariables,
        2
    );
    assert.deepEqual(
        values.map(value => [
            value.name,
            value.value
        ]),
        [
            ["0", "1"],
            ["1", "2"]
        ]
    );
});
