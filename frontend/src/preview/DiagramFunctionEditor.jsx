import {
    useEffect,
    useRef,
    useState
} from "react";
import {
    createDiagramFunctionDraft,
    createDiagramFunctionIntent,
    updateDiagramFunctionDraft,
    validateDiagramFunctionDraft
} from "../editor/DiagramFunctionEditorModel.js";
import { useFieldReview } from "../hooks/useFieldReview.js";
import { useDialogRejectionFocus } from "../hooks/useDialogRejectionFocus.js";
import DiagramFormFields, { INCOMPLETE_FORM } from "./DiagramFormFields.jsx";
import DiagramOutdatedNotice from "./DiagramOutdatedNotice.jsx";

export default function DiagramFunctionEditor({
    onCancel = null,
    onAccept = null,
    operation = null,
    outdated = false
}) {
    const [draft, setDraft] = useState(
        createDiagramFunctionDraft
    );
    const firstFieldRef = useRef(null);
    const dialogRef = useRef(null);
    const review = useFieldReview(dialogRef, draft.figure);
    useDialogRejectionFocus(dialogRef, operation);
    const validation =
        validateDiagramFunctionDraft(draft);
    const pending =
        operation?.operation ===
            "create-function" &&
        operation.pending === true;
    const error =
        operation?.operation ===
            "create-function"
            ? operation.error
            : null;

    useEffect(() => {
        firstFieldRef.current?.focus?.({
            preventScroll: true
        });
    }, []);

    const handleKeyDown = event => {
        if (event.key !== "Escape") {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        if (!pending) {
            onCancel?.();
        }
    };
    const handleSubmit = event => {
        event.preventDefault();

        if (
            !validation.valid ||
            pending ||
            !onAccept
        ) {
            return;
        }

        onAccept(
            createDiagramFunctionIntent(draft)
        );
    };

    return (
        <section
            ref={dialogRef}
            className="diagram-node-editor diagram-function-editor"
            role="dialog"
            aria-modal="false"
            aria-labelledby="diagram-function-editor-title"
            onKeyDown={handleKeyDown}
        >
            <header className="diagram-node-editor-header">
                <div className="diagram-node-editor-heading">
                    <span className="diagram-node-editor-eyebrow">
                        Crear subproceso
                    </span>
                    <h2 id="diagram-function-editor-title">
                        Subproceso · función
                    </h2>
                </div>
            </header>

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
                        disabled={pending}
                        onChange={(name, value) => setDraft(current => updateDiagramFunctionDraft(current, name, value))}
                    />
                </div>

                {outdated && <DiagramOutdatedNotice />}

                {pending && (
                    <p
                        className="diagram-node-editor-status"
                        role="status"
                    >
                        Creando subproceso…
                    </p>
                )}

                {error && (
                    <p
                        className="diagram-node-editor-validation"
                        role="alert"
                    >
                        {error}
                    </p>
                )}

                <footer className="diagram-node-editor-footer">
                    <button
                        type="button"
                        className="ui-button ui-button-secondary"
                        disabled={pending}
                        onClick={() => onCancel?.()}
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        className="ui-button ui-button-primary"
                        disabled={
                            outdated ||
                            !validation.valid ||
                            pending ||
                            !onAccept
                        }
                        title={validation.valid ? undefined : INCOMPLETE_FORM}
                    >
                        Crear subproceso
                    </button>
                </footer>
            </form>
        </section>
    );
}
