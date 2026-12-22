import Formula from "./Formula.jsx";
import Icon from "../icons/Icon.jsx";
import { countCalls, traceNotes, traceResultLabel } from "./ReportLabels.js";

export default function InterproceduralTrace({
    trace,
    onNavigate
}) {
    if (trace == null) {
        return null;
    }

    return (
        <details
            className="report-section interprocedural"
            open
        >
            <summary>
                <Icon name="chevron-right" />
                <span>{trace.title}</span>
                <small>
                    {countCalls(trace.traces)} llamadas
                </small>
            </summary>
            <p className="interprocedural-summary">
                {trace.summary}
            </p>
            <div className="interprocedural-traces">
                {trace.traces.map(item => (
                    <TraceStep
                        key={item.id}
                        step={item}
                        onNavigate={onNavigate}
                    />
                ))}
            </div>
        </details>
    );
}

function TraceStep({ step, onNavigate }) {
    const caller = step.caller?.name;

    return (
        <section className="trace-step">
            <header className="trace-step-header">
                <div>
                    <span className="trace-step-eyebrow">
                        {caller == null
                            ? "Función analizada"
                            : `${caller} llama a`}
                    </span>
                    <button
                        className="trace-function"
                        type="button"
                        onClick={() =>
                            onNavigate(step.location)
                        }
                    >
                        {step.functionName}
                    </button>
                </div>
                <TraceResult result={step.result} />
            </header>

            {step.bindings.length > 0 && (
                <div className="trace-bindings">
                    {step.bindings.map(binding => (
                        <div
                            className="trace-binding"
                            key={binding.parameter}
                        >
                            <code>{binding.parameter}</code>
                            <span>=</span>
                            <Formula
                                latex={
                                    binding.argument.latex
                                }
                                display={false}
                            />
                        </div>
                    ))}
                </div>
            )}

            {step.transfer?.replacements.length > 0 && (
                <div className="trace-bindings transfer-bindings">
                    {step.transfer.replacements.map(
                        replacement => (
                            <div
                                className="trace-binding"
                                key={replacement.variable}
                            >
                                <code>
                                    {replacement.variable}
                                </code>
                                <span>{"\u21d2"}</span>
                                <code>
                                    {replacement.notation}
                                </code>
                            </div>
                        )
                    )}
                </div>
            )}

            {traceNotes(step).map(note => (
                <p
                    key={note.text}
                    className={`trace-${note.kind}`}
                >
                    {note.text}
                </p>
            ))}

            {step.children.length > 0 && (
                <div className="trace-children">
                    {step.children.map(child => (
                        <TraceStep
                            key={child.id}
                            step={child}
                            onNavigate={onNavigate}
                        />
                    ))}
                </div>
            )}
        </section>
    );
}

function TraceResult({ result }) {
    return (
        <span
            className={
                `trace-result ${result.status}`
            }
        >
            {traceResultLabel(result)}
        </span>
    );
}
