/**
 * Lista desplegable con el estilo común. El texto elegido va en un botón
 * propio: el `<select>` no recorta su contenido y un nombre largo se saldría
 * del control. Donde el motor no admite ese botón queda la lista nativa.
 *
 * Una opción puede llevar, además de su texto (`label`), un símbolo delante
 * (`mark`), un dato a la derecha (`detail`) y su propia clase (`className`). El
 * dato sólo se ve en la lista abierta.
 */
export default function Select({ options, value, onChange, className = "", ...attributes }) {
    const selected = options.find(option => option.value === value) ?? options[0];

    return (
        <select
            {...attributes}
            className={`ui-select ${className}`.trim()}
            value={value}
            onChange={event => onChange(event.target.value)}
        >
            <button type="button">
                <span className={`ui-select-value ${selected?.className ?? ""}`.trim()}>
                    {selected?.mark && <span className="ui-select-mark">{selected.mark} </span>}
                    {selected?.label}
                </span>
            </button>
            {options.map(option => (
                <option key={option.value} value={option.value} className={option.className}>
                    {option.mark == null && option.detail == null ? option.label : (
                        <span className="ui-select-row">
                            <span className="ui-select-mark">{option.mark} </span>
                            <span className="ui-select-text">{option.label} </span>
                            <span className="ui-select-detail">{option.detail}</span>
                        </span>
                    )}
                </option>
            ))}
        </select>
    );
}
