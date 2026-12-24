import { formatLocation } from "../../../src/api/shared/diagnostics.js";
import Icon from "../icons/Icon.jsx";

/** Una carga breve no llega a mostrar la pantalla. */
const LOADING_DELAY = 200;

/** Lo propio de cada vista en las pantallas de carga y de error, que son iguales en todas. */
const VIEWS = Object.freeze({
    diagram: Object.freeze({
        icon: "flowchart", name: "el diagrama de flujo", loading: "Cargando el diagrama de flujo…"
    }),
    "complexity-report": Object.freeze({
        icon: "growth-chart", name: "el análisis de complejidad", loading: "Cargando el análisis de complejidad…"
    }),
    requirements: Object.freeze({
        icon: "requirements-list", name: "la especificación de requisitos", loading: "Cargando la especificación de requisitos…"
    })
});

const sourceName = sourceId => sourceId.split(/[\\/]/u).at(-1);

/** Ocupa la vista hasta que hay algo que mostrar, con el progreso como en el editor. */
export function LoadingState({ view }) {
    const { icon, loading } = VIEWS[view];

    return (
        <section
            className="view-state view-loading"
            role="status"
            // La cuenta empieza al abrirse la vista, no con cada pantalla que la continúa.
            style={{ animationDelay: `${Math.max(0, LOADING_DELAY - performance.now())}ms` }}
        >
            <Icon name={icon} size={40} />
            <h1>{loading}</h1>
            <span className="view-progress" aria-hidden="true" />
        </section>
    );
}

/**
 * Ocupa la vista cuando no puede mostrar su contenido.
 *
 * @param {{
 *   view: keyof typeof VIEWS, title?: string, messages: readonly { message: string, location?: object|null }[],
 *   children?: any
 * }} props
 *   `children` son las acciones o la ayuda que siguen a los mensajes.
 */
export function ErrorState({ view, title = `No se pudo abrir ${VIEWS[view].name}`, messages, children = null }) {
    const isInCode = messages.some(({ location }) => location?.startLine != null);

    return (
        <section className="view-state view-error" role="alert">
            <Icon name="circle-alert" size={40} />
            <h1>{title}</h1>
            {messages.map(({ message, location }, index) => (
                <p key={index}>
                    {message}
                    {location?.startLine != null && <small>{formatLocation(location, { sourceName })}</small>}
                </p>
            ))}
            {isInCode && <p className="view-state-hint">Se mostrará aquí en cuanto corrijas el código.</p>}
            {children}
        </section>
    );
}
