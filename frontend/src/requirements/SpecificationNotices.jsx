import Icon from "../icons/Icon.jsx";

/** Lo que impide mostrar la especificación o conviene corregir en ella, sin filtrar. */
export default function SpecificationNotices({ specification, onOpen }) {
    const { conflicts, warnings, requirements, isPartial, unreadable, isDeclared } = specification;

    if (conflicts.length > 0) {
        return (
            <section className="specification-notice error" role="alert">
                <h2>Hay más de un proyecto en la misma carpeta</h2>
                <p>No se sabe a cuál pertenece cada requisito. Deja un solo «@proyecto» en la carpeta.</p>
                <ul>
                    {conflicts.map(({ title, target, ...place }) => (
                        <Notice key={target} text={title ?? "Proyecto sin título"} {...place} onOpen={() => onOpen(target)} />
                    ))}
                </ul>
            </section>
        );
    }

    return (
        <>
            {isPartial && (
                <p className="specification-notice">
                    La carpeta del proyecto tiene demasiadas subcarpetas: pueden faltar requisitos de las más profundas.
                </p>
            )}

            {unreadable.length > 0 && (
                <p className="specification-notice">No se pudieron leer estos archivos: {unreadable.join(", ")}.</p>
            )}

            {requirements.length === 0 && (
                <section className="specification-notice">
                    <h2>No hay requisitos</h2>
                    <p>
                        Declara uno en un comentario de bloque con «@id», «@requisito» y «@descripcion». El fragmento
                        «requisito» lo escribe por ti.
                    </p>
                    {!isDeclared && (
                        <p>
                            Sólo se revisó este archivo y los que incluye. Con «@proyecto» se revisa toda la carpeta.
                        </p>
                    )}
                </section>
            )}

            {warnings.length > 0 && (
                <details className="specification-notice warnings">
                    <summary>
                        <Icon name="chevron-right" />
                        {warnings.length === 1 ? "1 aviso por revisar" : `${warnings.length} avisos por revisar`}
                    </summary>
                    <ul>
                        {warnings.map(({ message, target, fileName, line }) => (
                            <Notice key={target} text={message} fileName={fileName} line={line} onOpen={() => onOpen(target)} />
                        ))}
                    </ul>
                </details>
            )}
        </>
    );
}

function Notice({ text, fileName, line, onOpen }) {
    return (
        <li>
            <span>{text}</span>
            <button type="button" className="report-link" onClick={onOpen}>{fileName}, línea {line}</button>
        </li>
    );
}
