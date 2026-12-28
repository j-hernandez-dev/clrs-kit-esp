import {
    SemanticScopeType
} from "./SemanticScope.js";
import {
    SemanticSymbolKind
} from "./SemanticSymbol.js";
import {
    findAtCursor,
    normalizeLocation
} from "./SourceLocations.js";
import {
    programOrder
} from "../language/SourceOrder.js";

export const SemanticOccurrenceKind =
    Object.freeze({
        DEFINITION: "definition",
        WRITE: "write",
        REFERENCE: "reference"
    });

/** La clase de un campo en el esquema del documento: no es un símbolo, porque varias estructuras pueden tenerlo. */
export const STRUCTURE_FIELD_KIND = "field";

const INDEX_STATE = new WeakMap();
const INDEX_BY_SNAPSHOT = new WeakMap();

/**
 * Índice neutral de navegación construido a partir del modelo semántico.
 * Todas las posiciones permanecen en el formato 1-based del AST.
 *
 * En un programa enlazado (`semanticModel.linkage`) el índice abarca todos
 * sus archivos: `occurrences` y `documentSymbols` incluyen los de los
 * archivos incluidos, con su `sourceId`, en orden de ejecución. Las
 * posiciones que se consultan pertenecen al archivo analizado, y
 * `localOccurrences` y `localDocumentSymbols` se limitan a él.
 */
export class SemanticNavigationIndex {

    constructor(semanticModel = null) {
        const state =
            buildIndex(semanticModel);
        const rootSourceId =
            semanticModel?.linkage?.rootId ?? null;
        const isLocal = location =>
            rootSourceId == null ||
            location?.sourceId == null ||
            location.sourceId === rootSourceId;

        this.semanticModel =
            semanticModel;
        this.rootSourceId = rootSourceId;
        this.symbols =
            Object.freeze(state.symbols);
        this.occurrences =
            Object.freeze(state.occurrences);
        this.localOccurrences =
            Object.freeze(
                state.occurrences.filter(
                    occurrence => isLocal(occurrence.location)
                )
            );
        this.documentSymbols =
            Object.freeze(
                state.documentSymbols
            );
        this.localDocumentSymbols =
            Object.freeze(
                state.documentSymbols.filter(
                    symbol => isLocal(symbol.location)
                )
            );

        INDEX_STATE.set(this, {
            definitionBySymbol:
                state.definitionBySymbol,
            occurrencesBySymbol:
                state.occurrencesBySymbol,
            fields: collectFields(semanticModel)
        });

        Object.freeze(this);
    }

    findOccurrence(position) {
        return findAtCursor(this.localOccurrences, position);
    }

    findSymbol(position) {
        return (
            this.findOccurrence(position)
                ?.symbol ??
            null
        );
    }

    getDefinition(symbol) {
        return (
            INDEX_STATE.get(this)
                .definitionBySymbol
                .get(symbol) ??
            null
        );
    }

    getDefinitionAt(position) {
        const symbol =
            this.findSymbol(position);

        return symbol == null
            ? null
            : this.getDefinition(symbol);
    }

    /**
     * Todas las que pueden ser: un campo, o la llamada a un método, se refiere a los de
     * cualquier estructura con ese nombre.
     */
    getDefinitionsAt(position) {
        const found = this.findOccurrence(position);

        return Object.freeze(
            found == null
                ? this.#fieldsAt(position).filter(({ kind }) => kind === SemanticOccurrenceKind.DEFINITION)
                // La variable de un `para` se crea y se cambia en el mismo sitio.
                : [...new Set(this.localOccurrences.filter(({ node }) => node === found.node).map(({ symbol }) => symbol))]
                    .map(symbol => this.getDefinition(symbol))
                    .filter(definition => definition != null)
        );
    }

    /** Los campos que se llaman como el de una posición: dónde se declaran y dónde se usan. */
    #fieldsAt(position) {
        const { fields } = INDEX_STATE.get(this);
        const name = findAtCursor(fields.filter(({ location }) => this.rootSourceId == null || location.sourceId === this.rootSourceId), position)?.name;

        return fields.filter(field => field.name === name);
    }

    getReferences(
        symbol,
        options = {}
    ) {
        const includeDefinition =
            options.includeDefinition ??
            false;
        const occurrences =
            INDEX_STATE.get(this)
                .occurrencesBySymbol
                .get(symbol) ??
            [];

        return Object.freeze(
            occurrences.filter(
                occurrence =>
                    includeDefinition ||
                    occurrence.kind !==
                        SemanticOccurrenceKind
                            .DEFINITION
            )
        );
    }

    getReferencesAt(
        position,
        options = {}
    ) {
        const symbol =
            this.findSymbol(position);

        return symbol == null
            ? Object.freeze(this.#fieldsAt(position).filter(({ kind }) =>
                options.includeDefinition === true || kind !== SemanticOccurrenceKind.DEFINITION))
            : this.getReferences(
                symbol,
                options
            );
    }
}

/**
 * Reutiliza un único índice por snapshot documental.
 */
