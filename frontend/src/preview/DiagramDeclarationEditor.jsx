import {
    useEffect,
    useMemo,
    useRef,
    useState
} from "react";
import {
    createDiagramDeclarationDraft,
    createDiagramDeclarationIntent,
    DIAGRAM_DECLARATIONS,
    updateDiagramDeclarationDraft,
    validateDiagramDeclarationDraft
} from "../editor/DiagramDeclarationEditorModel.js";
import { describeStructureMethods } from "../editor/DiagramMethodLinksModel.js";
import { useFieldReview } from "../hooks/useFieldReview.js";
import { useDialogRejectionFocus } from "../hooks/useDialogRejectionFocus.js";
import DiagramFormFields, { INCOMPLETE_FORM } from "./DiagramFormFields.jsx";
import DiagramMethodLinks, { INVALID_METHODS } from "./DiagramMethodLinks.jsx";
import DiagramOutdatedNotice from "./DiagramOutdatedNotice.jsx";

/** Crea una función o una estructura; `figure` dice cuál. */
export default function DiagramDeclarationEditor({
    figure,
    linkableFunctions = null,
    onCancel = null,
    onAccept = null,
    operation = null,
    outdated = false
}) {
    const { operation: operationName, title, action, pending: pendingText } = DIAGRAM_DECLARATIONS[figure];
    const [draft, setDraft] = useState(
        () => createDiagramDeclarationDraft(figure)
    );
    const links = useMemo(() => describeStructureMethods(draft, null, linkableFunctions), [draft, linkableFunctions]);
    const change = (name, value) => setDraft(current => updateDiagramDeclarationDraft(current, name, value));
    const firstFieldRef = useRef(null);
    const dialogRef = useRef(null);
    const review = useFieldReview(dialogRef, draft.figure);
    useDialogRejectionFocus(dialogRef, operation);
    const validation =
        validateDiagramDeclarationDraft(draft);
    const isValid = validation.valid && (links?.isValid ?? true);
    const pending =
        operation?.operation ===
            operationName &&
        operation.pending === true;
    const error =
        operation?.operation ===
            operationName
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
            !isValid ||
            pending ||
            !onAccept
        ) {
            return;
        }

        onAccept(
            createDiagramDeclarationIntent(draft)
        );
    };

    return (
        <section
            ref={dialogRef}
            className="diagram-node-editor diagram-function-editor"
            role="dialog"
            aria-modal="false"
            aria-labelledby="diagram-declaration-editor-title"
            onKeyDown={handleKeyDown}
        >
            <header className="diagram-node-editor-header">
                <div className="diagram-node-editor-heading">
                    <span className="diagram-node-editor-eyebrow">
                        {action}
                    </span>
                    <h2 id="diagram-declaration-editor-title">
                        {title}
                    </h2>
                </div>
            </header>

            <form
                className="diagram-node-editor-form"
                onSubmit={handleSubmit}
            >
                <div className="diagram-node-editor-fields">
                    <DiagramFormFields
                        fields={links ? draft.fields.filter(({ name }) => name !== "methods") : draft.fields}
                        values={draft.values}
                        missingFields={validation.missingFields}
                        review={review}
                        firstFieldRef={firstFieldRef}
                        disabled={pending}
                        onChange={change}
                    />
                    {links && (
                        <DiagramMethodLinks
                            label="Métodos"
                            value={draft.values.methods}
                            links={links}
                            disabled={pending}
                            onChange={value => change("methods", value)}
                        />
                    )}
                </div>

                {outdated && <DiagramOutdatedNotice />}

                {pending && (
                    <p
                        className="diagram-node-editor-status"
                        role="status"
                    >
                        {pendingText}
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
                            !isValid ||
                            pending ||
                            !onAccept
                        }
                        title={!validation.valid ? INCOMPLETE_FORM : isValid ? undefined : INVALID_METHODS}
                    >
                        {action}
                    </button>
                </footer>
            </form>
        </section>
    );
}
