import {
    getSemanticNavigationIndex
} from "../../semantic/SemanticNavigationIndex.js";
import {
    SemanticSymbolKind
} from "../../semantic/SemanticSymbol.js";
import {
    StandardLibraryCost,
    StandardLibraryReturnType
} from "../../standard-library/StandardLibraryCatalog.js";
import {
    CLRS_STANDARD_LIBRARY_HELP,
    getStandardLibraryHelp,
    LIBRARY_MODULE_HELP
} from "../../standard-library/StandardLibraryHelpCatalog.js";
import {
    analyzeTolerantSource,
    findCallContext,
    findFunctionCalls,
    findWordAtPosition,
    offsetAt
} from "./TolerantSourceAnalyzer.js";
import { scanIncludeHeader, scanVisibleLibraries, scanVisibleSources } from "../linking/IncludeHeader.js";
import { includeAdditionEdit } from "../linking/IncludeHeaderEdits.js";
import {
    GuiFunctionName as G,
    LIBRARY_MODULE_NAMES,
    TestingFunctionName as T,
    isLibraryModule,
    libraryModuleOf
} from "../../standard-library/LibraryNames.js";
import { findCommentRanges } from "../SourceComments.js";
import { collectVisibleSymbols } from "./VisibleSymbols.js";

export const LanguageCompletionKind =
    Object.freeze({
        FUNCTION: "function",
        VARIABLE: "variable",
        PARAMETER: "parameter",
        KEYWORD: "keyword"
    });

/** Qué argumento de una función de biblioteca es otra función, que se nombra sin paréntesis. */
const FUNCTION_PARAMETERS = new Map([
    [G.CONNECT, 2],
    [T.ASSERT_ERROR, 0]
]);

const LANGUAGE_WORDS = Object.freeze([
    keyword("si", "Inicia una estructura condicional."),
    keyword("sino", "Inicia una rama alternativa."),
    keyword("mientras", "Inicia un ciclo condicional."),
    keyword("para", "Inicia un ciclo controlado por una variable."),
    keyword("hasta", "Indica el límite ascendente de un ciclo para; avanza de 1 en 1 salvo que se indique un paso."),
    keyword("bajahasta", "Indica el límite descendente de un ciclo para; retrocede de 1 en 1 salvo que se indique un paso."),
    keyword("paso", "Indica de cuánto en cuánto avanza un ciclo para: un número mayor que cero. La dirección la dan hasta o bajahasta."),
    keyword("incluir", "Incluye en la cabecera otro archivo .clrs o una biblioteca, como «clrs.lib.std»: sus nombres quedan disponibles en este archivo."),
    keyword("retornar", "Devuelve un valor desde una función."),
    keyword("leer", "Lee un valor desde la entrada estándar."),
    keyword("escribir", "Escribe valores en la salida estándar."),
    keyword("y", "Operador lógico de conjunción."),
    keyword("o", "Operador lógico de disyunción."),
    keyword("no", "Operador lógico de negación."),
    keyword("VERDAD", "Valor lógico verdadero."),
    keyword("FALSO", "Valor lógico falso."),
    keyword("NULO", "Representa la ausencia de un valor.")
]);

const EMPTY_COMPLETIONS = Object.freeze([]);

/**
 * Fachada neutral para características de asistencia del editor.
 *
 * Con `sourceResolver` reconoce también los nombres y las bibliotecas que un
 * documento ve a través de sus archivos incluidos mientras tiene errores.
 */
export class LanguageIntelligenceService {

    constructor({ sourceResolver = null } = {}) {
        this.sourceResolver = sourceResolver;
    }