export function getSemanticNavigationIndex(
    snapshot
) {
    if (
        snapshot == null ||
        typeof snapshot !== "object"
    ) {
        return new SemanticNavigationIndex();
    }

    const cached =
        INDEX_BY_SNAPSHOT.get(snapshot);

    if (cached != null) {
        return cached;
    }

    const index =
        new SemanticNavigationIndex(
            snapshot.semanticModel
        );

    INDEX_BY_SNAPSHOT.set(
        snapshot,
        index
    );

    return index;
}

function buildIndex(semanticModel) {
    // En un programa enlazado, los archivos van en su orden de ejecución.
    const inOrder =
        programOrder(semanticModel?.linkage);
    const compareOccurrences = (left, right) =>
        inOrder(left.location, right.location);
    const symbols =
        collectSymbols(semanticModel);
    const occurrences = [];
    const definitionBySymbol =
        new Map();
    const occurrencesBySymbol =
        new Map();

    for (const symbol of symbols) {
        const declarations =
            sortDeclarations(
                symbol.declarations,
                inOrder
            );
        const primary =
            selectPrimaryDeclaration(
                symbol,
                declarations
            );
        const symbolOccurrences = [];

        for (
            const declaration
            of declarations
        ) {
            const occurrence =
                createOccurrence({
                    symbol,
                    node:
                        declaration.node,
                    kind:
                        declaration === primary
                            ? SemanticOccurrenceKind
                                .DEFINITION
                            : SemanticOccurrenceKind
                                .WRITE
                });

            if (occurrence == null) {
                continue;
            }

            if (declaration === primary) {
                definitionBySymbol.set(
                    symbol,
                    occurrence
                );
            }

            // `este` no está escrito donde nace: ahí está el nombre de la estructura.
            if (symbol.isReceiver) {
                continue;
            }

            symbolOccurrences.push(
                occurrence
            );
            occurrences.push(occurrence);
        }

        occurrencesBySymbol.set(
            symbol,
            symbolOccurrences
        );
    }

    for (
        const reference
        of semanticModel?.references ?? []
    ) {
        const occurrence =
            createOccurrence({
                symbol:
                    reference.symbol,
                node:
                    reference.node,
                kind:
                    SemanticOccurrenceKind
                        .REFERENCE
            });

        if (occurrence == null) {
            continue;
        }

        const symbolOccurrences =
            occurrencesBySymbol.get(
                reference.symbol
            ) ?? [];

        if (
            !symbolOccurrences.some(
                item =>
                    item.node ===
                    occurrence.node
            )
        ) {
            symbolOccurrences.push(
                occurrence
            );
            occurrences.push(occurrence);
        }

        occurrencesBySymbol.set(
            reference.symbol,
            symbolOccurrences
        );
    }

    occurrences.sort(
        compareOccurrences
    );

    for (
        const [
            symbol,
            symbolOccurrences
        ]
        of occurrencesBySymbol
    ) {
        occurrencesBySymbol.set(
            symbol,
            Object.freeze(
                [...symbolOccurrences]
                    .sort(
                        compareOccurrences
                    )
            )
        );
    }

    return {
        symbols,
        occurrences,
        definitionBySymbol,
        occurrencesBySymbol,
        documentSymbols:
            buildDocumentSymbols(
                semanticModel,
                definitionBySymbol,
                inOrder
            )
    };
}

/** Los campos no son símbolos, porque varias estructuras pueden tener uno que se llame igual. */
function collectFields(semanticModel) {
    const describe = kind => ({ name, location }) => Object.freeze({ name, kind, location: normalizeLocation(location) });
    const declared = [...semanticModel?.structures?.values() ?? []].flatMap(({ fields }) => fields.map(({ field }) => field));
    const used = (semanticModel?.valueTypes?.fieldAccesses ?? []).map(({ node }) => node.field);

    return [
        ...declared.map(describe(SemanticOccurrenceKind.DEFINITION)),
        ...used.map(describe(SemanticOccurrenceKind.REFERENCE))
    ];
}

function collectSymbols(semanticModel) {
    const symbols = [];
    const visited = new Set();

    for (
        const scope
        of semanticModel?.scopes ?? []
    ) {
        for (
            const symbol
            of scope.symbols.values()
        ) {
            if (visited.has(symbol)) {
                continue;
            }

            visited.add(symbol);
            symbols.push(symbol);
        }
    }

    return symbols;
}

function sortDeclarations(declarations, inOrder) {
    return [...(declarations ?? [])]
        .filter(
            declaration =>
                declaration?.node != null &&
                normalizeLocation(
                    declaration.node
                        .location
                ) != null
        )
        .sort(
            (left, right) =>
                inOrder(
                    left.node.location,
                    right.node.location
                )
        );
}

function selectPrimaryDeclaration(
    symbol,
    declarations
) {
    const effectiveKind =
        getEffectiveSymbolKind(symbol);
    const preferred =
        declarations.find(
            declaration =>
                declaration.kind ===
                effectiveKind
        );

    return (
        preferred ??
        declarations[0] ??
        null
    );
}

