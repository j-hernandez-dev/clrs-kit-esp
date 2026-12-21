import {
    createExecutionCoveragePoint,
    ExecutionCoverageKind
} from "../../runtime/ExecutionCoverageEvent.js";
import { DEFAULT_GENERATION_CONTEXT } from "../GenerationContext.js";
import { RuntimeSourceTable } from "./RuntimeSourceTable.js";

/**
 * Emite evidencia de cobertura sin conservar estado en el código generado.
 * El runtime sólo escribe los eventos cuando existe una traza activa.
 *
 * La cobertura mide el archivo que se prueba: el código de los archivos
 * incluidos se ejecuta, pero no emite puntos.
 */
export class RuntimeCoverageInstrumentation {

    constructor(options = {}) {
        const programKey =
            options.programKey ??
            DEFAULT_GENERATION_CONTEXT.programKey;

        this.markerName =
            options.markerName ??
            `recordRuntimeCoverage_${programKey}`;
        this.conditionMarkerName =
            options.conditionMarkerName ??
            `recordRuntimeCoverageCondition_${programKey}`;
        this.sources = new RuntimeSourceTable(options.sources);
    }

    setSources(sources) {
        const previous = this.sources;

        this.sources = new RuntimeSourceTable(sources);

        return () => {
            this.sources = previous;
        };
    }

    markStatement(location) {
        return this.mark(
            ExecutionCoverageKind.STATEMENT,
            location
        );
    }

    markFunction(declaration) {
        return this.mark(
            ExecutionCoverageKind.FUNCTION,
            declaration?.location,
            {
                name:
                    declaration?.identifier?.name
            }
        );
    }

    wrapBranch(expression, location) {
        return this.wrapCondition(
            expression,
            ExecutionCoverageKind.BRANCH,
            location
        );
    }

    wrapLoop(expression, location) {
        return this.wrapCondition(
            expression,
            ExecutionCoverageKind.LOOP,
            location
        );
    }

    mark(kind, location, options = {}) {
        const point = this.createPoint(
            kind,
            location,
            options
        );

        return point == null
            ? ""
            : `${this.markerName}(${JSON.stringify(point)});\n`;
    }

    createPoint(kind, location, options = {}) {
        return this.sources.isIncluded(location)
            ? null
            : createExecutionCoveragePoint(kind, location, options);
    }

    wrapCondition(expression, kind, location) {
        const point = this.createPoint(
            kind,
            location
        );

        return point == null
            ? expression
            : (
                `${this.conditionMarkerName}(` +
                `${JSON.stringify(point)}, ` +
                `${expression})`
            );
    }
}
