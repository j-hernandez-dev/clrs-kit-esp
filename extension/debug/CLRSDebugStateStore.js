import path from "node:path";

const INDEX = /^\d+$/u;

export class CLRSDebugStateStore {

    constructor() {
        this.reset();
    }

    /**
     * @param {any} state estado del runtime
     * @param {string} program ruta del programa
     * @param {any} fallbackLocation
     * @param {{ pathOf(sourceIndex: number|null|undefined): string }|null} [sources]
     * archivos de un programa enlazado: cada marco muestra el suyo
     */
    update(
        state,
        program,
        fallbackLocation,
        sources = null
    ) {
        this.reset();

        const globals =
            normalizeVariables(
                state?.globals
            );
        const globalReference =
            this.registerVariables(globals);
        const { memory } = state ?? {};
        const sharedScopes = [
            { name: "Variables globales", variablesReference: globalReference, expensive: false },
            // Sólo en un programa que usa `clrs.lib.mem`.
            ...(memory == null
                ? []
                : [{ name: "Memoria", variablesReference: this.registerVariables(memory.variables), expensive: false }])
        ];

        this.contents = memory?.contents ?? [];

        const runtimeFrames =
            Array.isArray(state?.frames)
                ? state.frames
                : [];

        for (
            let index =
                runtimeFrames.length - 1;
            index >= 0;
            index -= 1
        ) {
            const frame =
                runtimeFrames[index];
            const scopes = [];
            const parameters =
                normalizeVariables(
                    frame.parameters
                );
            const locals =
                normalizeVariables(
                    frame.locals
                );

            if (parameters.length > 0) {
                scopes.push({
                    name: "Parámetros",
                    presentationHint:
                        "arguments",
                    variablesReference:
                        this.registerVariables(
                            parameters
                        ),
                    expensive: false
                });
            }

            scopes.push({
                name: "Variables locales",
                presentationHint: "locals",
                variablesReference:
                    this.registerVariables(
                        locals
                    ),
                expensive: false
            }, ...sharedScopes);
            this.addFrame({
                name:
                    frame.name ??
                    "Función CLRS",
                location:
                    frame.location ??
                    fallbackLocation,
                program,
                sources,
                scopes
            });
        }

        this.addFrame({
            name: "Programa CLRS",
            location:
                state?.globalLocation ??
                fallbackLocation,
            program,
            sources,
            scopes: sharedScopes
        });

        return this;
    }

    addFrame(options) {
        const id = this.nextFrameId++;
        const location =
            normalizeLocation(
                options.location
            );
        const program =
            String(
                options.sources?.pathOf(options.location?.sourceIndex) ??
                options.program ??
                ""
            );
        const frame = {
            id,
            name: String(options.name),
            source: {
                name:
                    path.basename(program),
                path: program,
                sourceReference: 0
            },
            line: location.startLine,
            column: location.startColumn,
            endLine: location.endLine,
            endColumn: location.endColumn
        };

        this.frames.push(frame);
        this.scopesByFrame.set(
            id,
            options.scopes
        );
    }

    /** Quedan como llegaron hasta que alguien las abra: por la memoria se podría avanzar sin fin. */
    registerVariables(variables) {
        const reference = this.nextVariableReference++;

        this.variablesByReference.set(reference, { received: normalizeVariables(variables), converted: null });

        return reference;
    }

    /** Lo que hay dentro de una variable: sus elementos o, si es un puntero, aquello a lo que apunta. */
    openVariable({ children, indexed, target }) {
        const content = this.contents[target];

        if (content === undefined) {
            const items = normalizeVariables(children);

            return { items, isIndexed: indexed === true, reference: items.length > 0 ? this.registerVariables(items) : 0 };
        }
        if (!this.referencesByTarget.has(target)) {
            this.referencesByTarget.set(target, this.registerVariables(content.items));
        }

        return { items: content.items, isIndexed: content.indexed, reference: this.referencesByTarget.get(target) };
    }

    convertVariable(variable) {
        const { items, isIndexed, reference } = this.openVariable(variable);

        return {
            name: String(variable.name ?? ""),
            value: String(variable.value ?? "indefinido"),
            type: String(variable.type ?? "indefinido"),
            variablesReference: reference,
            // De un arreglo grande sólo llega el principio, y un último
            // elemento, sin índice, dice cuántos faltan.
            ...countChildren(items, isIndexed)
        };
    }

    getStackFrames() {
        return [...this.frames];
    }

    getScopes(frameId) {
        return [
            ...(this.scopesByFrame
                .get(frameId) ?? [])
        ];
    }

    /** @param {"indexed"|"named"} [filter] sólo los elementos de un arreglo, o sólo lo demás */
    getVariables(reference, filter) {
        const entry = this.variablesByReference.get(reference);

        if (entry === undefined) { return []; }

        const variables = entry.converted ??= entry.received.map(variable => this.convertVariable(variable));

        return filter == null
            ? [...variables]
            : variables.filter(({ name }) => INDEX.test(name) === (filter === "indexed"));
    }

    reset() {
        this.frames = [];
        this.scopesByFrame = new Map();
        this.variablesByReference =
            new Map();
        // Lo que hay en la memoria, y la referencia de lo que ya se abrió.
        this.contents = [];
        this.referencesByTarget = new Map();
        this.nextFrameId = 1;
        this.nextVariableReference = 1;
    }
}

function countChildren(children, isIndexed) {
    const indexedVariables = isIndexed ? children.filter(({ name }) => INDEX.test(name)).length : 0;
    const namedVariables = children.length - indexedVariables;

    return {
        ...(isIndexed ? { indexedVariables } : {}),
        ...(namedVariables > 0 ? { namedVariables } : {})
    };
}

function normalizeVariables(variables) {
    return Array.isArray(variables)
        ? variables.filter(variable =>
            variable &&
            typeof variable === "object"
        )
        : [];
}

function normalizeLocation(location) {
    const startLine =
        positiveInteger(
            location?.startLine
        ) ?? 1;
    const startColumn =
        positiveInteger(
            location?.startColumn
        ) ?? 1;

    return {
        startLine,
        startColumn,
        endLine:
            positiveInteger(
                location?.endLine
            ) ?? startLine,
        endColumn:
            positiveInteger(
                location?.endColumn
            ) ?? startColumn
    };
}

function positiveInteger(value) {
    return Number.isInteger(value) && value > 0
        ? value
        : null;
}
