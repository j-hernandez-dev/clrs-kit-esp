import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createBroker95ProviderExperience } from "./Broker95ProviderExperience.js";
import {
    Broker95LearningLessonAction,
    createBroker95LearningLessonModel
} from "./Broker95LearningLesson.js";
import { formatBroker95LearningCalloutText } from "./Broker95LearningCallout.js";
import { getBroker95LearningToolDescriptor } from "./Broker95LearningTools.js";
import { formatMoney, learningStatusLabel } from "./Broker95PanelDisplay.jsx";
import Broker95LearningFormula from "./Broker95LearningFormula.jsx";

export function LearningLessonShell({
    lesson,
    learningRouteId,
    routeTitle,
    routeLesson,
    section,
    totalLessons,
    state,
    bridge,
    onBack,
    onGoTerminal,
    onDismissNotice,
    onConfigure
}) {
    const lessonTitleRef = useRef(null);
    const providerExperience = createBroker95ProviderExperience(state);
    const operationBusy =
        state.operation.status === "busy";
    const generating =
        operationBusy &&
        state.operation.operation ===
            "learning-contract/obtain";
    const [pendingRequestId, setPendingRequestId] =
        useState(null);
    const requestPending =
        pendingRequestId != null;
    const observedBusy = useRef(false);
    const model = useMemo(
        () => createBroker95LearningLessonModel({
            lesson,
            routeLesson,
            section,
            notice:
                state.learningContractNotice,
            busy:
                generating || requestPending
        }),
        [
            lesson,
            routeLesson,
            section,
            state.learningContractNotice,
            operationBusy,
            requestPending
        ]
    );

    useEffect(
        () => {
            lessonTitleRef.current?.focus({
                preventScroll: true
            });
        },
        [lesson.id]
    );

    useEffect(
        () => {
            if (!requestPending) {
                observedBusy.current = false;
                return;
            }

            if (generating) {
                observedBusy.current = true;
                return;
            }

            if (
                model.contractLinked ||
                model.notice ||
                (
                    observedBusy.current &&
                    !operationBusy
                )
            ) {
                setPendingRequestId(null);
                observedBusy.current = false;
            }
        },
        [
            requestPending,
            generating,
            operationBusy,
            model.contractLinked,
            model.notice,
            pendingRequestId
        ]
    );

    const obtainContract = () => {
        if (model.actionDisabled) {
            return;
        }

        const requestId =
            bridge.obtainLearningContract(
                lesson.id,
                learningRouteId
            );

        if (requestId != null) {
            observedBusy.current = false;
            setPendingRequestId(requestId);
        }
    };

    return (
        <section
            className="broker95-learning-panel broker95-learning-lesson"
            aria-labelledby="broker95-learning-lesson-title"
        >
            <button
                type="button"
                className="broker95-learning-back"
                onClick={onBack}
                aria-label={`Volver a la ruta desde la lección ${lesson.order}`}
            >
                ← Atrás
            </button>

            <header className="broker95-panel-header">
                <div>
                    <span>
                        RUTA DE {routeTitle.toUpperCase()} · SECCIÓN {section.order} · LECCIÓN {lesson.order} DE {totalLessons}
                    </span>
                    <h2
                        id="broker95-learning-lesson-title"
                        ref={lessonTitleRef}
                        tabIndex={-1}
                    >
                        {lesson.title}
                    </h2>
                </div>
                <span className={
                    `broker95-learning-status ${routeLesson.status}`
                }>
                    {learningStatusLabel(
                        routeLesson.status
                    )}
                </span>
            </header>

            <article className="broker95-learning-lesson-summary">
                <h3>OBJETIVO DE APRENDIZAJE</h3>
                <p>{lesson.objective}</p>
                <dl>
                    <div>
                        <dt>Sección</dt>
                        <dd>{section.title}</dd>
                    </div>
                    <div>
                        <dt>Conocimientos disponibles</dt>
                        <dd>
                            {lesson.accumulatedKnowledge.length}
                        </dd>
                    </div>
                    <div>
                        <dt>Paga potencial</dt>
                        <dd>
                            {formatMoney(
                                lesson.baseReward
                            )}
                        </dd>
                    </div>
                    {model.completed && (
                        <div>
                            <dt>Paga obtenida</dt>
                            <dd>
                                {formatMoney(
                                    model.earnedReward
                                )}
                                {model.bestScore != null && (
                                    <small>
                                        mejor nota {model.bestScore}/100
                                    </small>
                                )}
                            </dd>
                        </div>
                    )}
                </dl>
            </article>

            {lesson.problemStatement && (
                <section className="broker95-learning-problem">
                    <header>
                        <span aria-hidden="true">?</span>
                        <div>
                            <small>PROBLEMA ANTES DEL ALGORITMO</small>
                            <h3>Detente y razona</h3>
                        </div>
                    </header>
                    <p>{lesson.problemStatement}</p>
                </section>
            )}

            <div className="broker95-learning-lesson-grid">
                <div className="broker95-learning-content">
                    {lesson.concepts.length > 0 && (
                        <LearningKnowledgeCard
                            title="CONCEPTOS CLAVE"
                            items={lesson.concepts}
                            main
                        />
                    )}
                    <LearningContentSection
                        eyebrow="CONCEPTO"
                        title="Comprender antes de programar"
                        blocks={lesson.explanation}
                    />

                    {lesson.formulas.length > 0 && (
                        <section className="broker95-learning-content-section broker95-learning-formulas">
                            <header>
                                <span>MODELO MATEMÁTICO</span>
                                <h3>Fórmulas para razonar</h3>
                            </header>
                            <div className="broker95-learning-formula-list">
                                {lesson.formulas.map(
                                    formula => (
                                        <Broker95LearningFormula
                                            key={formula.id}
                                            formula={formula}
                                        />
                                    )
                                )}
                            </div>
                        </section>
                    )}

                    <section className="broker95-learning-content-section">
                        <header>
                            <span>REPRESENTACIÓN</span>
                            <h3>Modelos y ejemplos en CLRS</h3>
                        </header>
                        <div className="broker95-learning-examples">
                            {lesson.examples.map(
                                example => (
                                    <LearningExample
                                        key={example.id}
                                        example={example}
                                    />
                                )
                            )}
                        </div>
                    </section>

                    {lesson.comparativeNotes.length > 0 && (
                        <LearningContentSection
                            eyebrow="TRANSFERENCIA"
                            title="Más allá de CLRS"
                            blocks={
                                lesson.comparativeNotes
                            }
                            comparative
                        />
                    )}
                </div>

                <aside className="broker95-learning-sidebar">
                    <LearningKnowledgeCard
                        title="NUEVO EN ESTA LECCIÓN"
                        items={
                            lesson.introducedKnowledge
                        }
                        emphasized
                    />
                    <LearningKnowledgeCard
                        title="CONOCIMIENTOS ACUMULADOS"
                        items={
                            lesson.accumulatedKnowledge
                        }
                        collapsible
                    />

                    {lesson.expectedContract && (
                        <section className="broker95-learning-expected-contract">
                            <span>CONTRATO ESPERADO</span>
                            <h3>Práctica de la lección</h3>
                            <p>{lesson.expectedContract}</p>
                        </section>
                    )}

                    {lesson.recommendedTools.length > 0 && (
                        <LearningToolsCard
                            toolIds={
                                lesson.recommendedTools
                            }
                        />
                    )}

                    <section className="broker95-learning-contract-action">
                        {model.completed && (
                            <strong>
                                LECCIÓN COMPLETADA
                            </strong>
                        )}
                        <span>PRÁCTICA</span>
                        <h3>
                            {model.action ===
                                Broker95LearningLessonAction.REPEAT
                                ? "Reforzar el concepto"
                                : "Aplicar lo aprendido"}
                        </h3>
                        <p id="broker95-learning-practice-description">
                            CIPHER generará un ejercicio sencillo que sólo utilizará los conocimientos disponibles hasta esta lección.
                        </p>
                        {(!providerExperience.configured || providerExperience.tone === "warning") && (
                            <div className="broker95-learning-provider-help">
                                <p>{providerExperience.message}</p>
                                <p>Puedes continuar leyendo esta lección. Para pedir un ejercicio a CIPHER, revisa su configuración.</p>
                                <button type="button" onClick={onConfigure}>CONFIGURAR CIPHER</button>
                            </div>
                        )}
                        {model.contractLinked && (
                            <div className="broker95-learning-contract-linked">
                                <span>
                                    CONTRATO #{model.activeContractId}
                                </span>
                                <code>
                                    ai -read {model.activeContractId}
                                </code>
                                <code>
                                    ai -set {model.activeContractId}
                                </code>
                            </div>
                        )}
                        <button
                            type="button"
                            disabled={
                                model.actionDisabled ||
                                operationBusy ||
                                !providerExperience.configured
                            }
                            aria-busy={
                                generating ||
                                requestPending
                            }
                            aria-describedby="broker95-learning-practice-description"
                            onClick={obtainContract}
                        >
                            {model.actionLabel}
                        </button>
                    </section>
                </aside>
            </div>

            {model.notice && (
                <aside
                    className="broker95-learning-contract-notice"
                    role="status"
                    aria-live="polite"
                    aria-labelledby="broker95-learning-contract-notice-title"
                >
                    <button
                        type="button"
                        className="broker95-learning-notice-close"
                        aria-label="Cerrar notificación de contrato"
                        onClick={onDismissNotice}
                    >
                        ×
                    </button>
                    <span>NUEVO CONTRATO</span>
                    <h3 id="broker95-learning-contract-notice-title">
                        #{model.notice.contractId} · {model.notice.title}
                    </h3>
                    <p>
                        Broker.95 generó un ejercicio basado en esta lección.
                    </p>
                    <dl className="broker95-learning-notice-context">
                        <div>
                            <dt>Ruta</dt>
                            <dd>{model.notice.routeTitle}</dd>
                        </div>
                        <div>
                            <dt>Lección</dt>
                            <dd>
                                {model.notice.lessonOrder} · {model.notice.lessonTitle}
                            </dd>
                        </div>
                    </dl>
                    <span>SIGUIENTE PASO</span>
                    <code>
                        ai -set {model.notice.contractId}
                    </code>
                    <button
                        type="button"
                        onClick={onGoTerminal}
                    >
                        IR A TERMINAL
                    </button>
                </aside>
            )}
        </section>
    );
}

