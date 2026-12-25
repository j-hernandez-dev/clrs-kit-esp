import Select from "../controls/Select.jsx";
import { useHeightVariable } from "../hooks/useHeightVariable.js";
import { describeExecutionStep } from "../execution/ExecutionTraceState.js";
import { getDiagramPlaybackNavigation } from "../execution/DiagramPlaybackNavigation.js";
import { createTestOptions, describeTestStatus, getSelectedTest } from "../execution/DiagramTests.js";

const STATUS_LABELS = Object.freeze({
    idle: "Sin ejecución",
    running: "Ejecutando",
    correct: "Correcto",
    error: "Error",
    cancelled: "Interrumpido"
});

/**
 * `tests` son las pruebas del archivo, o null si es un programa: entonces la
 * barra es de la prueba elegida y tiene una lista para cambiar a otra.
 */
export default function ExecutionToolbar({
    trace,
    tests = null,
    onSelectTest,
    onRunCode,
    onStopCode,
    stepIndex,
    stepNode,
    isPlaying,
    speed,
    onSpeedChange,
    onFirst,
    onPrevious,
    onTogglePlay,
    onNext,
    onLatest
}) {
    const toolbarRef = useHeightVariable("--diagram-execution-height");
    const navigation = getDiagramPlaybackNavigation(
        trace.steps.length,
        stepIndex
    );
    const {
        stepCount,
        displayedStep,
        hasSteps,
        canGoBackward,
        canGoForward
    } = navigation;
    const test = getSelectedTest(tests);
    const isRunning =
        tests?.isRunning ??
        trace.status === "running";
    const status = isRunning ? "running" : trace.status;
    const statusLabel = isRunning || test == null || test.status === "idle"
        ? STATUS_LABELS[status] ?? status
        : describeTestStatus(test);
    const showsLatestStep =
        stepIndex === trace.steps.length - 1;
    const describedStep =
        showsLatestStep &&
        trace.presentationState
            ? trace.presentationState
            : trace.steps[stepIndex];
    // Al final de una prueba que no pasó interesa el motivo, y no su última instrucción.
    const stepDescription = (showsLatestStep && test?.message) || describeExecutionStep(describedStep, stepNode);
    const executionAction =
        isRunning ? onStopCode : onRunCode;
    const executionLabel =
        isRunning
            ? "Detener ejecución de código CLRS"
            : "Ejecutar código CLRS";

    return (
        <div
            ref={toolbarRef}
            className={
                "diagram-execution-toolbar " +
                `execution-status-${status}`
            }
            aria-label="Controles de la ejecución"
        >
            <div className="execution-toolbar-controls">
                <span className="execution-status">
                    <span
                        className="execution-status-dot"
                        aria-hidden="true"
                    />
                    {statusLabel}
                </span>

                <button
                    className={
                        "execution-button " +
                        "execution-run-code-button"
                    }
                    type="button"
                    disabled={
                        !executionAction
                    }
                    aria-label={executionLabel}
                    title={executionLabel}
                    onClick={executionAction}
                >
                    {isRunning ? "■" : "▷"}
                </button>

                {test != null && (
                    <Select
                        className="execution-test-select"
                        value={test.id}
                        options={createTestOptions(tests.tests)}
                        aria-label="Prueba que se reproduce"
                        title={`Prueba que se reproduce: ${test.label}`}
                        onChange={onSelectTest}
                    />
                )}

                <span
                    className="execution-counter"
                    aria-live="polite"
                    title={
                        trace.truncated
                            ? `Traza limitada a ${trace.maxSteps} pasos`
                            : undefined
                    }
                >
                    Paso {displayedStep}/{stepCount}
                    {trace.truncated ? " · limitada" : ""}
                </span>

                <PlaybackActions
                    hasSteps={hasSteps}
                    canGoBackward={canGoBackward}
                    canGoForward={canGoForward}
                    isPlaying={isPlaying}
                    onFirst={onFirst}
                    onPrevious={onPrevious}
                    onTogglePlay={onTogglePlay}
                    onNext={onNext}
                    onLatest={onLatest}
                />

                <select
                    className="ui-select"
                    value={speed}
                    aria-label="Velocidad de reproducción"
                    title="Velocidad de reproducción"
                    onChange={event =>
                        onSpeedChange(
                            Number(
                                event.target.value
                            )
                        )
                    }
                >
                    <option value={5000}>0.1×</option>
                    <option value={900}>0.5×</option>
                    <option value={500}>1×</option>
                    <option value={250}>2×</option>
                </select>
            </div>

            {stepDescription && (
                <span className="execution-flow-description" role="status" title={describedStep?.sourceName ?? stepDescription}>
                    {stepDescription}
                </span>
            )}
        </div>
    );
}

function PlaybackActions({
    hasSteps,
    canGoBackward,
    canGoForward,
    isPlaying,
    onFirst,
    onPrevious,
    onTogglePlay,
    onNext,
    onLatest
}) {
    return (
        <div className="execution-actions">
            <button
                className="execution-button"
                type="button"
                disabled={!canGoBackward}
                aria-label="Primer paso"
                title="Ir al inicio"
                onClick={onFirst}
            >
                |←
            </button>
            <button
                className="execution-button"
                type="button"
                disabled={!canGoBackward}
                aria-label="Paso anterior"
                title="Paso anterior"
                onClick={onPrevious}
            >
                ←
            </button>
            <button
                className="execution-button execution-play-button"
                type="button"
                disabled={!hasSteps}
                aria-label={
                    isPlaying
                        ? "Pausar ejecución"
                        : "Reproducir ejecución"
                }
                title={
                    isPlaying
                        ? "Pausar"
                        : "Reproducir"
                }
                onClick={onTogglePlay}
            >
                {isPlaying ? "Ⅱ" : "▶"}
            </button>
            <button
                className="execution-button"
                type="button"
                disabled={!canGoForward}
                aria-label="Paso siguiente"
                title="Paso siguiente"
                onClick={onNext}
            >
                →
            </button>
            <button
                className="execution-button"
                type="button"
                disabled={!canGoForward}
                aria-label="Último paso"
                title="Seguir la ejecución en vivo"
                onClick={onLatest}
            >
                →|
            </button>
        </div>
    );
}