    getCompletions(request = {}) {
        const sourceCode =
            String(
                request.sourceCode ??
                ""
            );
        const position =
            normalizePosition(
                request.position
            );

        if (
            isInsideIncludePath(
                sourceCode,
                position
            ) ||
            isInsideComment(
                sourceCode,
                offsetAt(sourceCode, position)
            )
        ) {
            return EMPTY_COMPLETIONS;
        }

        const snapshot =
            request.snapshot ?? null;
        const tolerant =
            analyzeTolerantSource(
                sourceCode
            );
        const completions = new Map();

        if (
            snapshot?.ok &&
            snapshot.semanticModel != null
        ) {
            addSemanticCompletions(
                completions,
                getSemanticNavigationIndex(
                    snapshot
                ),
                position,
                snapshot.semanticModel,
                sourceCode
            );
        } else {
            addTolerantCompletions(
                completions,
                tolerant,
                position,
                this.includedNames(
                    sourceCode,
                    snapshot
                )
            );
        }

        const libraries =
            this.visibleLibraries(
                sourceCode,
                snapshot
            );
        const includeEdits =
            planLibraryIncludes(
                sourceCode,
                position,
                libraries
            );

        for (
            const help
            of Object.values(
                CLRS_STANDARD_LIBRARY_HELP
            )
        ) {
            addCompletion(
                completions,
                createStandardCompletion(
                    help,
                    includeEdits
                )
            );
        }

        for (const item of LANGUAGE_WORDS) {
            addCompletion(
                completions,
                item
            );
        }

        const call = findCallContext(sourceCode, position);
        const callbackPosition = call != null &&
            FUNCTION_PARAMETERS.get(call.name) === call.activeParameter &&
            !tolerant.functions.some(fn => fn.name === call.name);
        return Object.freeze(
            [...completions.values()].filter(item => !callbackPosition ||
                (item.kind === LanguageCompletionKind.FUNCTION && item.priority < 2)).map(item => callbackPosition
                ? Object.freeze({ ...item, insertAsReference: true }) : item)
                .sort(compareCompletions)
        );
    }

    getHover(request = {}) {
        const sourceCode =
            String(
                request.sourceCode ??
                ""
            );
        const position =
            normalizePosition(
                request.position
            );
        const includeHover =
            createIncludeHover(
                sourceCode,
                position
            );

        if (includeHover != null) {
            return includeHover;
        }

        const word =
            findWordAtPosition(
                sourceCode,
                position
            );

        if (word == null) {
            return null;
        }

        const snapshot =
            request.snapshot ?? null;

        if (
            snapshot?.ok &&
            snapshot.semanticModel != null
        ) {
            const semanticHover =
                createSemanticHover(
                    getSemanticNavigationIndex(
                        snapshot
                    ),
                    word
                );

            if (semanticHover != null) {
                return semanticHover;
            }
        }

        const tolerantHover =
            createTolerantHover(
                analyzeTolerantSource(
                    sourceCode
                ),
                position,
                word
            );

        if (tolerantHover != null) {
            return tolerantHover;
        }

        const includedHover =
            createIncludedHover(
                this.includedNames(
                    sourceCode,
                    snapshot
                ),
                word
            );

        if (includedHover != null) {
            return includedHover;
        }

        const standardHelp =
            getStandardLibraryHelp(
                word.value
            );

        if (standardHelp != null) {
            return createHover(
                standardHelp.signature,
                formatStandardDocumentation(
                    standardHelp,
                    this.visibleLibraries(
                        sourceCode,
                        snapshot
                    ).has(
                        libraryModuleOf(
                            standardHelp.name
                        )
                    )
                ),
                word.location
            );
        }

        const languageWord =
            LANGUAGE_WORDS.find(
                item =>
                    item.label ===
                    word.value
            );

        return languageWord == null
            ? null
            : createHover(
                languageWord.label,
                languageWord.documentation,
                word.location
            );
    }

