/**
 * Lista desplegable con el estilo común. El texto elegido va en un botón
 * propio: el `<select>` no recorta su contenido y un nombre largo se saldría
 * del control. Donde el motor no admite ese botón queda la lista nativa.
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
                <span className="ui-select-value">{selected?.label}</span>
            </button>
            {options.map(option => (
                <option key={option.value} value={option.value}>
                    {option.label}
                </option>
            ))}
        </select>
    );
}
