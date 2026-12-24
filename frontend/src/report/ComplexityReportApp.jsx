import {
    Fragment,
    useEffect,
    useMemo,
    useState
} from "react";
import CallGraph from "./CallGraph.jsx";
import { ReportFormulaRenderer } from "./Formula.jsx";
import { createReportFormulaRenderer } from "../math/RenderFormula.js";
import ScenarioSection, {
    StatusBadge
} from "./ScenarioSection.jsx";
import { statusLabel } from "./ReportLabels.js";
import {
    complexityReportBridge
} from "./ComplexityReportBridge.js";
import "../document-view.css";
import "./report.css";
import Select from "../controls/Select.jsx";
import SidebarToggle from "../controls/SidebarToggle.jsx";
import Icon from "../icons/Icon.jsx";

const SIDEBAR_ID = "functions-sidebar";

export default function ComplexityReportApp() {
    const [report, setReport] =
        useState(null);
    const [error, setError] =
        useState(null);
    const [selectedId, setSelectedId] =
        useState(null);
    const [pdfRequest, setPdfRequest] =
        useState(null);
    const [isSidebarOpen, setSidebarOpen] =
        useState(true);
    const selected = useMemo(
        () =>
            report?.functions.find(
                item => item.id === selectedId
            ) ??
            report?.functions[0] ??
            null,
        [report, selectedId]
    );
    const renderFormula = useMemo(() => createReportFormulaRenderer(), [selected]);

    useEffect(
        () => {
            const disconnect =
                complexityReportBridge
                    .connect(message => {
                if (
                    message?.type ===
                    "complexity-report"
                ) {
                    setError(null);
                    setReport(message.report);
                    setSelectedId(current => {
                        const requested =
                            message
                                .selectedFunctionId;
                        const candidates = [
                            requested,
                            current,
                            message.report
                                .functions[0]?.id
                        ];

                        return candidates.find(
                            id =>
                                message.report
                                    .functions.some(
                                        item =>
                                            item.id === id
                                    )
                        ) ?? null;
                    });
                }

                if (
                    message?.type ===
                    "report-error"
                ) {
                    setError(message.error);
                }

                if (
                    message?.type ===
                    "export-pdf"
                ) {
                    setPdfRequest(message);
                }
                    });

            if (
                import.meta.env.DEV &&
                new URLSearchParams(
                    globalThis.location.search
                ).has("preview")
            ) {
                void import(
                    "./ReportPreviewFixture.js"
                ).then(module => {
                    setReport(
                        module.reportPreviewFixture
                    );
                    setSelectedId("TOrdenar");
                });
            }

            return disconnect;
        },
        []
    );

    useEffect(
        () => {
            if (pdfRequest == null) {
                return;
            }

            void createPdf(report, pdfRequest).then(pdf => {
                complexityReportBridge.answerPdf(pdfRequest, pdf);
                setPdfRequest(current =>
                    current === pdfRequest ? null : current
                );
            });
        },
        // El informe es el de la solicitud, aunque llegue otro mientras tanto.
        [pdfRequest]
    );

    const handleSelect = functionId => {
        setSelectedId(functionId);
        complexityReportBridge
            .selectFunction(functionId);
    };
    const handleNavigate = location => {
        if (location) {
            complexityReportBridge
                .navigate(location);
        }
    };
    if (!report && !error) {
        return (
            <main className="report-state">
                <span className="report-spinner" />
                <p>
                    Analizando la versión actual…
                </p>
            </main>
        );
    }

    if (error) {
        return (
            <main className="report-state error">
                <span className="state-icon">
                    !
                </span>
                <h1>
                    El informe no está disponible
                </h1>
                <p>{error.message}</p>
            </main>
        );
    }

    return (
        <main
            className={isSidebarOpen
                ? "report-app"
                : "report-app sidebar-closed"}
        >
            <aside
                id={SIDEBAR_ID}
                className="report-sidebar"
                hidden={!isSidebarOpen}
            >
                <div className="report-brand">
                    <span className="brand-mark">
                        O
                    </span>
                    <div>
                        <strong>
                            Complejidad
                        </strong>
                        <small>
                            Análisis algorítmico
                        </small>
                    </div>
                </div>

                <label htmlFor="function-selector">
                    Función
                </label>
                <Select
                    id="function-selector"
                    value={selected?.id ?? ""}
                    title={selected?.signature}
                    options={report.functions.map(item => ({
                        value: item.id,
                        label: item.file
                            ? `${item.signature} — ${item.file}`
                            : item.signature
                    }))}
                    onChange={handleSelect}
                />

                <nav className="report-list">
                    {report.functions.map(item => (
                        <button
                            type="button"
                            key={item.id}
                            title={item.file
                                ? `${item.signature} — ${item.file}`
                                : item.signature}
                            className={
                                item.id === selected?.id
                                    ? "report-item selected"
                                    : "report-item"
                            }
                            aria-current={
                                item.id === selected?.id
                                    ? "true"
                                    : undefined
                            }
                            onClick={() =>
                                handleSelect(item.id)
                            }
                        >
                            <span className="report-item-name">
                                {item.name}
                            </span>
                            <span className="report-item-detail">
                                <i className={item.status}>
                                    {statusLabel(
                                        item.status
                                    )}
                                </i>
                                {item.file && (
                                    <small className="report-item-file">
                                        {item.file}
                                    </small>
                                )}
                            </span>
                        </button>
                    ))}
                </nav>

                <div className="document-version">
                    <span title={report.document.fileName}>
                        {report.document.fileName}
                    </span>
                    <small>
                        Versión {report.document.version ?? "—"}
                    </small>
                </div>
            </aside>

            <section className="report-workspace">
                <SidebarToggle
                    sidebarId={SIDEBAR_ID}
                    listName="la lista de funciones"
                    isOpen={isSidebarOpen}
                    onToggle={() =>
                        setSidebarOpen(!isSidebarOpen)
                    }
                />

                {selected && (
                    <article
                        className="report-document"
                    >
                        <header className="function-header">
                            <div>
                                <span className="eyebrow">
                                    Análisis de función
                                </span>
                                <h1>
                                    {breakable(selected.signature)}
                                </h1>
                                {selected.file && (
                                    <p className="function-file">
                                        Declarada en {selected.file}
                                    </p>
                                )}
                                <p>
                                    Comparación separada del mejor y peor caso para la versión {report.document.version ?? "actual"} del documento.
                                </p>
                            </div>
                            <div className="function-actions">
                                <StatusBadge
                                    status={
                                        selected.status
                                    }
                                />
                                <div className="function-buttons">
                                    <button
                                        type="button"
                                        className="ui-button ui-button-secondary"
                                        title="Exportar el informe de esta función como PDF"
                                        disabled={pdfRequest != null}
                                        onClick={() =>
                                            complexityReportBridge
                                                .requestPdf(selected.id)
                                        }
                                    >
                                        PDF
                                    </button>
                                    <button
                                        type="button"
                                        className="ui-button ui-button-primary"
                                        title="Ir al código fuente"
                                        onClick={() =>
                                            handleNavigate(
                                                selected.location
                                            )
                                        }
                                    >
                                        Ir
                                    </button>
                                </div>
                            </div>
                        </header>

                        <ReportFormulaRenderer.Provider value={renderFormula}>
                            <div className="scenario-grid">
                                <ScenarioSection
                                    scenario={selected.best}
                                    onNavigate={handleNavigate}
                                />
                                <ScenarioSection
                                    scenario={selected.worst}
                                    onNavigate={handleNavigate}
                                />
                            </div>
                        </ReportFormulaRenderer.Provider>

                        {(selected.assumptions.length > 0 ||
                            selected.evidence.length > 0) && (
                            <details className="report-section context-section">
                                <summary>
                                    <Icon name="chevron-right" />
                                    <span>
                                        Supuestos y evidencia
                                    </span>
                                    <small>
                                        Contexto del análisis
                                    </small>
                                </summary>
                                <div className="context-columns">
                                    <ContextList
                                        title="Supuestos"
                                        values={
                                            selected.assumptions
                                        }
                                    />
                                    <ContextList
                                        title="Evidencia"
                                        values={
                                            selected.evidence
                                        }
                                    />
                                </div>
                            </details>
                        )}

                        <CallGraph
                            graph={selected.callGraph}
                            onNavigate={handleNavigate}
                        />
                    </article>
                )}
            </section>
        </main>
    );
}

/** El generador se carga al usarlo. Devuelve null si no pudo crear el archivo. */
async function createPdf(report, request) {
    try {
        if (report.document.version !== request.documentVersion) {
            throw new Error("El informe cambió antes de generar el PDF.");
        }

        const item = report.functions.find(
            candidate => candidate.id === request.functionId
        );
        const { exportReportPdf } = await import("./pdf/ExportReportPdf.js");

        return await exportReportPdf({
            report,
            item,
            source: request.source,
            product: request.product
        });
    } catch (error) {
        console.error("No se pudo generar el PDF del informe.", error);
        return null;
    }
}

/** Permite partir una firma larga tras «_», «(» y «,», no a media palabra. */
function breakable(text) {
    return text.split(/(?<=[_(,])/u).map((part, index) => (
        <Fragment key={index}>
            {index > 0 && <wbr />}
            {part}
        </Fragment>
    ));
}

function ContextList({ title, values }) {
    if (values.length === 0) return null;

    return (
        <div>
            <h3>{title}</h3>
            <ul>
                {values.map(value => (
                    <li key={value}>{value}</li>
                ))}
            </ul>
        </div>
    );
}