    getSignatureHelp(request = {}) {
        const sourceCode =
            String(
                request.sourceCode ??
                ""
            );
        const position =
            normalizePosition(
                request.position
            );
        const call =
            findCallContext(
                sourceCode,
                position
            );

        if (call == null) {
            return null;
        }

        const tolerant =
            analyzeTolerantSource(
                sourceCode
            );
        const snapshot =
            request.snapshot ?? null;
        let signature = null;

        if (
            snapshot?.ok &&
            snapshot.semanticModel != null
        ) {
            signature =
                findSemanticSignature(
                    getSemanticNavigationIndex(
                        snapshot
                    ),
                    call.name
                );
        }

        signature ??=
            tolerant.functions.find(
                item =>
                    item.name === call.name
            ) ??
            this.includedNames(
                sourceCode,
                snapshot
            ).functions.find(
                item =>
                    item.name === call.name
            ) ??
            getStandardLibraryHelp(
                call.name
            );

        if (signature == null) {
            return null;
        }

        const documentation =
            signature.returnType == null
                ? signature.documentation
                : formatStandardDocumentation(
                    signature
                );

        return Object.freeze({
            name: call.name,
            label:
                signature.signature,
            documentation,
            parameters:
                Object.freeze(
                    signature.parameters.map(
                        (label, index) =>
                            Object.freeze({
                                label,
                                documentation:
                                    signature.parameterDocumentation?.[index] ?? ("Parámetro «" +
                                    label +
                                    "».")
                            })
                    )
                ),
            activeParameter:
                call.activeParameter
        });
    }

    getInlayHints(request = {}) {
        const sourceCode =
            String(
                request.sourceCode ??
                ""
            );
        const tolerant =
            analyzeTolerantSource(
                sourceCode
            );
        const declarations = new Set(
            tolerant.functions.map(
                item =>
                    positionKey({
                        line:
                            item.selectionLocation
                                .startLine,
                        column:
                            item.selectionLocation
                                .startColumn
                    })
            )
        );
        const localFunctions = new Map(
            tolerant.functions.map(
                item => [item.name, item]
            )
        );
        const range = normalizeRange(
            request.range
        );
        const hints = [];

        for (
            const call
            of findFunctionCalls(sourceCode)
        ) {
            if (
                declarations.has(
                    positionKey(
                        call.nameLocation
                    )
                )
            ) {
                continue;
            }

            const signature =
                localFunctions.get(
                    call.name
                ) ??
                getStandardLibraryHelp(
                    call.name
                );

            if (signature == null) {
                continue;
            }

            for (
                let index = 0;
                index <
                    call.argumentLocations
                        .length;
                index += 1
            ) {
                const parameter =
                    signature.parameters[index];
                const position =
                    call.argumentLocations[index];

                if (
                    parameter == null ||
                    !containsRangePosition(
                        range,
                        position
                    )
                ) {
                    continue;
                }

                const name =
                    normalizeParameterName(
                        parameter
                    );

                if (name.length === 0) {
                    continue;
                }

                hints.push(
                    Object.freeze({
                        position,
                        label: name + ":",
                        parameterName: name,
                        functionName:
                            call.name
                    })
                );
            }
        }

        return Object.freeze(hints);
    }

    /**
     * Las funciones y las variables globales de los archivos incluidos, leídas
     * de su texto: con errores en el documento no hay un modelo que las tenga.
     */
    includedNames(sourceCode, snapshot) {
        const files = scanVisibleSources(sourceCode, {
            sourcePath: snapshot?.sourcePath ?? null,
            resolver: this.sourceResolver
        })
            .slice(1)
            .map(({ name, sourceCode: text }) => ({ name, tolerant: analyzeTolerantSource(text) }));

        return {
            functions: files.flatMap(({ name, tolerant }) =>
                tolerant.functions.map(item => ({
                    ...item,
                    file: name,
                    documentation: `Función declarada en ${name}.`
                }))),
            // Las que no empiezan su línea pertenecen a un bloque o a un ciclo.
            variables: files.flatMap(({ name, tolerant }) =>
                tolerant.globalVariables
                    .filter(item => item.location.startColumn === 1)
                    .map(item => ({ ...item, file: name })))
        };
    }

    visibleLibraries(sourceCode, snapshot) {
        const linked = snapshot?.linked ?? null;

        return linked != null
            ? linked.librariesFrom(linked.rootId)
            : scanVisibleLibraries(sourceCode, {
                sourcePath: snapshot?.sourcePath ?? null,
                resolver: this.sourceResolver
            });
    }
}

/** En la ruta de `incluir` solo caben archivos y bibliotecas. */
function isInsideIncludePath(sourceCode, position) {
    const line = sourceCode.split("\n")[position.line - 1] ?? "";

    return /^\s*incluir\s*"[^"]*$/u.test(line.slice(0, position.column - 1));
}

