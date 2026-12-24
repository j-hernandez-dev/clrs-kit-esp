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
import { matchesSearch } from "../../../src/api/shared/text.js";
import DocumentSidebar from "../controls/DocumentSidebar.jsx";
import SidebarToggle from "../controls/SidebarToggle.jsx";
import { ErrorState, LoadingState } from "../controls/ViewState.jsx";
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
    const [search, setSearch] = useState("");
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

    if (error) {
        return <ErrorState view="complexity-report" messages={[error]} />;
    }

    if (!report) {
        return <LoadingState view="complexity-report" />;
    }

    if (report.functions.length === 0) {
        return <NoFunctions fileName={report.document.fileName} />;
    }

    return (
        <main
            className={isSidebarOpen
                ? "report-app"
                : "report-app sidebar-closed"}
        >
            <DocumentSidebar
                id={SIDEBAR_ID}
                isOpen={isSidebarOpen}
                mark="O"
                title="Análisis"
                subtitle="Complejidad algorítmica"
                listName="Funciones"
                search={{
                    value: search,
                    placeholder: "Buscar función…",
                    title: "Buscar en el nombre, los parámetros y el archivo",
                    onChange: setSearch
                }}
                items={report.functions
                    .filter(({ signature, file }) => matchesSearch(`${signature} ${file ?? ""}`, search))
                    .map(describeFunction)}
                currentKey={selected.id}
                onSelect={handleSelect}
                footer={(
                    <div className="document-version">
                        <span title={report.document.fileName}>
                            {report.document.fileName}
                        </span>
                        <small>
                            Versión {report.document.version ?? "—"}
                        </small>
                    </div>
                )}
            />

            <section className="report-workspace">
                <SidebarToggle
                    sidebarId={SIDEBAR_ID}
                    listName="la lista de funciones"
                    isOpen={isSidebarOpen}
                    onToggle={() =>
                        setSidebarOpen(!isSidebarOpen)
                    }
                />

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
            </section>
        </main>
    );
}

/** Una función en la lista del panel lateral. */
function describeFunction({ id, name, signature, status, file }) {
    return {
        key: id,
        name,
        title: file ? `${signature} — ${file}` : signature,
        detail: (
            <span className="report-item-detail">
                <i className={status}>{statusLabel(status)}</i>
                {file && <small className="report-item-file">{file}</small>}
            </span>
        )
    };
}

/** Un programa correcto en el que todavía no hay nada que analizar. */
function NoFunctions({ fileName }) {
    return (
        <main className="report-app without-sidebar">
            <section className="report-workspace">
                <article className="report-document narrow">
                    <header className="document-header">
                        <div>
                            <span className="eyebrow">Análisis de complejidad</span>
                            <h1>{fileName}</h1>
                            <p>0 funciones</p>
                        </div>
                    </header>
                    <section className="document-notice">
                        <h2>No hay funciones para analizar</h2>
                        <p>
                            El análisis se hace por función. Declara una, por ejemplo «Principal()», y escribe sus
                            instrucciones debajo, con sangría: aparecerá aquí al escribirla.
                        </p>
                        <p>También se analizan las funciones de los archivos que incluya el programa.</p>
                    </section>
                </article>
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
