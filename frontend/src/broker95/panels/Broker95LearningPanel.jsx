import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Broker95Panel } from "../Broker95ViewStore.js";
import { Broker95LearningScreen } from "./Broker95LearningNavigation.js";
import {
    createBroker95LearningRouteSelectorModel,
    moveBroker95LearningRouteFocus
} from "./Broker95LearningRouteSelector.js";
import { EmptyPanel } from "./Broker95PanelDisplay.jsx";
import { LearningRouteShell } from "./Broker95LearningRouteView.jsx";
import { LearningLessonShell } from "./Broker95LearningLessonView.jsx";

export function LearningPanel({
    state,
    store,
    bridge
}) {
    const returnFocusLessonId = useRef(null);
    const openLesson = useCallback(
        lessonId => {
            if (
                store.openLearningLesson(
                    lessonId
                )
            ) {
                returnFocusLessonId.current =
                    lessonId;
            }
        },
        [store]
    );
    const showRoute = useCallback(
        () => store.showLearningRoute(),
        [store]
    );
    const showNetwork = useCallback(
        () => store.showLearningNetwork(),
        [store]
    );
    const openRoute = useCallback(
        routeId => store.openLearningRoute(routeId),
        [store]
    );
    const goToTerminal = useCallback(
        () => store.setActivePanel(
            Broker95Panel.TERMINAL
        ),
        [store]
    );
    const dismissNotice = useCallback(
        () => store
            .dismissLearningContractNotice(),
        [store]
    );
    const navigation =
        state.learningNavigation;
    const routeId = navigation.routeId;
    const learning = state.gameState?.learning;
    const catalog = learning
        ?.catalogs?.[routeId];
    const route = learning
        ?.progress?.[routeId];
    const routeSummary = learning?.routes?.find(
        item => item.routeId === routeId
    );

    if (!learning?.routes?.length) {
        return (
            <EmptyPanel
                eyebrow="RED DE FORMACIÓN"
                title="Sincronizando rutas"
                text="El Host está preparando el estado educativo persistente."
            />
        );
    }

    if (
        navigation.screen ===
        Broker95LearningScreen.NETWORK
    ) {
        return (
            <LearningRouteSelector
                learning={learning}
                selectedRouteId={routeId}
                onOpenRoute={openRoute}
            />
        );
    }

    if (!catalog || !route) {
        return (
            <EmptyPanel
                eyebrow="RUTA DE APRENDIZAJE"
                title="Ruta no disponible"
                text="Regresa a la Red de Formación para seleccionar una ruta disponible."
            />
        );
    }

    if (
        navigation.screen ===
        Broker95LearningScreen.LESSON
    ) {
        const lesson = catalog.lessons.find(
            item =>
                item.id ===
                navigation.lessonId
        );
        const routeLesson = route.lessons.find(
            item =>
                item.lessonId ===
                navigation.lessonId
        );
        const section = catalog.sections.find(
            item =>
                item.id === lesson?.sectionId
        );

        if (lesson && routeLesson && section) {
            return (
                <LearningLessonShell
                    onConfigure={() => store.setActivePanel(Broker95Panel.SETTINGS)}
                    lesson={lesson}
                    learningRouteId={routeId}
                    routeTitle={
                        routeSummary?.title ??
                        "Programación"
                    }
                    routeLesson={routeLesson}
                    section={section}
                    totalLessons={
                        catalog.lessonCount
                    }
                    state={state}
                    bridge={bridge}
                    onBack={showRoute}
                    onGoTerminal={goToTerminal}
                    onDismissNotice={
                        dismissNotice
                    }
                />
            );
        }
    }

    return (
        <LearningRouteShell
            catalog={catalog}
            route={route}
            routeTitle={
                routeSummary?.title ??
                "Programaci\u00f3n"
            }
            initialFocusLessonId={
                returnFocusLessonId.current
            }
            onOpenLesson={openLesson}
            onBack={showNetwork}
        />
    );
}

