import { useId } from "react";

/** Por qué no se puede aceptar todavía un formulario. */
export const INCOMPLETE_FORM = "Completa los campos obligatorios";

// Una instrucción ocupa una línea: lo que se pega en varias, también.
const LINE_BREAKS = /\s*[\r\n]+\s*/gu;

/**
 * Un campo alto es una expresión larga, no varias líneas: Intro acepta, como en los demás. En
 * el que sí tiene varias pasa a la siguiente, y acepta con Ctrl.
 */
function submitOnEnter(event, hasLines) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || (hasLines && !event.ctrlKey && !event.metaKey)) { return; }

    event.preventDefault();
    event.currentTarget.form.querySelector("button[type=submit]:enabled")?.click();
}

/**
 * Los campos de los formularios del diagrama. Lo que falta se indica en su
 * campo, y sólo después de dejarlo: ver `useFieldReview`.
 *
 * @param {{
 *   fields: readonly { name: string, label: string, required: boolean, multiline?: boolean, hasLines?: boolean, placeholder: string }[],
 *   values: Record<string, string>, missingFields: readonly string[], review: object, firstFieldRef: object,
 *   onChange: (name: string, value: string) => void, disabled: boolean, readOnly?: boolean, rows?: number,
 *   suggestions?: Record<string, string>
 * }} props
 *   `suggestions` relaciona un campo con el `id` de su lista de valores.
 */
export default function DiagramFormFields({
    fields, values, missingFields, review, firstFieldRef, onChange, disabled, readOnly = false, rows = 3, suggestions = {}
}) {
    const formId = useId();

    return fields.map(({ name, label, required, multiline, hasLines = false, placeholder }, index) => {
        const id = `${formId}-${name}`;
        const isMissing = !readOnly && missingFields.includes(name) && review.isReviewed(name);
        const Control = multiline ? "textarea" : "input";

        return (
            <div key={name} className="diagram-node-editor-field">
                <label htmlFor={id}>
                    {label}
                    {required && <span className="diagram-node-editor-required" aria-hidden="true">*</span>}
                </label>
                <Control
                    {...(multiline ? { rows, onKeyDown: event => submitOnEnter(event, hasLines) } : { type: "text", list: suggestions[name], autoComplete: "off" })}
                    ref={index === 0 ? firstFieldRef : null}
                    id={id}
                    name={name}
                    value={values[name]}
                    placeholder={placeholder}
                    required={required}
                    spellCheck="false"
                    disabled={disabled}
                    readOnly={readOnly}
                    aria-invalid={isMissing || undefined}
                    aria-describedby={isMissing ? `${id}-error` : undefined}
                    onChange={event => {
                        review.edit(name);
                        onChange(name, hasLines ? event.target.value : event.target.value.replace(LINE_BREAKS, " "));
                    }}
                    onBlur={review.leave}
                />
                {isMissing && (
                    <small id={`${id}-error`} className="diagram-node-editor-field-error" role="status">
                        Completa este campo.
                    </small>
                )}
            </div>
        );
    });
}
