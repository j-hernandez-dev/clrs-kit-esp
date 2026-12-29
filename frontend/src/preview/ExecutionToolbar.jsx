import Select from "../controls/Select.jsx";
import Icon from "../icons/Icon.jsx";
import { useHeightVariable } from "../hooks/useHeightVariable.js";
import { describeExecutionStep, describeTraceLimit, formatStepCount } from "../execution/ExecutionTraceState.js";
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
    const limit = describeTraceLimit({ ...trace, status });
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
            {/* Ejecutar el programa, recorrer sus pasos y dónde se está. */}
            <div className="execution-toolbar-controls">
                <div className="execution-group">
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
                        <Icon name={isRunning ? "stop" : "run"} />
                    </button>

                    <span className="execution-status">
                        <span
                            className="execution-status-dot"
                            aria-hidden="true"
                        />
                        {statusLabel}
                    </span>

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
                </div>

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

                <div className="execution-group">
                    <span className="execution-counter" aria-live="polite">
                        Paso {formatStepCount(displayedStep)}/{formatStepCount(stepCount)}
                    </span>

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
            </div>

            {stepDescription && (
                <span className="execution-flow-description" role="status" title={describedStep?.sourceName ?? stepDescription}>
                    {stepDescription}
                </span>
            )}

            {limit && (
                <span
                    className="execution-limit"
                    title="Al entrar en una función o volver de ella, el contador puede unir dos pasos en uno. Por eso su total puede ser menor."
                >
                    <Icon name="circle-alert" size={14} />
                    <span>{limit}</span>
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
                <Icon name="step-first" />
            </button>
            <button
                className="execution-button"
                type="button"
                disabled={!canGoBackward}
                aria-label="Paso anterior"
                title="Paso anterior"
                onClick={onPrevious}
            >
                <Icon name="chevron-left" />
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
                <Icon name={isPlaying ? "pause" : "play"} />
            </button>
            <button
                className="execution-button"
                type="button"
                disabled={!canGoForward}
                aria-label="Paso siguiente"
                title="Paso siguiente"
                onClick={onNext}
            >
                <Icon name="chevron-right" />
            </button>
            <button
                className="execution-button"
                type="button"
                disabled={!canGoForward}
                aria-label="Último paso"
                title="Seguir la ejecución en vivo"
                onClick={onLatest}
            >
                <Icon name="step-last" />
            </button>
        </div>
    );
}
