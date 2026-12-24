/**
 * Operaciones neutrales para relacionar coordenadas CLRS con nodos del
 * diagrama. Las ubicaciones son 1-based, como las del AST.
 */
// Consultas de ubicación del modelo, independientes del SVG.
export function getDiagramNodes(diagram) {
    return [
        ...(diagram?.nodes ?? []),
        ...(diagram?.subgraphs ?? [])
            .flatMap(subgraph =>
                subgraph.nodes ?? []
            )
    ];
}

const LINE_INDEXES = new WeakMap();

// Una ejecución o una cobertura consultan las mismas líneas miles de veces. Las
// revisiones recibidas del Host son inmutables: basta con recorrer sus figuras
// una vez por línea. Un modelo que aún puede cambiar se recorre siempre.
function getNodesAtLine(diagram, line) {
    const find = nodes => nodes.filter(node =>
        node.location?.startLine != null && lineContains(node.location, line));
    if (!Object.isFrozen(diagram)) { return find(getDiagramNodes(diagram)); }
    let index = LINE_INDEXES.get(diagram);
    if (!index) {
        index = { nodes: getDiagramNodes(diagram), lines: new Map() };
        LINE_INDEXES.set(diagram, index);
    }
    let found = index.lines.get(line);
    if (!found) {
        found = find(index.nodes);
        // Un documento no tiene más líneas con figuras que figuras; las vacías
        // las pide el cursor y no se conservan.
        if (found.length) { index.lines.set(line, found); }
    }
    return found;
}

export function findDiagramNodeAtLocation(
    diagram,
    location
) {
    const position =
        normalizePosition(location);

    // Sin un programa válido no hay diagrama, pero el cursor sí tiene posición.
    if (diagram == null || position == null) {
        return null;
    }

    const candidates =
        getNodesAtLine(diagram, position.line)
            .map(node => ({
                node,
                startsHere:
                    node.location.startLine ===
                    position.line,
                exact:
                    containsPosition(
                        node.location,
                        position
                    ),
                lineSpan:
                    node.location.endLine -
                    node.location.startLine,
                columnDistance:
                    getColumnDistance(
                        node.location,
                        position
                    ),
                synthetic:
                    node.synthetic === true
            }));

    candidates.sort(compareCandidates);

    return candidates[0]?.node ?? null;
}

export function shiftSourceLocation(
    location,
    sourceOrigin
) {
    if (location?.startLine == null) {
        return null;
    }

    const originLine =
        positiveInteger(
            sourceOrigin?.startLine
        ) ?? 1;
    const originColumn =
        positiveInteger(
            sourceOrigin?.startColumn
        ) ?? 1;

    return {
        startLine:
            location.startLine +
            originLine - 1,
        startColumn:
            shiftColumn(
                location.startLine,
                location.startColumn,
                originColumn
            ),
        endLine:
            (location.endLine ??
                location.startLine) +
            originLine - 1,
        endColumn:
            shiftColumn(
                location.endLine ??
                    location.startLine,
                location.endColumn ??
                    location.startColumn,
                originColumn
            )
    };
}

export function localizeSourceLocation(
    location,
    sourceOrigin
) {
    if (location?.startLine == null) {
        return null;
    }

    const originLine =
        positiveInteger(
            sourceOrigin?.startLine
        ) ?? 1;
    const originColumn =
        positiveInteger(
            sourceOrigin?.startColumn
        ) ?? 1;
    const startLine =
        location.startLine - originLine + 1;
    const endLine =
        (location.endLine ??
            location.startLine) -
        originLine + 1;
    const startColumn = localizeColumn(
        location.startLine,
        location.startColumn,
        originLine,
        originColumn
    );
    const endColumn = localizeColumn(
        location.endLine ??
            location.startLine,
        location.endColumn ??
            location.startColumn,
        originLine,
        originColumn
    );

    if (
        startLine < 1 ||
        endLine < startLine ||
        startColumn < 1 ||
        endColumn < 1
    ) {
        return null;
    }

    return {
        startLine,
        startColumn,
        endLine,
        endColumn
    };
}

function normalizePosition(location) {
    const line =
        positiveInteger(
            location?.startLine ??
            location?.line
        );
    const column =
        positiveInteger(
            location?.startColumn ??
            location?.column
        ) ?? 1;

    return line == null
        ? null
        : { line, column };
}

function lineContains(location, line) {
    return (
        location.startLine <= line &&
        (location.endLine ??
            location.startLine) >= line
    );
}

function containsPosition(
    location,
    position
) {
    if (!lineContains(location, position.line)) {
        return false;
    }

    if (
        position.line ===
            location.startLine &&
        position.column <
            (location.startColumn ?? 1)
    ) {
        return false;
    }

    const endLine =
        location.endLine ??
        location.startLine;

    return !(
        position.line === endLine &&
        position.column >
            (location.endColumn ??
                Number.MAX_SAFE_INTEGER)
    );
}

function getColumnDistance(
    location,
    position
) {
    if (
        position.line !==
        location.startLine
    ) {
        return 0;
    }

    return Math.abs(
        position.column -
        (location.startColumn ?? 1)
    );
}

function compareCandidates(left, right) {
    return (
        // Un bloque termina, según el parser, donde empieza la instrucción que
        // lo sigue: en esa línea manda la que empieza, aunque sea más larga.
        Number(right.startsHere) -
            Number(left.startsHere) ||
        left.lineSpan - right.lineSpan ||
        Number(right.exact) -
            Number(left.exact) ||
        Number(left.synthetic) -
            Number(right.synthetic) ||
        left.columnDistance -
            right.columnDistance ||
        getLocationWidth(left.node.location) -
            getLocationWidth(
                right.node.location
            )
    );
}

function getLocationWidth(location) {
    if (
        location.startLine !==
        (location.endLine ??
            location.startLine)
    ) {
        return Number.MAX_SAFE_INTEGER;
    }

    return Math.max(
        0,
        (location.endColumn ??
            location.startColumn) -
        (location.startColumn ?? 1)
    );
}

function shiftColumn(
    localLine,
    localColumn,
    originColumn
) {
    const column =
        positiveInteger(localColumn) ?? 1;

    return localLine === 1
        ? column + originColumn - 1
        : column;
}

function localizeColumn(
    absoluteLine,
    absoluteColumn,
    originLine,
    originColumn
) {
    const column =
        positiveInteger(absoluteColumn) ?? 1;

    return absoluteLine === originLine
        ? column - originColumn + 1
        : column;
}

function positiveInteger(value) {
    return Number.isInteger(value) && value > 0
        ? value
        : null;
}