/** El texto de un comentario no es código, tampoco al pedir sugerencias. */
function isInsideComment(sourceCode, offset) {
    return findCommentRanges(sourceCode).some(({ kind, startOffset, endOffset, terminated }) =>
        offset >= startOffset + 2 &&
        offset <= (kind === "block" && terminated ? endOffset - 2 : endOffset));
}

/**
 * Las ediciones que incluyen cada biblioteca que el documento no ve. La
 * cabecera va antes de lo que se está escribiendo, aunque todavía no haya
 * nada escrito en esa posición.
 */
function planLibraryIncludes(sourceCode, position, libraries) {
    const offset = offsetAt(sourceCode, position);
    const written = sourceCode.slice(0, offset) + "x" + sourceCode.slice(offset);

    return new Map(
        LIBRARY_MODULE_NAMES
            .filter(library => !libraries.has(library))
            .map(library => [
                library,
                Object.freeze(includeAdditionEdit(written, library))
            ])
    );
}

/** Ayuda de la biblioteca que nombra una línea `incluir` de la cabecera. */
function createIncludeHover(sourceCode, position) {
    const offset = offsetAt(sourceCode, position);
    const include = scanIncludeHeader(sourceCode).find(item =>
        isLibraryModule(item.path) &&
        offset >= item.startOffset &&
        offset < item.endOffset
    );

    if (include == null) {
        return null;
    }

    // La ayuda es de la biblioteca, no de la palabra `incluir`.
    const word = findWordAtPosition(sourceCode, position);

    if (word?.value === "incluir") {
        return null;
    }

    return createHover(
        `incluir "${include.path}"`,
        LIBRARY_MODULE_HELP[include.path],
        locationBetween(sourceCode, include.startOffset, include.endOffset)
    );
}

/** Ubicación 1-based de un rango del texto con final exclusivo. */
function locationBetween(sourceCode, startOffset, endOffset) {
    const before = sourceCode.slice(0, startOffset).split("\n");
    const through = sourceCode.slice(0, endOffset).split("\n");

    return Object.freeze({
        startLine: before.length,
        startColumn: before.at(-1).length + 1,
        endLine: through.length,
        endColumn: through.at(-1).length
    });
}

function normalizeParameterName(parameter) {
    return String(parameter)
        .replace(/\[\]/g, "")
        .replace(/^\.\.\./, "")
        .trim();
}

function positionKey(position) {
    return (
        position.line +
        ":" +
        position.column
    );
}

function normalizeRange(range) {
    if (
        range?.start == null ||
        range?.end == null
    ) {
        return null;
    }

    return {
        start: normalizePosition(
            range.start
        ),
        end: normalizePosition(
            range.end
        )
    };
}

function containsRangePosition(
    range,
    position
) {
    return (
        range == null ||
        (
            compareLanguagePositions(
                position,
                range.start
            ) >= 0 &&
            compareLanguagePositions(
                position,
                range.end
            ) <= 0
        )
    );
}

function compareLanguagePositions(
    left,
    right
) {
    return (
        left.line - right.line ||
        left.column - right.column
    );
}

/**
 * Con ámbito de bloque sólo se ofrecen los símbolos visibles en la posición:
 * los de la función actual con prioridad 0 y los exteriores con prioridad 1.
 */
function addSemanticCompletions(
    completions,
    index,
    position,
    semanticModel,
    sourceCode
) {
    const outline = new Map();
    const pending = [...index.documentSymbols];

    while (pending.length > 0) {
        const entry = pending.shift();

        outline.set(entry.symbol, entry);
        pending.push(...(entry.children ?? []));
    }

    for (
        const { symbol, local }
        of collectVisibleSymbols(
            semanticModel,
            position,
            sourceCode
        )
    ) {
        const entry = outline.get(symbol);

        if (entry != null) {
            addCompletion(
                completions,
                createSymbolCompletion(
                    entry,
                    local ? 0 : 1,
                    index
                )
            );
        }
    }
}

