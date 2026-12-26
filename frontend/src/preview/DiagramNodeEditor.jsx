import {
    useEffect,
    useMemo,
    useRef,
    useState
} from "react";
import { ENTRY_FUNCTION_NAME } from "../../../src/api/shared/standard-library.js";
import { DIAGRAM_EDITABLE_FIGURES } from "../../../src/api/shared/visualization.js";
import DiagramCallAssistance, { CALL_SUGGESTIONS } from "./DiagramCallAssistance.jsx";
import {
    createDiagramNodeDeleteIntent,
    createDiagramNodeDeletionPreview,
    createDiagramNodeEditIntent,
    createDiagramNodeEditorDraft,
    updateDiagramNodeEditorDraft,
    validateDiagramNodeEditorDraft
} from "../editor/DiagramNodeEditorModel.js";
import { rebaseNodeDraft } from "../editor/DiagramEditContinuity.js";
import { useFieldReview } from "../hooks/useFieldReview.js";
import { useDialogRejectionFocus } from "../hooks/useDialogRejectionFocus.js";
import DiagramFormFields, { INCOMPLETE_FORM } from "./DiagramFormFields.jsx";
import DiagramOutdatedNotice from "./DiagramOutdatedNotice.jsx";

export default function DiagramNodeEditor({
    node,
    onGoTo = null,
    onCancel = null,
    onAccept = null,
    callableFunctions = null,
    onDelete = null,
    operation = null,
    outdated = false
}) {
    const initialDraft = useMemo(
        () => createDiagramNodeEditorDraft(
            node
        ),
        [node]
    );
    const [draft, setDraft] = useState(
        initialDraft
    );
    const [confirmingDelete, setConfirmingDelete] =
        useState(false);
    const deletionPreview = useMemo(
        () => createDiagramNodeDeletionPreview(
            node
        ),
        [node]
    );
    const isCall =
        draft.figure ===
        DIAGRAM_EDITABLE_FIGURES.FUNCTION_CALL;
    const firstFieldRef = useRef(null);
    const dialogRef = useRef(null);
    const review = useFieldReview(dialogRef, draft.figure);
    const baseDraftRef = useRef(initialDraft);
    const validation =
        validateDiagramNodeEditorDraft(draft);
    const updateOperation =
        operation?.operation === "update-node" ||
        operation?.operation === "delete-node" ||
        (
            draft.materialization != null &&
            operation?.operation === "insert-node"
        )
            ? operation
            : null;
    const deleteOperation =
        operation?.operation === "delete-node"
            ? operation
            : null;
    const operationPending =
        operation?.pending === true;
    const canGoTo =
        Boolean(
            onGoTo &&
            node?.location?.startLine != null
        );

    // La figura es la misma mientras el formulario está abierto. Si cambia su
    // posición en el código, se actualiza el destino y se conserva lo escrito.
    useEffect(() => {
        const base = baseDraftRef.current;
        baseDraftRef.current = initialDraft;
        if (base === initialDraft) { return; }
        setDraft(current => rebaseNodeDraft(current, base, initialDraft));
        setConfirmingDelete(false);
    }, [initialDraft]);

    useEffect(() => {
        firstFieldRef.current?.focus?.({
            preventScroll: true
        });
    }, []);
    useDialogRejectionFocus(dialogRef, updateOperation);

    const handleKeyDown = event => {
        if (event.key !== "Escape") {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        if (confirmingDelete) {
            setConfirmingDelete(false);
            return;
        }

        onCancel?.();
    };
    const handleSubmit = event => {
        event.preventDefault();

        if (
            draft.readOnly === true ||
            outdated ||
            !validation.valid ||
            !onAccept
        ) {
            return;
        }

        const intent =
            createDiagramNodeEditIntent(draft);

        if (intent == null) {
            onCancel?.();
            return;
        }

        onAccept(intent);
    };
    const handleDelete = () => {
        if (!onDelete || outdated || operationPending) {
            return;
        }

        setConfirmingDelete(true);
    };
    const handleConfirmDelete = () => {
        if (!onDelete || outdated || operationPending) {
            return;
        }

        onDelete(
            createDiagramNodeDeleteIntent(node)
        );
    };

    return (
        <section
            ref={dialogRef}
            className="diagram-node-editor"
            role="dialog"
            aria-modal="false"
            aria-labelledby="diagram-node-editor-title"
            onKeyDown={handleKeyDown}
        >
            <header className="diagram-node-editor-header">
                <div className="diagram-node-editor-heading">
                    <span className="diagram-node-editor-eyebrow">
                        {draft.readOnly
                            ? "Consultar figura"
                            : "Editar figura"}
                    </span>
                    <h2 id="diagram-node-editor-title">
                        {draft.title}
                    </h2>
                </div>

                <div className="diagram-node-editor-header-actions">
                    <button
                        type="button"
                        className="diagram-node-editor-action"
                        onClick={() => onGoTo?.(node)}
                        disabled={
                            !canGoTo ||
                            outdated ||
                            operationPending
                        }
                        title="Ir a la instrucción en el código fuente"
                    >
                        Ir
                    </button>
                    <button
                        type="button"
                        className={
                            "diagram-node-editor-action " +
                            "diagram-node-editor-action-danger"
                        }
                        onClick={handleDelete}
                        aria-pressed={
                            confirmingDelete
                        }
                        disabled={
                            !onDelete ||
                            outdated ||
                            operationPending
                        }
                        title={describeDeletion(draft, onDelete != null)}
                    >
                        Eliminar
                    </button>
                </div>
            </header>

            {confirmingDelete ? (
                <div className="diagram-deletion-confirmation">
                    <div className="diagram-deletion-confirmation-body">
                        <span className="diagram-deletion-impact">
                            Acción destructiva
                        </span>
                        <h3>
                            {deletionPreview.title}
                        </h3>
                        <p>
                            {deletionPreview.message}
                        </p>
                        {deletionPreview.line != null && (
                            <p className="diagram-deletion-location">
                                Línea {deletionPreview.line}
                            </p>
                        )}
                        <p className="diagram-deletion-undo">
                            El cambio se aplicará como una sola edición y podrá deshacerse desde VS Code.
                        </p>

                        {deleteOperation?.pending && (
                            <p
                                className="diagram-node-editor-status"
                                role="status"
                            >
                                Eliminando figura…
                            </p>
                        )}

                        {deleteOperation?.error && (
                            <p
                                className="diagram-node-editor-validation"
                                role="alert"
                            >
                                {deleteOperation.error}
                            </p>
                        )}
                    </div>

                    <footer className="diagram-node-editor-footer">
                        <button
                            type="button"
                            className="ui-button ui-button-secondary"
                            onClick={() =>
                                setConfirmingDelete(false)
                            }
                            disabled={operationPending}
                        >
                            Conservar
                        </button>
                        <button
                            type="button"
                            className="ui-button ui-button-danger"
                            onClick={handleConfirmDelete}
                            disabled={
                                !onDelete ||
                                operationPending
                            }
                            autoFocus
                        >
                            Eliminar definitivamente
                        </button>
                    </footer>
                </div>
            ) : (
                <form
                    className="diagram-node-editor-form"
                    onSubmit={handleSubmit}
                >
                <div className="diagram-node-editor-fields">
                    <DiagramFormFields
                        fields={draft.fields}
                        values={draft.values}
                        missingFields={validation.missingFields}
                        review={review}
                        firstFieldRef={firstFieldRef}
                        disabled={operationPending}
                        readOnly={draft.readOnly}
                        suggestions={isCall ? CALL_SUGGESTIONS : undefined}
                        onChange={(name, value) => setDraft(current => updateDiagramNodeEditorDraft(current, name, value))}
                    />
                </div>

                {isCall && !draft.readOnly && (
                    <DiagramCallAssistance
                        functions={callableFunctions}
                        values={draft.values}
                        isReviewed={review.isReviewed}
                    />
                )}

                {draft.readOnly && (
                    <p
                        className="diagram-node-editor-status"
                        role="status"
                    >
                        Esta llamada a {ENTRY_FUNCTION_NAME} es implícita y sólo puede consultarse.
                    </p>
                )}

                {outdated && <DiagramOutdatedNotice />}

                {updateOperation?.pending && (
                    <p
                        className="diagram-node-editor-status"
                        role="status"
                    >
                        Aplicando cambio…
                    </p>
                )}

                {updateOperation?.error && (
                    <p
                        className="diagram-node-editor-validation"
                        role="alert"
                    >
                        {updateOperation.error}
                    </p>
                )}

                <footer className="diagram-node-editor-footer">
                    <button
                        type="button"
                        className="ui-button ui-button-secondary"
                        onClick={() => onCancel?.()}
                        disabled={operationPending}
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        className="ui-button ui-button-primary"
                        disabled={
                            draft.readOnly ||
                            outdated ||
                            !validation.valid ||
                            !onAccept ||
                            operationPending
                        }
                        title={
                            draft.readOnly
                                ? `La llamada implícita a ${ENTRY_FUNCTION_NAME} es de solo lectura`
                                : !validation.valid
                                ? INCOMPLETE_FORM
                                : "Aplicar cambios"
                        }
                    >
                        Aceptar
                    </button>
                </footer>
                </form>
            )}
        </section>
    );
}

/** Qué hace «Eliminar» o por qué esta figura no se puede eliminar. */
function describeDeletion({ readOnly, materialization }, canDelete) {
    if (canDelete) { return "Eliminar la instrucción o el bloque completo"; }
    if (readOnly) { return `La llamada a ${ENTRY_FUNCTION_NAME} es implícita: no está en el código`; }

    return materialization == null
        ? "Una función necesita su cierre. Para quitar este retorno, borra su expresión y acepta"
        : "Fin marca el cierre de la función: no está en el código";
}
