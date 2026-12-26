import Formula from "./Formula.jsx";
import Icon from "../icons/Icon.jsx";
import { traceCallsLabel, traceNotes, traceResultLabel } from "./ReportLabels.js";

export default function InterproceduralTrace({ trace, onNavigate }) {
    if (trace == null) {
        return null;
    }

    return (
        <details className="report-section interprocedural" open>
            <summary>
                <Icon name="chevron-right" />
                <span>{trace.title}</span>
                <small>{traceCallsLabel(trace)}</small>
            </summary>
            <p className="interprocedural-summary">{trace.summary}</p>
            <div className="interprocedural-traces">
                {trace.traces.map(item => <TraceStep key={item.id} step={item} onNavigate={onNavigate} />)}
            </div>
        </details>
    );
}

function TraceStep({ step, onNavigate }) {
    return (
        <section className="trace-step">
            <header className="trace-step-header">
                <div>
                    <span className="trace-step-eyebrow">
                        {step.caller == null ? "Función analizada" : `${step.caller} llama a`}
                    </span>
                    <button className="report-link" type="button" onClick={() => onNavigate(step.location)}>
                        {step.functionName}
                    </button>
                </div>
                <span className={`trace-result ${step.result.status}`}>{traceResultLabel(step.result)}</span>
            </header>

            {step.bindings.length > 0 && (
                <div className="trace-bindings">
                    {step.bindings.map(({ parameter, argument }) => (
                        <div className="trace-binding" key={parameter}>
                            <code>{parameter}</code>
                            <span>=</span>
                            <Formula {...argument} isInline />
                        </div>
                    ))}
                </div>
            )}

            {step.replacements.length > 0 && (
                <div className="trace-bindings">
                    {step.replacements.map(({ variable, notation }) => (
                        <div className="trace-binding" key={variable}>
                            <code>{variable}</code>
                            <span>⇒</span>
                            <code>{notation}</code>
                        </div>
                    ))}
                </div>
            )}

            {traceNotes(step).map(({ kind, text }) => <p key={text} className={`trace-${kind}`}>{text}</p>)}

            {step.children.length > 0 && (
                <div className="trace-children">
                    {step.children.map(child => <TraceStep key={child.id} step={child} onNavigate={onNavigate} />)}
                </div>
            )}
        </section>
    );
}