function addTolerantCompletions(
    completions,
    tolerant,
    position,
    included
) {
    const enclosingFunction =
        tolerant.findFunction(
            position.line
        );

    for (
        const parameter
        of enclosingFunction
            ?.parameters ?? []
    ) {
        addCompletion(
            completions,
            Object.freeze({
                label:
                    parameter.replace(
                        /\[\]/g,
                        ""
                    ),
                kind:
                    LanguageCompletionKind
                        .PARAMETER,
                detail: "parámetro",
                documentation:
                    "Parámetro de " +
                    enclosingFunction.name +
                    ".",
                parameters:
                    Object.freeze([]),
                priority: 0
            })
        );
    }

    for (
        const variable
        of enclosingFunction
            ?.variables ?? []
    ) {
        addCompletion(
            completions,
            createTolerantVariableCompletion(
                variable,
                0
            )
        );
    }

    for (
        const variable
        of [
            ...tolerant.globalVariables,
            ...included.variables
        ]
    ) {
        addCompletion(
            completions,
            createTolerantVariableCompletion(
                variable,
                1
            )
        );
    }

    for (
        const item
        of [
            ...tolerant.functions,
            ...included.functions
        ]
    ) {
        addCompletion(
            completions,
            Object.freeze({
                label: item.name,
                kind:
                    LanguageCompletionKind
                        .FUNCTION,
                detail: item.signature,
                documentation:
                    item.documentation,
                parameters:
                    item.parameters,
                priority: 1
            })
        );
    }
}

function createSymbolCompletion(
    symbol,
    priority,
    index = null
) {
    const kind =
        completionKindForSymbol(
            symbol.kind
        );
    const isFunction =
        kind ===
        LanguageCompletionKind.FUNCTION;
    const parameters =
        isFunction
            ? parametersFromDetail(
                symbol.detail
            )
            : [];

    return Object.freeze({
        label: symbol.name,
        kind,
        detail: isFunction
            ? symbol.name + symbol.detail
            : symbol.detail,
        documentation: isFunction
            ? describeFunctionOrigin(index, symbol.location)
            : symbol.kind ===
                SemanticSymbolKind.PARAMETER
                ? "Parámetro de la función actual."
                : "Variable declarada implícitamente mediante una asignación.",
        parameters:
            Object.freeze(parameters),
        priority
    });
}

function createTolerantVariableCompletion(
    variable,
    priority
) {
    return Object.freeze({
        label: variable.name,
        kind:
            LanguageCompletionKind
                .VARIABLE,
        detail: variable.detail,
        documentation:
            "Variable declarada implícitamente mediante una asignación.",
        parameters:
            Object.freeze([]),
        priority
    });
}

/**
 * Una función de una biblioteca sin incluir también se ofrece, después de las
 * disponibles: `includeEdit` agrega la línea que le falta al documento.
 */
function createStandardCompletion(help, includeEdits) {
    const library = libraryModuleOf(help.name);
    const includeEdit =
        includeEdits.get(library) ?? null;

    return Object.freeze({
        label: help.name,
        kind:
            LanguageCompletionKind
                .FUNCTION,
        detail:
            help.signature +
            " → " +
            (help.returnLabel ?? formatReturnType(
                help.returnType
            )),
        documentation:
            includeEdit == null
                ? formatStandardDocumentation(
                    help,
                    true
                )
                : `Agrega \`incluir "${library}"\` al inicio del archivo.\n\n` +
                    formatStandardDocumentation(
                        help
                    ),
        parameters:
            help.parameters,
        priority: includeEdit == null ? 2 : 4,
        library,
        ...(includeEdit == null
            ? {}
            : { includeEdit })
    });
}

