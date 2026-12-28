import { DIAGRAM_STRUCTURAL_FIGURES, describeMethodLinks, readMethodNames, writeMethodNames } from "../../../src/api/shared/visualization.js";

/** Los métodos de una estructura en su formulario: qué funciones se ofrecen y qué ocurrirá al aceptar. */

/** Lo que no es un método todavía: una lista recién agregada. */
const NONE = Object.freeze({ value: "", label: "Ninguno" });

export const addMethod = value => writeMethodNames([...readMethodNames(value), NONE.value]);
export const removeMethod = (value, index) => writeMethodNames(readMethodNames(value).toSpliced(index, 1));
export const chooseMethod = (value, index, name) => writeMethodNames(readMethodNames(value).with(index, name));

/**
 * @param {{ figure: string, values: Record<string, string> }} draft
 * @param {string|null} structure cómo se llama ahora, o null si se está creando
 * @param {readonly any[]|null} functions las que se pueden enlazar, o null si no se conocen
 * @returns {{ names: string[], rows: any[], released: any[], isValid: boolean, options: any[][] }|null} null si no es una estructura
 */
export function describeStructureMethods({ figure, values }, structure, functions) {
    if (figure !== DIAGRAM_STRUCTURAL_FIGURES.STRUCTURE_DECLARATION) { return null; }

    const names = readMethodNames(values.methods);

    if (functions == null) {
        return { names, rows: names.map(() => null), released: [], isValid: true, options: names.map(name => name === "" ? [NONE] : [NONE, { value: name, label: name }]) };
    }

    const fields = values.fields.split("\n").map(line => line.split(":")[0].trim()).filter(name => name !== "");

    return {
        names,
        ...describeMethodLinks({ functions, structure, name: values.identifier, fields, methods: names }),
        options: names.map(name => listOptions(functions, structure, names, name))
    };
}

/** Las funciones que no son de otra estructura ni están en otra lista. */
function listOptions(functions, structure, names, selected) {
    const available = functions
        .filter(item => item.structure === null || item.structure === structure)
        .filter(item => item.name === selected || !names.includes(item.name));

    return [
        NONE,
        // De una función que ya no está en el archivo queda su nombre.
        ...(selected === "" || available.some(({ name }) => name === selected) ? [] : [{ value: selected, label: selected }]),
        ...available.map(item => ({ value: item.name, label: labelOf(functions, item) }))
    ];
}

/** Un método, sin el nombre de su estructura si no se confunde con una función. */
function labelOf(functions, { name, method }) {
    return method === null || functions.some(other => other.name === method) ? name : method;
}
