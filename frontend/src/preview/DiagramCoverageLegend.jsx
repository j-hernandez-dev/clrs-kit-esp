import { getCoveragePercentage } from "../coverage/DiagramCoverageState.js";
import { useHeightVariable } from "../hooks/useHeightVariable.js";

export default function DiagramCoverageLegend({
    coverage
}) {
    return coverage == null
        ? null
        : <CoverageLegend coverage={coverage} />;
}

function CoverageLegend({ coverage }) {
    const legendRef = useHeightVariable("--diagram-legend-height");
    const incomplete = !coverage.complete;

    return (
        <aside
            ref={legendRef}
            className="diagram-coverage-legend"
            aria-label="Cobertura de pruebas del diagrama"
        >
            <span className="coverage-summary">
                Cobertura {getCoveragePercentage(coverage)}%
            </span>
            <span className="coverage-key covered">
                <b aria-hidden="true">✓</b>
                Cubierto
            </span>
            <span className="coverage-key partial">
                <b aria-hidden="true">◐</b>
                Parcial
            </span>
            <span className="coverage-key uncovered">
                <b aria-hidden="true">
                    {incomplete ? "?" : "○"}
                </b>
                {incomplete
                    ? "Sin evidencia"
                    : "No ejecutado"}
            </span>
        </aside>
    );
}