function createSemanticHover(index, word) {
    const occurrence =
        index.findOccurrence({
            line:
                word.location.startLine,
            column:
                word.location.startColumn
        });

    if (occurrence == null) {
        return null;
    }

    const standardHelp =
        getStandardLibraryHelp(
            occurrence.name
        );

    if (
        occurrence.symbolKind ===
            SemanticSymbolKind.BUILTIN &&
        standardHelp != null
    ) {
        return createHover(
            standardHelp.signature,
            formatStandardDocumentation(
                standardHelp,
                true
            ),
            word.location
        );
    }

    const outline =
        findOutlineSymbol(
            index.documentSymbols,
            occurrence.symbol
        );
    const definition =
        index.getDefinition(
            occurrence.symbol
        );
    const definitionText =
        definition == null
            ? ""
            : " Definición: " +
                describeDefinitionFile(index, definition.location) +
                "línea " +
                definition.location
                    .startLine +
                ".";

    switch (occurrence.symbolKind) {
        case SemanticSymbolKind.FUNCTION:
            return createHover(
                occurrence.name +
                    (outline?.detail ??
                        "()"),
                describeFunctionOrigin(index, definition?.location) +
                    definitionText,
                word.location
            );
        case SemanticSymbolKind.PARAMETER:
            return createHover(
                "parámetro " +
                    occurrence.name,
                "Parámetro formal de la función actual." +
                    definitionText,
                word.location
            );
        case SemanticSymbolKind.VARIABLE:
            return createHover(
                "variable " +
                    occurrence.name,
                "Variable declarada mediante su primera asignación; existe hasta el final de su bloque." +
                    definitionText,
                word.location
            );
        default:
            return createHover(
                occurrence.name,
                "Identificador proporcionado por el entorno de ejecución.",
                word.location
            );
    }
}

function createTolerantHover(
    tolerant,
    position,
    word
) {
    const functionItem =
        tolerant.functions.find(
            item =>
                item.name === word.value
        );

    if (functionItem != null) {
        return createHover(
            functionItem.signature,
            functionItem.documentation +
                " Definición: línea " +
                functionItem
                    .selectionLocation
                    .startLine +
                ".",
            word.location
        );
    }

    const enclosingFunction =
        tolerant.findFunction(
            position.line
        );
    const parameter =
        enclosingFunction?.parameters
            .find(
                item =>
                    item.replace(
                        /\[\]/g,
                        ""
                    ) === word.value
            );

    if (parameter != null) {
        return createHover(
            "parámetro " + parameter,
            "Parámetro formal de " +
                enclosingFunction.name +
                ".",
            word.location
        );
    }

    const variable = [
        ...(enclosingFunction
            ?.variables ?? []),
        ...tolerant.globalVariables
    ].find(
        item =>
            item.name === word.value
    );

    return variable == null
        ? null
        : createHover(
            "variable " +
                variable.name,
            "Variable declarada implícitamente. Primera asignación: línea " +
                variable.location
                    .startLine +
                ".",
            word.location
        );
}

function createIncludedHover(included, word) {
    const isWord = item => item.name === word.value;
    const functionItem = included.functions.find(isWord);
    const item = functionItem ?? included.variables.find(isWord);

    if (item == null) {
        return null;
    }

    const line = (functionItem?.selectionLocation ?? item.location).startLine;

    return createHover(
        functionItem?.signature ?? "variable " + item.name,
        (functionItem?.documentation ?? "Variable global.") +
            ` Definición: ${item.file}, línea ${line}.`,
        word.location
    );
}

/** De qué archivo viene una función: este documento o uno incluido. */
function describeFunctionOrigin(index, location) {
    const file = index == null ? "" : describeDefinitionFile(index, location);

    return file === ""
        ? "Función declarada en este documento."
        : `Función declarada en ${file.slice(0, -2)}.`;
}

/** «lib.clrs, » si la definición está en un archivo incluido. */
function describeDefinitionFile(index, location) {
    const linkage = index.semanticModel?.linkage ?? null;

    if (
        linkage == null ||
        location?.sourceId == null ||
        location.sourceId === linkage.rootId
    ) {
        return "";
    }

    return `${linkage.sourceName(location.sourceId)}, `;
}

function findSemanticSignature(
    index,
    name
) {
    const symbol =
        index.documentSymbols.find(
            item =>
                item.kind ===
                    SemanticSymbolKind
                        .FUNCTION &&
                item.name === name
        );

    if (symbol == null) {
        return null;
    }

    return Object.freeze({
        name,
        signature:
            name + symbol.detail,
        parameters:
            Object.freeze(
                parametersFromDetail(
                    symbol.detail
                )
            ),
        documentation:
            describeFunctionOrigin(index, symbol.location)
    });
}

