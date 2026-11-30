import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    createBroker95LearningRouteModel,
    scrollBroker95LearningTarget
} from "./Broker95LearningRoute.js";
import {
    createBroker95LearningLessonLabel,
    createBroker95LearningSectionLabel,
    moveBroker95LearningFocus
} from "../accessibility/Broker95LearningAccessibility.js";
import { learningStatusLabel } from "./Broker95PanelDisplay.jsx";

export const LearningRouteShell = memo(function LearningRouteShell({
    catalog,
    route,
    routeTitle,
    initialFocusLessonId,
    onOpenLesson,
    onBack
}) {
    const currentNodeRef = useRef(null);
    const routeEndRef = useRef(null);
    const lessonButtonRefs = useRef(
        new Map()
    );
    const restoredFocus = useRef(false);
    const model = useMemo(
        () => createBroker95LearningRouteModel(
            catalog,
            route
        ),
        [catalog, route]
    );
    const initialRovingLessonId =
        model.openLessonIds.includes(
            initialFocusLessonId
        )
            ? initialFocusLessonId
            : model.currentLessonId;
    const [focusedLessonId, setFocusedLessonId] =
        useState(initialRovingLessonId);
    const scrollToCurrent = useCallback(
        () =>
        scrollBroker95LearningTarget(
            model.routeCompleted
                ? routeEndRef.current
                : currentNodeRef.current,
            { focus: true }
        ),
        [model.routeCompleted]
    );
    const moveFocus = useCallback(
        (event, lessonId) => {
            const nextLessonId =
                moveBroker95LearningFocus(
                    model.openLessonIds,
                    lessonId,
                    event.key
                );

            if (nextLessonId == null) {
                return;
            }

            event.preventDefault();
            setFocusedLessonId(nextLessonId);
            lessonButtonRefs.current
                .get(nextLessonId)
                ?.focus();
        },
        [model.openLessonIds]
    );

    useEffect(
        () => {
            if (
                !model.openLessonIds.includes(
                    focusedLessonId
                )
            ) {
                setFocusedLessonId(
                    model.currentLessonId
                );
            }
        },
        [
            focusedLessonId,
            model.currentLessonId,
            model.openLessonIds
        ]
    );

    useEffect(
        () => {
            if (
                restoredFocus.current ||
                initialFocusLessonId == null
            ) {
                return;
            }

            restoredFocus.current = true;
            const targetLessonId =
                model.openLessonIds.includes(
                    initialFocusLessonId
                )
                    ? initialFocusLessonId
                    : model.currentLessonId;
            const target = lessonButtonRefs
                .current.get(targetLessonId);

            if (target) {
                setFocusedLessonId(
                    targetLessonId
                );
                scrollBroker95LearningTarget(
                    target,
                    { focus: true }
                );
            }
        },
        [
            initialFocusLessonId,
            model.currentLessonId,
            model.openLessonIds
        ]
    );

    return (
        <section
            className="broker95-learning-panel"
            aria-label={`Ruta de ${routeTitle}`}
        >
            <header className="broker95-panel-header">
                <div>
                    <span>
                        RUTA DE {routeTitle.toUpperCase()}
                    </span>
                    <h2>Aprendizaje</h2>
                </div>
                <span className="broker95-learning-count">
                    {route.completedLessons}/{route.totalLessons} · {route.progressPercent}%
                </span>
            </header>

            <button
                type="button"
                className="broker95-learning-network-back"
                onClick={onBack}
            >
                ← RED DE FORMACIÓN
            </button>

            <div className="broker95-learning-progress">
                <div>
                    <span>PROGRESO GLOBAL</span>
                    <strong>
                        {route.completedLessons} de {route.totalLessons} lecciones
                    </strong>
                </div>
                <div
                    role="progressbar"
                    aria-label="Progreso de Aprendizaje"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={
                        route.progressPercent
                    }
                    aria-valuetext={
                        `${route.completedLessons} de ${route.totalLessons} lecciones completadas, ${route.progressPercent} por ciento`
                    }
                >
                    <i style={{
                        width:
                            `${route.progressPercent}%`
                    }} />
                </div>
                <button
                    type="button"
                    onClick={scrollToCurrent}
                    aria-label={
                        model.routeCompleted
                            ? "Ir al final de la ruta completada"
                            : `Ir a la lección actual: ${model.currentLessonId}`
                    }
                >
                    {model.routeCompleted
                        ? "RUTA COMPLETADA"
                        : "IR A MI LECCIÓN"}
                </button>
            </div>

            <div className="broker95-learning-route-viewport">
            <nav
                className="broker95-learning-route"
                aria-label="Ruta curricular de Aprendizaje"
                aria-describedby="broker95-learning-route-help"
            >
                <p
                    id="broker95-learning-route-help"
                    className="broker95-visually-hidden"
                >
                    Usa las flechas para recorrer las lecciones disponibles, Inicio para ir a la primera y Fin para ir a la última. Presiona Entrar para abrir una lección.
                </p>
                <div
                    className="broker95-learning-terminal-node start"
                    aria-label="Inicio de la ruta"
                >
                    <b aria-hidden="true">01</b>
                    <span>INICIO</span>
                </div>

                {model.sections.map(({
                    section,
                    progress,
                    lessons
                }) => (
                        <section
                            key={section.id}
                            className={
                                `broker95-learning-section ${progress.status}`
                            }
                            aria-labelledby={
                                `broker95-learning-${section.id}`
                            }
                            aria-describedby={
                                `broker95-learning-${section.id}-status`
                            }
                        >
                            <span
                                id={
                                    `broker95-learning-${section.id}-status`
                                }
                                className="broker95-visually-hidden"
                            >
                                {createBroker95LearningSectionLabel({
                                    section,
                                    progress
                                })}
                            </span>
                            <header>
                                <b aria-hidden="true">
                                    {String(
                                        section.order
                                    ).padStart(2, "0")}
                                </b>
                                <div>
                                    <span>
                                        SECCIÓN {section.order}
                                    </span>
                                    <h3 id={
                                        `broker95-learning-${section.id}`
                                    }>
                                        {section.title}
                                    </h3>
                                    <p>
                                        {section.description}
                                    </p>
                                </div>
                                <small aria-hidden="true">
                                    {progress.completedLessons}/{progress.totalLessons}
                                </small>
                            </header>
                            <ol>
                                {lessons.map(({
                                    lesson,
                                    progress: routeLesson,
                                    side,
                                    current
                                }) => {
                                        const locked =
                                            routeLesson
                                                ?.canOpen !== true;

                                        return (
                                            <li
                                                key={lesson.id}
                                                className={
                                                    `broker95-learning-node-row ${side} ${routeLesson.status}`
                                                }
                                                data-learning-node={
                                                    lesson.id
                                                }
                                            >
                                                <button
                                                    ref={element => {
                                                        if (element) {
                                                            lessonButtonRefs
                                                                .current
                                                                .set(
                                                                    lesson.id,
                                                                    element
                                                                );
                                                        } else {
                                                            lessonButtonRefs
                                                                .current
                                                                .delete(
                                                                    lesson.id
                                                                );
                                                        }

                                                        if (
                                                            current &&
                                                            !model.routeCompleted
                                                        ) {
                                                            currentNodeRef.current =
                                                                element;
                                                        }
                                                    }}
                                                    type="button"
                                                    className={
                                                        routeLesson?.status ??
                                                        "locked"
                                                    }
                                                    disabled={locked}
                                                    tabIndex={
                                                        !locked &&
                                                        focusedLessonId ===
                                                            lesson.id
                                                            ? 0
                                                            : -1
                                                    }
                                                    aria-label={
                                                        createBroker95LearningLessonLabel({
                                                            lesson,
                                                            progress:
                                                                routeLesson,
                                                            section,
                                                            totalLessons:
                                                                model.totalLessons
                                                        })
                                                    }
                                                    aria-current={
                                                        current &&
                                                            !model.routeCompleted
                                                            ? "step"
                                                            : undefined
                                                    }
                                                    onClick={() =>
                                                        onOpenLesson(
                                                            lesson.id
                                                        )
                                                    }
                                                    onFocus={() =>
                                                        setFocusedLessonId(
                                                            lesson.id
                                                        )
                                                    }
                                                    onKeyDown={event =>
                                                        moveFocus(
                                                            event,
                                                            lesson.id
                                                        )
                                                    }
                                                >
                                                    <b aria-hidden="true">
                                                        {routeLesson.completed
                                                            ? "✓"
                                                            : routeLesson.status === "locked"
                                                                ? "×"
                                                                : String(lesson.order).padStart(2, "0")}
                                                    </b>
                                                    <span>
                                                        <em>
                                                            LECCIÓN {String(lesson.order).padStart(2, "0")}
                                                        </em>
                                                        <strong>
                                                            {lesson.title}
                                                        </strong>
                                                        <small>
                                                            {learningStatusLabel(
                                                                routeLesson?.status
                                                            )}
                                                        </small>
                                                    </span>
                                                </button>
                                            </li>
                                        );
                                    }
                                )}
                            </ol>
                        </section>
                ))}

                <div
                    ref={routeEndRef}
                    className={
                        `broker95-learning-terminal-node finish ${model.routeCompleted ? "completed" : "locked"}`
                    }
                    aria-label={
                        model.routeCompleted
                            ? "Fin de la ruta completada"
                            : "Fin de la ruta bloqueado"
                    }
                    tabIndex={-1}
                >
                    <b aria-hidden="true">
                        {model.routeCompleted ? "✓" : "×"}
                    </b>
                    <span>FIN</span>
                </div>
            </nav>
            </div>
        </section>
    );
});
