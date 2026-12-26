import test from "node:test";
import assert from "node:assert/strict";

import {
    CLRSCostDecorator
} from "../extension/providers/DecoratorProvider.js";
import {
    CLRSCodeLensProvider
} from "../extension/providers/CodeLensProvider.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";

test("el decorador dibuja una vez cada línea del programa, también fuera de las funciones", () => {
    const fake = createFakeVSCode();
    const source = [
        "n = 0",
        "leer n",
        "si n > 2",
        "    escribir n",
        "sino si n > 1",
        "    escribir 1",
        "sino",
        "    escribir 0",
        "para i = 1 hasta n",
        "    para j = n bajahasta 1",
        "        escribir j",
        "",
        "Mitades(k)",
        "    mientras k > 1",
        "        k = k / 2"
    ];
    const decorator = new CLRSCostDecorator({
        analyzeCostUseCase: {
            execute: ({ sourceCode }) => ({ ok: true, value: new CompilationService().analyzeSource(sourceCode) })
        },
        vscodeApi: fake.api, viewState: { showCost: true }, languageId: "clrs-es"
    });
    const editor = createEditor(source);

    decorator.update(editor);
    assert.deepEqual(editor.decorations.map(({ range, renderOptions }) => [
        range.start.line, renderOptions.after.contentText
    ]), [
        [0, " ⟶ c"], [1, " ⟶ c"],
        [2, " ⟶ Θ(1)"], [3, " ⟶ c"], [4, " ⟶ Θ(1)"], [5, " ⟶ c"], [6, " ⟶ Θ(1)"], [7, " ⟶ c"],
        [8, " ⟶ Θ(n^2)"], [9, " ⟶ Θ(n)"], [10, " ⟶ c"],
        [12, " ⟶ Θ(log k)"], [13, " ⟶ Θ(log k)"], [14, " ⟶ c"]
    ]);
    // Todas empiezan en la misma columna: la de la línea más larga.
    const column = Math.max(...source.map(line => line.length));
    assert.ok(editor.decorations.every(({ range }) => range.start.character === column));
    // El costo de un ciclo cuenta lo que hay dentro.
    assert.match(editor.decorations[8].hoverMessage.value, /: `c \+ .*max\(0, n\)\(2c \+ .*max\(0, n\)/u);

    decorator.dispose();
    assert.equal(fake.decoration.disposed, true);
});

test("el decorador limpia los resultados cuando el análisis está oculto", () => {
    const fake = createFakeVSCode();
    const viewState = {
        showCost: false
    };
    let executions = 0;
    const decorator =
        new CLRSCostDecorator({
            analyzeCostUseCase: {
                execute() {
                    executions += 1;
                    return {
                        ok: true,
                        value: {
                            statementsCost: []
                        }
                    };
                }
            },
            vscodeApi: fake.api,
            viewState,
            languageId: "clrs-es"
        });
    const editor =
        createEditor([
            "Principal()"
        ]);

    decorator.update(editor);

    assert.deepEqual(
        editor.decorations,
        []
    );
    assert.equal(executions, 0);
});

test("el costo de los editores visibles sigue a sus cambios, a los archivos incluidos y al comando", async () => {
    const fake = createFakeVSCode();
    const listeners = {};
    const listen = name => listener => {
        listeners[name] = listener;

        return { dispose() { delete listeners[name]; } };
    };
    const viewState = { showCost: true };
    const cost = new CompilationService().analyzeSource("x = 1");
    const analyzed = [];
    const editorOf = uri => {
        const editor = createEditor(["F()"]);

        editor.document.uri = { toString: () => uri };

        return editor;
    };
    const [main, same, library] = ["file:///main.clrs", "file:///main.clrs", "file:///lib.clrs"].map(editorOf);
    const text = { ...editorOf("file:///notas.txt"), decorations: "intactas" };
    const type = editor => listeners.change({ document: editor.document });
    const rest = () => new Promise(resolve => { setTimeout(resolve, 30); });

    text.document.languageId = "plaintext";
    Object.assign(fake.api.window, {
        visibleTextEditors: [main, same, library, text],
        onDidChangeVisibleTextEditors: listen("visible")
    });
    fake.api.workspace = { onDidChangeTextDocument: listen("change") };

    const decorator = new CLRSCostDecorator({
        analyzeCostUseCase: { execute() {} },
        documentAnalysisService: {
            analyzeDocument(document) {
                analyzed.push(document);

                return { getCostAnalysisResult: () => ({ ok: true, value: cost }) };
            },
            onDidInvalidate: listen("invalidate")
        },
        vscodeApi: fake.api, viewState, languageId: "clrs-es", updateDelay: 5
    });

    decorator.start();
    assert.deepEqual([main, same, library].map(editor => editor.decorations.length), [1, 1, 1]);
    assert.equal(text.decorations, "intactas");

    // Al escribir se analiza una sola vez, cuando se deja de hacerlo, y se dibuja en las dos vistas del archivo.
    analyzed.length = 0;
    [main, same, library].forEach(editor => { editor.decorations = null; });
    for (let index = 0; index < 10; index += 1) { type(main); }
    assert.equal(analyzed.length, 0);
    await rest();
    assert.deepEqual([main, same, library].map(editor => editor.decorations?.length), [1, 1, undefined]);
    assert.equal(analyzed.length, 2);

    // Cambió un archivo que incluye el programa.
    listeners.invalidate(["file:///lib.clrs", "file:///otro.clrs"]);
    await rest();
    assert.equal(library.decorations.length, 1);

    // El comando oculta el costo en todos, no sólo en el activo, y oculto no se analiza nada.
    viewState.showCost = false;
    decorator.refresh();
    assert.deepEqual([main, same, library].map(editor => editor.decorations.length), [0, 0, 0]);
    analyzed.length = 0;
    type(main);
    await rest();
    assert.equal(analyzed.length, 0);

    decorator.dispose();
    assert.deepEqual(listeners, {});
});

test("el CodeLens comparte la visibilidad del costo algorítmico", () => {
    const fake = createFakeVSCode();
    const viewState = {
        showCost: false
    };
    let executions = 0;
    const provider =
        new CLRSCodeLensProvider({
            analyzeCostUseCase: {
                execute() {
                    executions += 1;
                    return {
                        ok: true,
                        value: {
                            statementsCost: [{
                                type:
                                    "FunctionDeclaration",
                                location: {
                                    startLine: 1,
                                    endLine: 1
                                },
                                functionCostSummary: {
                                    name: "TPrincipal"
                                },
                                instructions: []
                            }]
                        }
                    };
                }
            },
            vscodeApi: fake.api,
            viewState,
            languageId: "clrs-es"
        });
    const document =
        createEditor([
            "Principal()"
        ]).document;

    assert.deepEqual(
        provider.provideCodeLenses(
            document
        ),
        []
    );
    assert.equal(executions, 0);

    viewState.showCost = true;

    const lenses =
        provider.provideCodeLenses(
            document
        );

    assert.equal(executions, 1);
    assert.equal(lenses.length, 1);
    assert.equal(
        lenses[0].command.title,
        "Ver análisis de complejidad"
    );

    provider.dispose();
});

function createEditor(lines) {
    return {
        document: {
            languageId: "clrs-es",
            lineCount: lines.length,
            getText() {
                return lines.join("\n");
            },
            lineAt(line) {
                return {
                    text: lines[line]
                };
            }
        },
        decorations: null,
        setDecorations(
            _decoration,
            decorations
        ) {
            this.decorations =
                decorations;
        }
    };
}

function createFakeVSCode() {
    const decoration = {
        disposed: false,
        dispose() {
            this.disposed = true;
        }
    };

    class Range {
        constructor(
            startLine,
            startCharacter,
            endLine,
            endCharacter
        ) {
            this.start = {
                line: startLine,
                character:
                    startCharacter
            };
            this.end = {
                line: endLine,
                character:
                    endCharacter
            };
        }
    }

    class ThemeColor {
        constructor(id) {
            this.id = id;
        }
    }

    class MarkdownString {
        constructor(value) {
            this.value = value;
        }
    }

    class EventEmitter {
        constructor() {
            this.event = () => {};
        }

        fire() {}

        dispose() {}
    }

    class CodeLens {
        constructor(range, command) {
            this.range = range;
            this.command = command;
        }
    }

    return {
        decoration,
        api: {
            Range,
            ThemeColor,
            MarkdownString,
            EventEmitter,
            CodeLens,
            DecorationRangeBehavior: {
                OpenClosed:
                    "OpenClosed"
            },
            window: {
                createTextEditorDecorationType() {
                    return decoration;
                }
            }
        }
    };
}