function findOutlineSymbol(
    symbols,
    semanticSymbol
) {
    for (const item of symbols) {
        if (item.symbol === semanticSymbol) {
            return item;
        }

        const child =
            findOutlineSymbol(
                item.children,
                semanticSymbol
            );

        if (child != null) {
            return child;
        }
    }

    return null;
}

function createHover(
    signature,
    documentation,
    location
) {
    return Object.freeze({
        signature,
        documentation,
        location
    });
}

function keyword(label, documentation) {
    return Object.freeze({
        label,
        kind:
            LanguageCompletionKind
                .KEYWORD,
        detail: "palabra del lenguaje",
        documentation,
        parameters:
            Object.freeze([]),
        priority: 3
    });
}

function addCompletion(map, completion) {
    if (!map.has(completion.label)) {
        map.set(
            completion.label,
            completion
        );
    }
}

function compareCompletions(left, right) {
    return (
        left.priority - right.priority ||
        left.label.localeCompare(
            right.label
        )
    );
}

function completionKindForSymbol(kind) {
    switch (kind) {
        case SemanticSymbolKind.FUNCTION:
            return LanguageCompletionKind
                .FUNCTION;
        case SemanticSymbolKind.PARAMETER:
            return LanguageCompletionKind
                .PARAMETER;
        default:
            return LanguageCompletionKind
                .VARIABLE;
    }
}

function parametersFromDetail(detail) {
    const source = String(detail);

    if (
        !source.startsWith("(") ||
        !source.endsWith(")")
    ) {
        return [];
    }

    const content = source.slice(1, -1)
        .trim();

    return content.length === 0
        ? []
        : content.split(",")
            .map(value => value.trim());
}


function normalizePosition(position) {
    return Object.freeze({
        line: Number.isFinite(
            position?.line
        )
            ? position.line
            : 1,
        column: Number.isFinite(
            position?.column
        )
            ? position.column
            : 1
    });
}

/** Con `included` se agrega de qué biblioteca es la función y si falta incluirla. */
function formatStandardDocumentation(help, included = null) {
    const documentation = formatStandardHelp(help);

    return included == null
        ? documentation
        : `${documentation}\n\nBiblioteca: \`${libraryModuleOf(help.name)}\`` +
            (included ? "." : ", que este archivo no incluye.");
}

function formatStandardHelp(help) {
    if (help.capability === "gui") {
        return help.documentation + "\n\nDevuelve: **" + help.returnLabel + "**." +
            "\n\nCosto directo (modelo GUI): **" + help.cost.formula + "**. " + help.cost.detail +
            " No incluye espera humana, renderizado nativo ni el cuerpo de callbacks.";
    }
    const description =
        help.documentation +
        "\n\nDevuelve: **" +
        formatReturnType(
            help.returnType
        ) +
        "**.";

    // Las funciones de prueba no declaran costo: no son parte del algoritmo.
    return help.cost == null
        ? description
        : `${description} Costo declarado: **${formatCost(help.cost)}**.`;
}

function formatReturnType(returnType) {
    switch (returnType) {
        case StandardLibraryReturnType.VOID:
            return "sin valor";
        case StandardLibraryReturnType.NEVER:
            return "no retorna";
        case StandardLibraryReturnType.NUMBER:
            return "Número";
        case StandardLibraryReturnType.STRING:
            return "Cadena";
        case StandardLibraryReturnType.BOOLEAN:
            return "Lógico";
        case StandardLibraryReturnType.ARRAY:
            return "Arreglo";
        default:
            return "desconocido";
    }
}

function formatCost(cost) {
    switch (cost) {
        case StandardLibraryCost.LINEAR_M:
            return "O(m)";
        case StandardLibraryCost.LINEAR_K:
            return "O(k)";
        case StandardLibraryCost.LINEAR_N:
        case StandardLibraryCost.TWO_N:
            return "O(n)";
        case StandardLibraryCost.N_LOG_N:
            return "O(n log n)";
        default:
            return "O(1)";
    }
}
