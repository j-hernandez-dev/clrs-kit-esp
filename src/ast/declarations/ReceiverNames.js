/**
 * Cómo se llama el parámetro que recibe una estructura en una función que podría ser un
 * método suyo: `Persona` → `persona`, `ListaEnlazada` → `listaEnlazada`.
 *
 * @param {string} structure
 */
export const receiverNameOf = structure => structure.slice(0, 1).toLowerCase() + structure.slice(1);

/** Si un parámetro se llama así, también con un número detrás, como `persona2`. */
export const isReceiverNameOf = (parameter, structure) => {
    const base = receiverNameOf(structure);

    return parameter.startsWith(base) && /^\d*$/u.test(parameter.slice(base.length));
};
