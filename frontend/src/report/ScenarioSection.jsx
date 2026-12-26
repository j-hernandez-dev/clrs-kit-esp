import Formula from "./Formula.jsx";
import InterproceduralTrace from "./InterproceduralTrace.jsx";
import AsymptoticGrowthChart from "./AsymptoticGrowthChart.jsx";
import Icon from "../icons/Icon.jsx";
import {
    boundKindLabel,
    boundOriginLabel,
    confidenceLabel,
    proofEvidence as readProofEvidence,
    proofStatusLabel,
    recurrenceLabel,
    SCENARIO_LABELS,
    statusLabel
} from "./ReportLabels.js";

export default function ScenarioSection({
    scenario,
    onNavigate
}) {
    const proofEvidence = readProofEvidence(scenario);

    return (
        <section
            className={`scenario-card ${scenario.name}`}
        >
            <header className="scenario-header">
                <div>
                    <span className="eyebrow">
                        {SCENARIO_LABELS[
                            scenario.name
                        ]}
                    </span>
                    <Formula
                        latex={
                            scenario.conclusion
                                ?.latex ??
                            scenario.asymptotic
                                .latex
                        }
                    />
                </div>
                <ResultBadge
                    conclusion={
                        scenario.conclusion
                    }
                />
            </header>

            <div className="result-conclusion">
                <strong>
                    {scenario.conclusion
                        ?.label ??
                        "Alcance no especificado"}
                </strong>
                <p>
                    {scenario.conclusion
                        ?.summary ??
                        "Consulta el desarrollo para conocer el alcance del resultado."}
                </p>
            </div>

            <ScenarioFacts
                bounds={scenario.bounds}
            />

            <AsymptoticGrowthChart
                scenario={scenario}
            />

            {scenario.conclusion?.proof != null && (
                <details
                    className="report-section proof-verification"
                    open
                >
                    <summary>
                        <Icon name="chevron-right" />
                        <span>
                            {"Verificaci\u00f3n del resultado"}
                        </span>
                        <small>
                            {proofStatusLabel(
                                scenario.conclusion
                                    .proof.status
                            )}
                        </small>
                    </summary>
                    <dl className="proof-grid">
                        <div>
                            <dt>Confianza</dt>
                            <dd>
                                {confidenceLabel(
                                    scenario.conclusion
                                        .proof.confidence
                                )}
                            </dd>
                        </div>
                        <div>
                            <dt>Alcance</dt>
                            <dd>
                                {boundKindLabel(
                                    scenario.conclusion
                                        .proof.boundKind
                                )}
                            </dd>
                        </div>
                    </dl>
                    {proofEvidence.length > 0 && (
                        <ul className="condition-list">
                            {proofEvidence.map(evidence => (
                                <li key={evidence}>{evidence}</li>
                            ))}
                        </ul>
                    )}
                </details>
            )}

            {scenario.asymptotic.conditions.length > 0 && (
                <details className="report-section conditions" open>
                    <summary>
                        <Icon name="chevron-right" />
                        <span>
                            Condiciones asintóticas
                        </span>
                        <small>
                            {scenario.asymptotic.conditions.length}
                        </small>
                    </summary>
                    <ul className="condition-list">
                        {scenario.asymptotic.conditions.map(
                            condition => (
                                <li key={condition}>
                                    {condition}
                                </li>
                            )
                        )}
                    </ul>
                </details>
            )}

            {scenario.recurrence != null && (
                <details className="report-section conditions" open>
                    <summary>
                        <Icon name="chevron-right" />
                        <span>
                            Resolución de la recurrencia
                        </span>
                        <small>
                            {recurrenceLabel(scenario.recurrence)}
                        </small>
                    </summary>
                    <div className="scenario-meta">
                        Método: {scenario.recurrence.methodLabel ?? "no especificado"}
                    </div>
                    {scenario.recurrence.evidence.length > 0 && (
                        <ul className="condition-list">
                            {scenario.recurrence.evidence.map(
                                evidence => (
                                    <li key={evidence}>
                                        {evidence}
                                    </li>
                                )
                            )}
                        </ul>
                    )}
                </details>
            )}

            <details
                className="report-section"
                open
            >
                <summary>
                    <Icon name="chevron-right" />
                    <span>
                        Desarrollo de la simplificación
                    </span>
                    <small>
                        {scenario.explanations.length}
                        {" pasos"}
                    </small>
                </summary>

                <ol className="simplification-steps">
                    {scenario.explanations.map(
                        (step, index) => (
                            <li
                                key={step.stage}
                            >
                                <span className="step-index">
                                    {index + 1}
                                </span>
                                <div className="step-content">
                                    <h4>
                                        {step.title}
                                    </h4>
                                    <Formula
                                        latex={
                                            step.formula
                                                .latex
                                        }
                                    />
                                    <p>
                                        {step.explanation}
                                    </p>
                                </div>
                            </li>
                        )
                    )}
                </ol>
            </details>

            <InterproceduralTrace
                trace={scenario.interprocedural}
                onNavigate={onNavigate}
            />

            {scenario.reasons.length > 0 && (
                <details className="report-section unresolved">
                    <summary>
                        <Icon name="chevron-right" />
                        <span>
                            Información pendiente
                        </span>
                        <small>
                            {scenario.reasons.length}
                        </small>
                    </summary>
                    <ul className="reason-list">
                        {scenario.reasons.map(
                            reason => (
                                <li key={`${reason.code}-${reason.message}`}>
                                    <code>
                                        {reason.code}
                                    </code>
                                    <span>
                                        {reason.message}
                                    </span>
                                    {reason.location?.startLine > 0 && (
                                        <button
                                            type="button"
                                            className="report-link"
                                            onClick={() => onNavigate(reason.location)}
                                        >
                                            Ir a la línea {reason.location.startLine}
                                        </button>
                                    )}
                                </li>
                            )
                        )}
                    </ul>
                </details>
            )}
        </section>
    );
}