const LearningContentSection = memo(function LearningContentSection({
    eyebrow,
    title,
    blocks,
    comparative = false
}) {
    return (
        <section className={
            `broker95-learning-content-section${comparative ? " comparative" : ""}`
        }>
            <header>
                <span>{eyebrow}</span>
                <h3>{title}</h3>
            </header>
            {blocks.map((block, index) => (
                <LearningContentBlock
                    key={`${block.kind}:${index}`}
                    block={block}
                />
            ))}
        </section>
    );
});

const LearningContentBlock = memo(function LearningContentBlock({ block }) {
    if (block.kind === "paragraph") {
        return <p>{block.text}</p>;
    }

    if (block.kind === "list") {
        return (
            <ul>
                {block.items.map(item => (
                    <li key={item}>{item}</li>
                ))}
            </ul>
        );
    }

    return (
        <aside className="broker95-learning-callout">
            {block.title && (
                <strong>{block.title}</strong>
            )}
            <p>{
                formatBroker95LearningCalloutText(
                    block.text
                )
            }</p>
        </aside>
    );
});

const LearningExample = memo(function LearningExample({ example }) {
    return (
        <article className="broker95-learning-example">
            <header>
                <h4>{example.title ?? "Ejemplo"}</h4>
                <span>
                    {example.language === "clrs"
                        ? "CLRS"
                        : "MODELO"}
                </span>
            </header>
            <pre
                tabIndex={0}
                aria-label={
                    `${example.title ?? "Ejemplo"}, ${example.language === "clrs" ? "código CLRS" : "modelo conceptual"}`
                }
            ><code className={
                example.language === "clrs"
                    ? "language-clrs"
                    : undefined
            }>{example.content}</code></pre>
            {example.explanation && (
                <p>{example.explanation}</p>
            )}
        </article>
    );
});

