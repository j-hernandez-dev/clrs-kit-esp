import { useEffect, useState } from "react";

import SidebarToggle from "../controls/SidebarToggle.jsx";
import RequirementList from "./RequirementList.jsx";
import { requirementsBridge } from "./RequirementsBridge.js";
import RequirementSheet from "./RequirementSheet.jsx";
import SpecificationNotices from "./SpecificationNotices.jsx";
import { describeContents, ERROR_REASONS } from "./SpecificationText.js";
import { useCurrentSection } from "./useCurrentSection.js";
import "../document-view.css";
import "./requirements.css";

const SIDEBAR_ID = "requirements-sidebar";

export default function RequirementsApp() {
    const [message, setMessage] = useState(null);
    const [pdfRequest, setPdfRequest] = useState(null);
    const [isSidebarOpen, setSidebarOpen] = useState(true);
    const specification = message?.specification ?? null;
    const requirements = specification?.requirements ?? [];
    const { containerRef, currentKey, showSection } = useCurrentSection(requirements.map(({ key }) => key));

    useEffect(() => requirementsBridge.connect(received =>
        received.type === "export-pdf" ? setPdfRequest(received) : setMessage(received)), []);

    useEffect(() => {
        if (pdfRequest != null) {
            void createPdf(specification, pdfRequest).then(pdf => {
                requirementsBridge.answerPdf(pdfRequest, pdf);
                setPdfRequest(current => current === pdfRequest ? null : current);
            });
        }
        // Se exporta lo que se veía al pedirlo, aunque se actualice mientras tanto.
    }, [pdfRequest]);

    if (message == null) {
        return (
            <main className="report-state" role="status">
                <span className="report-spinner" />
                <p>Reuniendo los requisitos…</p>
            </main>
        );
    }

    if (specification == null) {
        return (
            <main className="report-state" role="alert">
                <span className="state-icon">!</span>
                <h1>La especificación no está disponible</h1>
                <p>{ERROR_REASONS[message.reason]}</p>
            </main>
        );
    }

    const openTarget = target => requirementsBridge.openTarget(target);
    // La primera declaración de cada identificador, para enlazar las dependencias.
    const keys = new Map(requirements.map(({ id, key }) => [id, key]).reverse());
    const hasList = requirements.length > 0;
    const layout = !hasList ? "without-sidebar" : isSidebarOpen ? "" : "sidebar-closed";

    return (
        <main className={`report-app requirements ${layout}`}>
            {hasList && (
                <aside id={SIDEBAR_ID} className="report-sidebar" hidden={!isSidebarOpen}>
                    <div className="report-brand">
                        <span className="brand-mark">R</span>
                        <div>
                            <strong>Especificación</strong>
                            <small>Requisitos de software</small>
                        </div>
                    </div>

                    <RequirementList requirements={requirements} currentKey={currentKey} onSelect={showSection} />
                </aside>
            )}

            <section
                className="report-workspace"
                ref={containerRef}
                role="region"
                aria-label="Especificación de requisitos"
                tabIndex={0}
            >
                {hasList && (
                    <SidebarToggle
                        sidebarId={SIDEBAR_ID}
                        listName="la lista de requisitos"
                        isOpen={isSidebarOpen}
                        onToggle={() => setSidebarOpen(!isSidebarOpen)}
                    />
                )}

                <article className="report-document specification">
                    <header className="specification-header">
                        <div>
                            <span className="eyebrow">Especificación de requisitos</span>
                            <h1>{specification.title}</h1>
                            <p>{describeContents(specification)}</p>
                        </div>
                        {hasList && (
                            <div className="specification-actions">
                                <button
                                    type="button"
                                    className="ui-button ui-button-secondary"
                                    title="Exportar la especificación como Markdown"
                                    onClick={() => requirementsBridge.requestMarkdown()}
                                >
                                    MD
                                </button>
                                <button
                                    type="button"
                                    className="ui-button ui-button-secondary"
                                    title="Exportar la especificación como PDF"
                                    disabled={pdfRequest != null}
                                    onClick={() => requirementsBridge.requestPdf()}
                                >
                                    PDF
                                </button>
                            </div>
                        )}
                    </header>

                    <SpecificationNotices specification={specification} onOpen={openTarget} />

                    {requirements.map(requirement => (
                        <RequirementSheet
                            key={requirement.key}
                            requirement={requirement}
                            keys={keys}
                            onShow={key => showSection(key, { focus: true })}
                            onOpen={openTarget}
                        />
                    ))}
                </article>
            </section>
        </main>
    );
}

/** El generador se carga al usarlo. Devuelve null si no pudo crear el archivo. */
async function createPdf(specification, { product }) {
    try {
        const { exportSpecificationPdf } = await import("./pdf/ExportSpecificationPdf.js");

        return await exportSpecificationPdf({ specification, product });
    } catch (error) {
        console.error("No se pudo generar el PDF de la especificación.", error);
        return null;
    }
}
