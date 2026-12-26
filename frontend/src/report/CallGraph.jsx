import Icon from "../icons/Icon.jsx";
import { repeatedCallsLabel } from "./ReportLabels.js";

/** Las funciones que llama la función elegida y las que la llaman. */
export default function CallGraph({ graph, onNavigate }) {
    if (graph == null) {
        return null;
    }

    const nodes = new Map(graph.nodes.map(node => [node.id, node]));

    return (
        <details className="report-section">
            <summary>
                <Icon name="chevron-right" />
                <span>Grafo de llamadas</span>
                <small>Relaciones directas</small>
            </summary>

            <div className="call-graph">
                {graph.edges.map(edge => (
                    <div className="call-edge" key={edge.id}>
                        <GraphNode node={nodes.get(edge.from)} onNavigate={onNavigate} />
                        <span className="call-arrow" aria-label="llama a">→</span>
                        <GraphNode node={nodes.get(edge.to)} onNavigate={onNavigate} />
                        {edge.calls > 1 && <small className="call-count">{repeatedCallsLabel(edge)}</small>}
                    </div>
                ))}
            </div>
        </details>
    );
}

function GraphNode({ node, onNavigate }) {
    return (
        <button
            className={node.current
                ? "ui-button ui-button-secondary call-node current"
                : "ui-button ui-button-secondary call-node"}
            type="button"
            onClick={() => onNavigate(node.location)}
        >
            {node.label}
        </button>
    );
}
