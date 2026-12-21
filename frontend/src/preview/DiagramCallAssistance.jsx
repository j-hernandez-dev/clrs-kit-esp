import { useMemo } from "react";
import {
    describeCall,
    getCallSuggestions
} from "../editor/DiagramCallCatalog.js";

export const CALL_FUNCTIONS_LIST_ID = "diagram-call-functions";

/** Propone las funciones que se pueden llamar y revisa la llamada escrita. */
export default function DiagramCallAssistance({
    functions = null,
    values
}) {
    const suggestions = useMemo(
        () => getCallSuggestions(functions),
        [functions]
    );
    const hint = describeCall(
        functions,
        values.identifier,
        values.arguments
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