/**
 * Lo que el analizador sabe del escenario además de la conclusión: la mejor
 * cota verdadera cuando no hay Θ, la entrada testigo que lo realiza y la
 * regla que decidió la cota.
 */
function ScenarioFacts({ bounds }) {
    if (bounds == null) {
        return null;
    }

    const facts = [];

    if (bounds.range != null) {
        facts.push(
            <div
                key="range"
                className="scenario-fact wide"
            >
                <dt>Mejor cota disponible</dt>
                <dd>
                    {bounds.lower != null && (
                        <BoundSide
                            label="al menos"
                            side={bounds.lower}
                        />
                    )}
                    {bounds.upper != null && (
                        <BoundSide
                            label="a lo más"
                            side={bounds.upper}
                        />
                    )}
                </dd>
            </div>
        );
    }

    if (bounds.witness != null) {
        facts.push(
            <div
                key="witness"
                className="scenario-fact"
            >
                <dt>Entrada testigo</dt>
                <dd>{bounds.witness.label}</dd>
            </div>
        );
    }

    if (bounds.measure != null) {
        facts.push(
            <div
                key="measure"
                className="scenario-fact"
            >
                <dt>{bounds.measureName} en la recursión</dt>
                <dd>
                    <code>{bounds.measure}</code>
                </dd>
            </div>
        );
    }

    if (bounds.rule != null) {
        facts.push(
            <div
                key="rule"
                className="scenario-fact"
            >
                <dt>Regla</dt>
                <dd>{bounds.rule.label}</dd>
            </div>
        );
    }

    return facts.length === 0
        ? null
        : (
            <dl className="proof-grid scenario-facts">
                {facts}
            </dl>
        );
}

function BoundSide({ label, side }) {
    return (
        <span className="bound-side">
            <span className="bound-label">
                {label}
            </span>
            <Formula
                latex={side.latex}
                display={false}
            />
            {side.from != null && (
                <small>
                    {boundOriginLabel(side)}
                </small>
            )}
        </span>
    );
}

export function StatusBadge({ status }) {
    return (
        <span
            className={`status-badge ${status}`}
        >
            {statusLabel(status)}
        </span>
    );
}

export function ResultBadge({ conclusion }) {
    const kind =
        conclusion?.kind ??
        "unknown";

    return (
        <span
            className={[
                "result-badge",
                kind,
                conclusion?.conditional
                    ? "conditional"
                    : ""
            ].filter(Boolean).join(" ")}
        >
            {conclusion?.label ??
                "No determinado"}
        </span>
    );
}