const LearningKnowledgeCard = memo(function LearningKnowledgeCard({
    title,
    items,
    emphasized = false,
    collapsible = false,
    main = false
}) {
    const content = (
        <ul>
            {items.map(item => (
                <li key={item}>{item}</li>
            ))}
        </ul>
    );

    if (collapsible) {
        return (
            <details className="broker95-learning-knowledge accumulated">
                <summary aria-label={`${title}, ${items.length} elementos`}>
                    {title}
                    <b aria-hidden="true">{items.length}</b>
                </summary>
                {content}
            </details>
        );
    }

    return (
        <section className={
            `broker95-learning-knowledge${emphasized ? " emphasized" : ""}${main ? " main" : ""}`
        }>
            <h3>{title}</h3>
            {content}
        </section>
    );
});

const LearningToolsCard = memo(function LearningToolsCard({
    toolIds
}) {
    const tools = toolIds
        .map(toolId => ({
            id: toolId,
            descriptor:
                getBroker95LearningToolDescriptor(
                    toolId
                )
        }))
        .filter(tool => tool.descriptor != null);

    if (tools.length === 0) {
        return null;
    }

    return (
        <section className="broker95-learning-tools">
            <header>
                <span>SUGERENCIA DE EXPLORACIÓN</span>
                <b>OPCIONAL</b>
            </header>
            <p>
                Analiza primero por tu cuenta. Después puedes usar estas herramientas para contrastar tu razonamiento.
            </p>
            <ul>
                {tools.map(({ id, descriptor }) => (
                    <li key={id}>
                        <strong>{descriptor.name}</strong>
                        <small>{descriptor.purpose}</small>
                    </li>
                ))}
            </ul>
            <em>
                Estas herramientas no son requisitos del contrato ni afectan la evaluación.
            </em>
        </section>
    );
});
