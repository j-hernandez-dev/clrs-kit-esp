import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { SemanticScopeType } from "../../semantic/SemanticScope.js";
import { SemanticSymbolKind } from "../../semantic/SemanticSymbol.js";

/**
 * Símbolos de usuario visibles en una posición del documento, con ámbito de
 * bloque. La sangría decide hasta dónde llega un bloque, también en las
 * líneas en blanco que el usuario todavía está escribiendo.
 *
 * - En la función (o el programa) donde está el cursor: los parámetros, sus
 *   funciones y las variables ya declaradas cuyo bloque sigue abierto.
 * - Fuera de ella: todo lo declarado en los ámbitos que la contienen, que la
 *   función lee como un cierre.
 *
 * Devuelve `{ symbol, local }`, donde `local` distingue la función actual.
 */
export function collectVisibleSymbols(semanticModel, position, sourceCode) {
    if (semanticModel?.globalScope == null) {
        return [];
    }

    // En un programa enlazado, las líneas y la sangría son las de este
    // documento: las funciones y los bloques de otros archivos no ubican el
    // cursor, y sus variables globales ya existen cuando empieza.
    const rootId = semanticModel.linkage?.rootId ?? null;
    const foreign = node =>
        rootId != null &&
        node?.location?.sourceId != null &&
        node.location.sourceId !== rootId;
    const lines = String(sourceCode ?? "").split(/\r?\n/u);
    const boundary = findCursorBoundary(semanticModel, position, lines, foreign);
    const visible = [];
    const seen = new Set();
    const add = (symbol, local) => {
        if (!seen.has(symbol.name) && symbol.declarations.length > 0) {
            seen.add(symbol.name);
            visible.push({ symbol, local });
        }
    };

    for (const scope of scopesWithinBoundary(boundary, foreign)) {
        for (const symbol of scope.symbols.values()) {
            if (
                symbol.hasKind(SemanticSymbolKind.PARAMETER) ||
                symbol.hasKind(SemanticSymbolKind.FUNCTION) ||
                declaredElsewhere(symbol, foreign) ||
                isVisibleAt(symbol, position, lines)
            ) {
                add(symbol, boundary.type === SemanticScopeType.FUNCTION);
            }
        }
    }

    for (let scope = boundary.parent; scope != null; scope = scope.parent) {
        for (const symbol of scope.symbols.values()) {
            add(symbol, false);
        }
    }

    return visible;
}

/** La función más interna cuyo cuerpo contiene la posición, o el programa. */
function findCursorBoundary(semanticModel, position, lines, foreign) {
    let innermost = semanticModel.globalScope;
    let innermostLine = 0;

    for (const scope of semanticModel.scopes) {
        const node = scope.node;

        if (
            scope.type !== SemanticScopeType.FUNCTION ||
            node?.type !== NodeTypes.FUNCTION_DECLARATION ||
            foreign(node)
        ) {
            continue;
        }

        const header = node.identifier?.location ?? node.location;
        const bodyColumn =
            node.body?.statements?.[0]?.location?.startColumn ??
            (header?.startColumn ?? 1) + 1;

        if (
            header != null &&
            header.startLine > innermostLine &&
            withinIndentedRegion(header.startLine, bodyColumn, position, lines)
        ) {
            innermost = scope;
            innermostLine = header.startLine;
        }
    }

    return innermost;
}

/** Variable global de un archivo incluido: existe desde antes de este. */
function declaredElsewhere(symbol, foreign) {
    const declaration = symbol.declarations.find(
        item => item.kind === SemanticSymbolKind.VARIABLE
    );

    return declaration != null && foreign(declaration.node);
}

function scopesWithinBoundary(boundary, foreign) {
    const scopes = [boundary];

    for (let index = 0; index < scopes.length; index += 1) {
        for (const child of scopes[index].children) {
            if (child.type === SemanticScopeType.BLOCK && !foreign(child.node)) {
                scopes.push(child);
            }
        }
    }

    return scopes;
}

function isVisibleAt(symbol, position, lines) {
    if (!symbol.hasKind(SemanticSymbolKind.VARIABLE)) {
        return false;
    }

    const declaration = symbol.declarations.find(
        item => item.kind === SemanticSymbolKind.VARIABLE
    )?.node?.location;

    if (declaration == null) {
        return false;
    }

    const loop = symbol.scope?.node?.type === NodeTypes.FOR_STATEMENT
        ? symbol.scope.node
        : null;
    const blockColumn = loop != null
        ? loop.body?.statements?.[0]?.location?.startColumn ??
            declaration.startColumn + 1
        : declaration.startColumn;

    return withinIndentedRegion(
        declaration.startLine,
        blockColumn,
        position,
        lines
    );
}

/**
 * ¿La posición está después de `startLine` y dentro de la región cuyas
 * líneas empiezan en la columna `column` o más a la derecha?
 */
function withinIndentedRegion(startLine, column, position, lines) {
    if (position.line <= startLine) {
        return false;
    }

    for (let line = startLine + 1; line <= position.line; line += 1) {
        const text = line === position.line
            ? (lines[line - 1] ?? "").slice(0, Math.max(0, position.column - 1))
            : lines[line - 1] ?? "";

        if (text.trim() === "") {
            if (line === position.line && text.length < column - 1) {
                return false;
            }

            continue;
        }

        if (text.length - text.trimStart().length < column - 1) {
            return false;
        }
    }

    return true;
}
