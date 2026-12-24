import { useMemo } from "react";
import {
    describeCall,
    getCallSuggestions
} from "../editor/DiagramCallCatalog.js";

const CALL_FUNCTIONS_LIST_ID = "diagram-call-functions";
/** El campo que propone esas funciones. */
export const CALL_SUGGESTIONS = Object.freeze({ identifier: CALL_FUNCTIONS_LIST_ID });

/** Propone las funciones que se pueden llamar y revisa la llamada, cada campo después de dejarlo. */
export default function DiagramCallAssistance({
    functions = null,
    values,
    isReviewed
}) {
    const suggestions = useMemo(
        () => getCallSuggestions(functions),
        [functions]
    );
    const hint = describeCall(
        functions,
        values.identifier,
        values.arguments,
        isReviewed
    );

    return (
        <>
            <datalist id={CALL_FUNCTIONS_LIST_ID}>
                {suggestions.map(item => (
                    <option
                        key={item.name}
                        value={item.name}
                        label={item.label}
                    />
                ))}
            </datalist>
            {hint && (
                <p
                    className={
                        "diagram-call-hint " +
                        `diagram-call-hint-${hint.kind}`
                    }
                    role="status"
                >
                    {hint.message}
                </p>
            )}
        </>
    );
}