const LearningRouteSelector = memo(
    function LearningRouteSelector({
        learning,
        selectedRouteId,
        onOpenRoute
    }) {
        const model = useMemo(
            () =>
                createBroker95LearningRouteSelectorModel(
                    learning
                ),
            [learning]
        );
        const routeButtonRefs = useRef(new Map());
        const initialRouteId = model.routes.some(
            route => route.routeId === selectedRouteId
        )
            ? selectedRouteId
            : model.routes[0]?.routeId;
        const [focusedRouteId, setFocusedRouteId] =
            useState(initialRouteId);
        const [announcement, setAnnouncement] =
            useState("");
        const routeIds = useMemo(
            () => model.routes.map(
                route => route.routeId
            ),
            [model.routes]
        );
        const moveFocus = useCallback(
            (event, routeId) => {
                const nextRouteId =
                    moveBroker95LearningRouteFocus(
                        routeIds,
                        routeId,
                        event.key
                    );

                if (nextRouteId == null) {
                    return;
                }

                event.preventDefault();
                setFocusedRouteId(nextRouteId);
                routeButtonRefs.current
                    .get(nextRouteId)
                    ?.focus();
            },
            [routeIds]
        );

        useEffect(() => {
            if (!routeIds.includes(focusedRouteId)) {
                setFocusedRouteId(routeIds[0]);
            }
        }, [focusedRouteId, routeIds]);

        return (
            <section
                className="broker95-learning-network"
                aria-labelledby="broker95-learning-network-title"
            >
                <header className="broker95-panel-header">
                    <div>
                        <span>RED DE FORMACIÓN</span>
                        <h2 id="broker95-learning-network-title">
                            Aprendizaje
                        </h2>
                    </div>
                    <span className="broker95-learning-count">
                        {model.completedRoutes}/{model.totalRoutes} RUTAS
                    </span>
                </header>

                <div className="broker95-learning-network-intro">
                    <span>SECUENCIA FORMATIVA</span>
                    <h3>
                        Programar primero. Diseñar algoritmos después.
                    </h3>
                    <p>
                        Cada ruta conserva su propio avance. Completa Programación para habilitar Algoritmia.
                    </p>
                </div>

                <nav
                    className="broker95-learning-route-selector"
                    aria-label="Rutas de aprendizaje"
                    aria-describedby="broker95-learning-route-selector-help"
                >
                    <p
                        id="broker95-learning-route-selector-help"
                        className="broker95-visually-hidden"
                    >
                        Usa las flechas para recorrer las rutas, Inicio y Fin para ir a los extremos, y Entrar para abrir una ruta disponible.
                    </p>

                    {model.routes.map((route, index) => (
                        <article
                            key={route.routeId}
                            className={`broker95-learning-route-card ${route.status}`}
                        >
                            <button
                                ref={element => {
                                    if (element) {
                                        routeButtonRefs.current.set(
                                            route.routeId,
                                            element
                                        );
                                    } else {
                                        routeButtonRefs.current.delete(
                                            route.routeId
                                        );
                                    }
                                }}
                                type="button"
                                tabIndex={
                                    focusedRouteId === route.routeId
                                        ? 0
                                        : -1
                                }
                                aria-disabled={!route.canOpen}
                                aria-label={route.accessibleLabel}
                                onFocus={() => {
                                    setFocusedRouteId(route.routeId);
                                    setAnnouncement(
                                        route.accessibleLabel
                                    );
                                }}
                                onKeyDown={event => {
                                    moveFocus(event, route.routeId);

                                    if (
                                        !route.canOpen &&
                                        ["Enter", " "].includes(
                                            event.key
                                        )
                                    ) {
                                        event.preventDefault();
                                    }
                                }}
                                onClick={() => {
                                    if (route.canOpen) {
                                        onOpenRoute(route.routeId);
                                    } else {
                                        setAnnouncement(
                                            route.accessibleLabel
                                        );
                                    }
                                }}
                            >
                                <span className="broker95-learning-route-index">
                                    0{index + 1}
                                </span>
                                <span className="broker95-learning-route-card-copy">
                                    <small>{route.statusLabel}</small>
                                    <strong>{route.title}</strong>
                                    <span>{route.requirement}</span>
                                </span>
                                <span
                                    className="broker95-learning-route-status-icon"
                                    aria-hidden="true"
                                >
                                    {route.status === "completed"
                                        ? "✓"
                                        : route.status === "locked"
                                            ? "×"
                                            : "›"}
                                </span>
                            </button>

                            <div className="broker95-learning-route-card-progress">
                                <div>
                                    <span>PROGRESO</span>
                                    <strong>
                                        {route.totalLessons > 0
                                            ? `${route.completedLessons}/${route.totalLessons}`
                                            : "—"}
                                    </strong>
                                </div>
                                <div
                                    role="progressbar"
                                    aria-label={`Progreso de ${route.title}`}
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-valuenow={route.progressPercent}
                                    aria-valuetext={
                                        route.totalLessons > 0
                                            ? `${route.completedLessons} de ${route.totalLessons} lecciones completadas, ${route.progressPercent} por ciento`
                                            : "Ruta bloqueada, sin lecciones disponibles"
                                    }
                                >
                                    <i style={{
                                        width: `${route.progressPercent}%`
                                    }} />
                                </div>
                            </div>
                        </article>
                    ))}
                </nav>

                <p
                    className="broker95-visually-hidden"
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                >
                    {announcement}
                </p>
            </section>
        );
    }
);
