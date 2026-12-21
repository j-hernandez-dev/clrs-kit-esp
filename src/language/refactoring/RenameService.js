import {
    LanguageRefactoringError
} from "../../errors/LanguageRefactoringError.js";
import {
    getSemanticNavigationIndex
} from "../../semantic/SemanticNavigationIndex.js";
import {
    SemanticScopeType
} from "../../semantic/SemanticScope.js";

const IDENTIFIER_PATTERN =
    /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED_NAMES = new Set([
    "si",
    "sino",
    "mientras",
    "para",
    "hasta",
    "bajahasta",
    "paso",
    "retornar",
    "leer",
    "escribir",
    "y",
    "o",
    "no",
    "VERDAD",
    "FALSO",
    "NULO"
]);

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

        const occurrences =
            context.index.getReferences(
                context.symbol,
                {
                    includeDefinition: true
                }
            );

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
            )
        );
    }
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

    if (occurrence == null) {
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
    if (
        typeof newName !== "string" ||
        !IDENTIFIER_PATTERN.test(
            newName
        )
    ) {
        throw LanguageRefactoringError
            .invalidIdentifier(
                String(newName ?? ""),
                location
            );
    }

    if (RESERVED_NAMES.has(newName)) {
        throw LanguageRefactoringError
            .reservedIdentifier(
                newName,
                location
            );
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
            resolved !== context.symbol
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
    for (const scope of innerBlocks(context.symbol.scope)) {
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
    edits
) {
    return Object.freeze({
        oldName,
        newName,
        edits:
            Object.freeze([
                ...edits
            ])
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
