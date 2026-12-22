import { ICONS } from "../../../src/api/shared/icons.js";

/**
 * Icono del banco de la extensión, con el color del texto que lo rodea. Es
 * decorativo: el nombre de la acción lo da el botón que lo contiene.
 */
export default function Icon({ name, size = 16 }) {
    const shapes = ICONS[name];

    if (!shapes) {
        throw new Error(`El banco no tiene el icono «${name}».`);
    }

    return (
        <svg
            className="clrs-icon"
            viewBox="0 0 16 16"
            width={size}
            height={size}
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
        >
            {shapes.map(([Shape, attributes], index) => (
                <Shape key={index} {...attributes} />
            ))}
        </svg>
    );
}
