import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

import { filterSpecification, NO_FILTERS } from "../../../src/api/shared/requirements.js";
import SidebarToggle from "../controls/SidebarToggle.jsx";
import RequirementFilters from "./RequirementFilters.jsx";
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
    // Los filtros duran lo que la ventana y son de un proyecto: otro empieza sin ellos.
    const [filtered, setFiltered] = useState({ project: null, filters: NO_FILTERS });
    const specification = message?.specification ?? null;
    const requirements = specification?.requirements ?? [];
    const filters = filtered.project === message?.project ? filtered.filters : NO_FILTERS;
    const selection = specification && filterSpecification(specification, filters);
    const shown = selection?.requirements ?? [];
    const { containerRef, currentKey, showSection, showStart } = useCurrentSection(shown.map(({ key }) => key));

    useEffect(() => requirementsBridge.connect(received =>
        received.type === "export-pdf" ? setPdfRequest(received) : setMessage(received)), []);

    useEffect(() => {
        if (pdfRequest != null) {
            void createPdf(filterSpecification(specification, pdfRequest.filters), pdfRequest).then(pdf => {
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

    const changeFilters = next => {
        flushSync(() => setFiltered({ project: message.project, filters: next }));

        // Si la ficha que se leía ya no está, se empieza por la primera.
        if (!filterSpecification(specification, next).requirements.some(({ key }) => key === currentKey)) {
            showStart();
        }
    };
    /** Una dependencia puede estar oculta por los filtros: se quitan para mostrarla. */
    const showRequirement = key => {
        if (!shown.some(requirement => requirement.key === key)) {
            flushSync(() => setFiltered({ project: message.project, filters: NO_FILTERS }));
        }

        showSection(key, { focus: true });
    };
    const openTarget = target => requirementsBridge.openTarget(target);
    // La primera declaración de cada identificador, para enlazar las dependencias.
    const keys = new Map(requirements.map(({ id, key }) => [id, key]).reverse());
    const exportTitle = selection.filtering == null ? "Exportar la especificación" : "Exportar los requisitos filtrados";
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

                    <RequirementList requirements={shown} currentKey={currentKey} onSelect={showSection}>
                        <RequirementFilters
                            requirements={requirements}
                            shownCount={shown.length}
                            filters={filters}
                            onChange={changeFilters}
                        />
                    </RequirementList>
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
                            <p>{describeContents(selection)}</p>
                        </div>
                        {hasList && (
                            <div className="specification-actions">
                                <button
                                    type="button"
                                    className="ui-button ui-button-secondary"
                                    title={`${exportTitle} como Markdown`}
                                    disabled={shown.length === 0}
                                    onClick={() => requirementsBridge.requestMarkdown(filters)}
                                >
                                    MD
                                </button>
                                <button
                                    type="button"
                                    className="ui-button ui-button-secondary"
                                    title={`${exportTitle} como PDF`}
                                    disabled={pdfRequest != null || shown.length === 0}
                                    onClick={() => requirementsBridge.requestPdf(filters)}
                                >
                                    PDF
                                </button>
                            </div>
                        )}
                    </header>

                    <SpecificationNotices specification={specification} onOpen={openTarget} />

                    {hasList && shown.length === 0 && (
                        <section className="specification-notice" role="status">
                            <h2>Ningún requisito cumple los filtros</h2>
                            <button
                                type="button"
                                className="ui-button ui-button-secondary"
                                onClick={() => changeFilters(NO_FILTERS)}
                            >
                                Limpiar filtros
                            </button>
                        </section>
                    )}

                    {shown.map(requirement => (
                        <RequirementSheet
                            key={requirement.key}
                            requirement={requirement}
                            keys={keys}
                            onShow={showRequirement}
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
