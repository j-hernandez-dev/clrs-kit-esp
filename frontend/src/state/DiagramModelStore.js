import {
    requireFunction,
    requirePort
} from "../../../src/api/shared/application.js";
import { restoreDiagramModel } from "../../../src/api/shared/visualization.js";

export const DiagramModelStatus =
    Object.freeze({
        IDLE: "idle",
        LOADING: "loading",
        READY: "ready",
        ERROR: "error"
    });

/**
 * Estado de aplicación independiente de React.
 */
export class DiagramModelStore {

    constructor(options = {}) {
        this.generateDiagramUseCase = options.generateDiagramUseCase == null ? null
            : requirePort(
                options
                    .generateDiagramUseCase,
                "generateDiagramUseCase",
                ["execute"]
            );
        this.defaultDiagramFactory =
            requireFunction(
                options
                    .defaultDiagramFactory,
                "defaultDiagramFactory"
            );
        this.listeners = new Set();
        this.lastValidModel =
            this.defaultDiagramFactory();
        this.nextBindingId = null;
        this.state = this.createState({
            status:
                DiagramModelStatus.IDLE,
            bindingId: null,
            version: null,
            wholeDocument: true,
            semanticDiagnostics: [],
            sourceCode: "",
            sourceOrigin: null,
            // Hasta que responda el Host no hay nada que enseñar: un programa
            // vacío parecería el suyo.
            model: null,
            ast: null,
            errors: []
        });
    }

    getState = () => this.state;

    subscribe = listener => {
        this.listeners.add(listener);

        return () => {
            this.listeners.delete(listener);
        };
    };

    acceptProjection({ projection, sourceOrigin, documentVersion, wholeDocument }) {
        const previous = this.state;
        if (isOlderRevision(previous.version, documentVersion)) { return previous; }
        if (previous.fromHost && previous.version === documentVersion && previous.status === projection.status &&
            previous.wholeDocument === wholeDocument && sameOrigin(previous.sourceOrigin, sourceOrigin)) {
            // Con el mismo texto, un archivo incluido puede cambiar los errores.
            if (!sameDiagnostics(previous, projection)) {
                this.updateState({ ...previous, errors: projection.errors, semanticDiagnostics: projection.semanticDiagnostics,
                    drift: projection.drift ?? null });
            }
            return this.state;
        }
        this.lastValidModel = projection.model == null ? this.lastValidModel : restoreDiagramModel(projection.model);
        this.updateState({ fromHost: true, status: projection.status, version: documentVersion, wholeDocument, sourceOrigin,
            bindingId: this.nextBindingId, drift: projection.drift ?? null, model: this.lastValidModel, errors: projection.errors, semanticDiagnostics: projection.semanticDiagnostics });
        return this.state;
    }

    /**
     * El panel pasa a otro documento. El dibujo actual queda hasta que llegue
     * el nuevo, con su enlace: ni se vuelve a dibujar como si fuera del nuevo,
     * ni sirve de respaldo si ese documento tiene errores.
     */
    startDocument(bindingId = null) {
        this.nextBindingId = bindingId;
        this.lastValidModel = this.defaultDiagramFactory();
        this.updateState({ ...this.state, fromHost: false, status: DiagramModelStatus.LOADING, version: null, drift: null,
            errors: [], semanticDiagnostics: [] });
        return this.state;
    }

    rejectProjection({ documentVersion, error }) {
        if (isOlderRevision(this.state.version, documentVersion)) { return this.state; }
        this.updateState({ fromHost: false, status: DiagramModelStatus.ERROR, version: documentVersion,
            bindingId: this.nextBindingId, wholeDocument: false, sourceOrigin: null, model: this.lastValidModel, semanticDiagnostics: [],
            errors: [{ code: "CLRS_DIAGRAM_SOURCE_UNAVAILABLE", message: error }] });
        return this.state;
    }

    setSource(
        sourceCode,
        options = {}
    ) {
        const generator = requirePort(this.generateDiagramUseCase, "localDiagramPreview", ["execute"]);
        const sourceOrigin =
            options.sourceOrigin ?? null;

        this.updateState({
            ...this.state,
            status:
                DiagramModelStatus.LOADING,
            sourceCode,
            sourceOrigin,
            errors: []
        });

        const result =
            generator.execute({
                    sourceCode,
                    sourceOrigin
                });

        if (!result.ok) {
            this.updateState({
                status:
                    DiagramModelStatus.ERROR,
                sourceCode,
                sourceOrigin,
                version: null,
                wholeDocument: true,
                semanticDiagnostics: [],
                model: this.lastValidModel,
                ast: null,
                errors: result.errors
            });

            return this.state;
        }

        const {
            ast,
            diagram,
            empty
        } = result.value;

        this.lastValidModel = diagram;
        this.updateState({
            status:
                empty
                    ? DiagramModelStatus.IDLE
                    : DiagramModelStatus.READY,
            sourceCode,
            sourceOrigin,
            version: null,
            wholeDocument: true,
            semanticDiagnostics: [],
            model: diagram,
            ast,
            errors: []
        });

        return this.state;
    }

    updateState(nextState) {
        this.state =
            this.createState(nextState);

        for (const listener of this.listeners) {
            listener(this.state);
        }
    }

    createState(state) {
        return Object.freeze({
            ...state,
            errors: Object.freeze([
                ...(state.errors ?? [])
            ]),
            semanticDiagnostics: Object.freeze([...(state.semanticDiagnostics ?? [])])
        });
    }
}

function isOlderRevision(previous, next) {
    return previous != null && (next == null || next < previous);
}

function sameDiagnostics(left, right) {
    return JSON.stringify([left.errors, left.semanticDiagnostics]) ===
        JSON.stringify([right.errors, right.semanticDiagnostics]);
}

function sameOrigin(left, right) {
    return left?.startLine === right?.startLine && left?.startColumn === right?.startColumn;
}
