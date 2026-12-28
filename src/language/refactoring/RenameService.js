import {
    LanguageRefactoringError
} from "../../errors/LanguageRefactoringError.js";
import {
    scanTokens
} from "../../lexer/Lexer.js";
import {
    Identifier
} from "../../lexer/tokens/Index.js";
import {
    getSemanticNavigationIndex
} from "../../semantic/SemanticNavigationIndex.js";
import {
    SemanticScopeType
} from "../../semantic/SemanticScope.js";

/**
 * Valida y planifica un renombrado sin depender de la API del editor.
 */
export class RenameService {

    prepareRename(request = {}) {
        const context =
            resolveRenameContext(
                request
            );

        return Object.freeze({
            name:
                context.occurrence.name,
            location:
                context.occurrence
                    .location
        });
    }

    planRename(request = {}) {
        const context =
            resolveRenameContext(
                request
            );
        const newName =
            request.newName;

        validateNewName(
            newName,
            context.occurrence.location
        );

        if (
            newName ===
            context.symbol.name
        ) {
            return createPlan(
                context.symbol.name,
                newName,
                []
            );
        }

        // Solo se edita este archivo: los que lo incluyen no se conocen.
        const occurrences =
            context.index.getReferences(
                context.symbol,
                {
                    includeDefinition: true
                }
            ).filter(occurrence => isLocal(context.index, occurrence.location));

        validateCollisions(
            context,
            occurrences,
            newName
        );

        // El inicializador y el incremento sintético de un «para» señalan el
        // mismo token: una sola edición por ubicación.
        const locations = new Map();

        for (const occurrence of occurrences) {
            const { startLine, startColumn, endLine, endColumn } =
                occurrence.location;

            locations.set(
                `${startLine}:${startColumn}:${endLine}:${endColumn}`,
                occurrence.location
            );
        }

        return createPlan(
            context.symbol.name,
            newName,
            [...locations.values()].map(
                location =>
                    Object.freeze({
                        location,
                        newText: newName
                    })
            ),
            createNotice(context, newName)
        );
    }
}

/**
 * Un nombre global puede usarse en archivos que incluyen a este, y esos no
 * se editan: el aviso lo recuerda.
 */
function createNotice(context, newName) {
    if (context.symbol.scope?.type !== SemanticScopeType.GLOBAL) {
        return null;
    }

    return `Se renombró «${context.symbol.name}» a «${newName}» en este archivo. ` +
        "Si otros archivos lo incluyen, actualiza allí sus usos.";
}

function isLocal(index, location) {
    return (
        index.rootSourceId == null ||
        location?.sourceId == null ||
        location.sourceId === index.rootSourceId
    );
}

function resolveRenameContext(request) {
    const snapshot =
        request.snapshot;

    if (
        !snapshot?.ok ||
        snapshot.semanticModel == null
    ) {
        throw LanguageRefactoringError
            .invalidDocument();
    }

    const index =
        getSemanticNavigationIndex(
            snapshot
        );
    const occurrence =
        index.findOccurrence(
            normalizePosition(
                request.position
            )
        );

    // A qué estructura es cada llamada a un método se sabe al ejecutar; `este` es siempre `este`.
    if (occurrence == null || occurrence.symbol.method != null || occurrence.symbol.isReceiver) {
        throw LanguageRefactoringError
            .symbolRequired();
    }

    const symbol = occurrence.symbol;
    const definition =
        index.getDefinition(symbol);

    if (definition == null) {
        throw LanguageRefactoringError
            .builtin(
                occurrence.name,
                occurrence.location
            );
    }

    if (!isLocal(index, definition.location)) {
        throw LanguageRefactoringError
            .foreignSymbol(
                occurrence.name,
                snapshot.semanticModel.linkage.sourceName(
                    definition.location.sourceId
                ),
                occurrence.location
            );
    }

    return {
        snapshot,
        index,
        occurrence,
        symbol,
        definition
    };
}

function validateNewName(
    newName,
    location
) {
    const name = String(newName ?? "");

    if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(name)) {
        throw LanguageRefactoringError
            .invalidIdentifier(name, location);
    }

    if (scanTokens(name).tokens[0].tokenType !== Identifier) {
        throw LanguageRefactoringError
            .reservedIdentifier(name, location);
    }
}

function validateCollisions(
    context,
    occurrences,
    newName
) {
    const scopes = new Set([
        context.symbol.scope
    ]);

    for (const occurrence of occurrences) {
        const scope =
            context.snapshot
                .semanticModel
                .getScope(
                    occurrence.node
                );

        if (scope != null) {
            scopes.add(scope);
        }
    }

    for (const scope of scopes) {
        const resolved =
            scope.resolve(newName);

        if (
            resolved != null &&
            resolved !== context.symbol &&
            !isUnavailable(context, resolved)
        ) {
            throw LanguageRefactoringError
                .collision(
                    newName,
                    context.occurrence
                        .location
                );
        }
    }

    // Con ámbito de bloque, el nuevo nombre tampoco puede existir en un
    // bloque interno de la misma función: tras renombrar, su asignación
    // reasignaría la variable renombrada en lugar de declarar otra.
    const own = context.symbol.scope;
    const blocks = innerBlocks(own);

    // Otra función que usa el símbolo y asigna el nuevo nombre en cualquiera de
    // sus bloques lo hace local en toda ella: dejaría de leer el de fuera.
    for (const boundary of new Set([...scopes].map(scope => scope?.boundary))) {
        if (boundary != null && boundary !== own?.boundary) {
            blocks.push(...innerBlocks(boundary));
        }
    }

    for (const scope of blocks) {
        const existing = scope.resolveOwn(newName);

        if (existing != null && existing !== context.symbol) {
            throw LanguageRefactoringError
                .collision(
                    newName,
                    context.occurrence
                        .location
                );
        }
    }
}

/**
 * El nombre de una función de biblioteca está libre en un archivo que no ve
 * esa biblioteca.
 */
function isUnavailable(context, symbol) {
    return (
        symbol.library != null &&
        !context.snapshot.semanticModel
            .librariesFrom()
            .has(symbol.library)
    );
}

function innerBlocks(scope) {
    const blocks = [];
    const pending = [...(scope?.children ?? [])];

    while (pending.length > 0) {
        const child = pending.shift();

        if (child.type === SemanticScopeType.BLOCK) {
            blocks.push(child);
            pending.push(...child.children);
        }
    }

    return blocks;
}

function createPlan(
    oldName,
    newName,
    edits,
    notice = null
) {
    return Object.freeze({
        oldName,
        newName,
        edits:
            Object.freeze([
                ...edits
            ]),
        notice
    });
}

function normalizePosition(position) {
    return {
        line: Number.isFinite(
            position?.line
        )
            ? position.line
            : -1,
        column: Number.isFinite(
            position?.column
        )
            ? position.column
            : -1
    };
}