function createOccurrence({
    symbol,
    node,
    kind
}) {
    const location =
        normalizeLocation(
            node?.location
        );

    if (
        symbol == null ||
        location == null
    ) {
        return null;
    }

    return Object.freeze({
        name: symbol.name,
        symbol,
        symbolKind:
            getEffectiveSymbolKind(
                symbol
            ),
        kind,
        node,
        location
    });
}

function buildDocumentSymbols(
    semanticModel,
    definitionBySymbol,
    inOrder
) {
    if (semanticModel?.globalScope == null) {
        return [];
    }

    return buildScopeSymbols(
        semanticModel.globalScope,
        semanticModel,
        definitionBySymbol,
        inOrder
    );
}

function buildScopeSymbols(
    scope,
    semanticModel,
    definitionBySymbol,
    inOrder
) {
    const result = [];

    for (
        const symbol
        of symbolsWithinBoundary(scope)
    ) {
        const definition =
            definitionBySymbol.get(symbol);

        if (definition == null || symbol.isReceiver) {
            continue;
        }

        const kind =
            getEffectiveSymbolKind(symbol);
        const functionScope =
            kind ===
            SemanticSymbolKind.FUNCTION
                ? findFunctionScope(
                    symbol.scope ?? scope,
                    semanticModel,
                    symbol
                )
                : null;
        const functionNode =
            functionScope?.node ?? null;
        const structure =
            kind === SemanticSymbolKind.STRUCTURE
                ? semanticModel.structures.get(symbol) ?? null
                : null;
        const fullLocation =
            createBlockLocation(
                functionNode ?? structure,
                definition.location
            ) ??
            definition.location;
        const children =
            structure != null
                ? structure.fields.map(createFieldSymbol)
                : functionScope == null
                    ? []
                    : buildScopeSymbols(
                        functionScope,
                        semanticModel,
                        definitionBySymbol,
                        inOrder
                    );

        result.push(
            Object.freeze({
                name: symbol.name,
                detail:
                    createSymbolDetail(
                        kind,
                        functionNode
                    ),
                kind,
                symbol,
                location:
                    fullLocation,
                selectionLocation:
                    definition.location,
                children:
                    Object.freeze(
                        children
                    )
            })
        );
    }

    return result.sort(
        (left, right) =>
            inOrder(
                left.selectionLocation,
                right.selectionLocation
            )
    );
}

/**
 * Símbolos del ámbito y de sus bloques internos, sin entrar en funciones:
 * el esquema presenta las variables de los bloques junto a su función.
 */
function symbolsWithinBoundary(scope) {
    const symbols = [...scope.symbols.values()];

    for (const child of scope.children) {
        if (child.type === SemanticScopeType.BLOCK) {
            symbols.push(...symbolsWithinBoundary(child));
        }
    }

    return symbols;
}

/** `clave: Entero32`, dentro de su estructura. */
function createFieldSymbol({ field, valueType, location }) {
    return Object.freeze({
        name: field.name,
        detail: valueType.name,
        kind: STRUCTURE_FIELD_KIND,
        symbol: null,
        location: normalizeLocation(location),
        selectionLocation: normalizeLocation(field.location),
        children: Object.freeze([])
    });
}

/** Desde el nombre de una función o una estructura hasta donde termina su cuerpo. */
function createBlockLocation(
    node,
    definitionLocation
) {
    if (node == null) {
        return null;
    }

    const endLocation =
        normalizeLocation(
            node.location
        );

    if (endLocation == null) {
        return null;
    }

    return Object.freeze({
        ...definitionLocation,
        endLine:
            endLocation.endLine,
        endColumn:
            endLocation.endColumn
    });
}

function findFunctionScope(
    parentScope,
    semanticModel,
    symbol
) {
    return (
        parentScope.children.find(
            child =>
                semanticModel.getSymbol(
                    child.node
                ) === symbol
        ) ??
        null
    );
}

function createSymbolDetail(
    kind,
    functionNode
) {
    switch (kind) {
        case SemanticSymbolKind.FUNCTION:
            return (
                "(" +
                (functionNode
                    ?.parameters ?? [])
                    .map(formatParameter)
                    .join(", ") +
                ")"
            );
        case SemanticSymbolKind.PARAMETER:
            return "parámetro";
        case SemanticSymbolKind.VARIABLE:
            return "variable implícita";
        case SemanticSymbolKind.STRUCTURE:
            return "estructura";
        default:
            return "";
    }
}

function formatParameter(parameter) {
    const dimensions =
        parameter?.dimensions?.length ??
        0;

    return (
        parameter?.identifier?.name ??
        "?"
    ) + "[]".repeat(dimensions);
}

function getEffectiveSymbolKind(symbol) {
    if (
        symbol?.hasKind?.(
            SemanticSymbolKind.FUNCTION
        )
    ) {
        return SemanticSymbolKind.FUNCTION;
    }

    if (
        symbol?.hasKind?.(
            SemanticSymbolKind.PARAMETER
        )
    ) {
        return SemanticSymbolKind.PARAMETER;
    }

    if (
        symbol?.hasKind?.(
            SemanticSymbolKind.VARIABLE
        )
    ) {
        return SemanticSymbolKind.VARIABLE;
    }

    return (
        symbol?.kind ??
        SemanticSymbolKind.GLOBAL
    );
}
