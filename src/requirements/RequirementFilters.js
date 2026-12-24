import { foldText, REQUIREMENT_LABELS } from "./RequirementLabels.js";

/**
 * Filtros de la especificación. Los aplican la ventana y las exportaciones, así
 * que un archivo contiene lo mismo que se ve.
 *
 * Dentro de un criterio basta con cumplir uno de los valores elegidos; entre
 * criterios hay que cumplirlos todos.
 *
 * @typedef {{
 *   text: string, type: readonly string[], coverage: readonly string[], state: readonly string[],
 *   priority: readonly string[], file: readonly string[]
 * }} RequirementFilters
 * @typedef {{ name: string, title: string, options: readonly { value: string, count: number, isChosen: boolean }[] }} FilterGroup
 * @typedef {{ total: number, criteria: readonly { title: string, values: readonly string[] }[] }} Filtering
 *   Cuántos requisitos hay sin filtrar y qué se pidió.
 * @typedef {import("./RequirementSpecification.js").RequirementSpecification} Specification
 * @typedef {import("./RequirementSpecification.js").SpecificationRequirement} Requirement
 */

const TEXT_TITLE = "Texto";

const COVERAGE = Object.freeze([
    Object.freeze({ value: "Sin implementar", relation: "implementa" }),
    Object.freeze({ value: "Sin verificar", relation: "verifica" })
]);

/**
 * `order` da el orden de los valores conocidos; los demás van después, por
 * orden alfabético. Un criterio `isFixed` ofrece siempre los suyos: que haya
 * cero requisitos sin verificar también es un dato.
 *
 * @type {readonly {
 *   name: Exclude<keyof RequirementFilters, "text">, title: string, order: readonly string[], isFixed?: boolean,
 *   valuesOf: (requirement: Requirement) => string[]
 * }[]}
 */
const CRITERIA = Object.freeze([
    {
        name: "type", title: "Tipo", order: ["Funcional", "No funcional"],
        valuesOf: ({ type }) => type == null ? [] : [type]
    },
    {
        name: "coverage", title: "Cobertura", order: COVERAGE.map(({ value }) => value), isFixed: true,
        valuesOf: ({ links }) => COVERAGE
            .filter(({ relation }) => !links.some(link => link.relation === relation))
            .map(({ value }) => value)
    },
    labelCriterion("state", "estado"),
    labelCriterion("priority", "prioridad"),
    { name: "file", title: "Archivo", order: [], valuesOf: ({ fileName }) => [fileName] }
]);

/** @type {RequirementFilters} */
export const NO_FILTERS = Object.freeze({
    text: "", type: [], coverage: [], state: [], priority: [], file: []
});

/** Cuántos criterios están en uso. @param {RequirementFilters} filters */
export function countFilters(filters) {
    return describeCriteria(filters).length;
}

/** Marca o desmarca un valor. @param {RequirementFilters} filters @returns {RequirementFilters} */
export function toggleFilter(filters, name, value) {
    const chosen = filters[name];
    const others = chosen.filter(item => !isSame(item, value));

    return { ...filters, [name]: others.length < chosen.length ? others : [...chosen, value] };
}

/**
 * Los valores que se pueden elegir, con cuántos requisitos del proyecto tiene
 * cada uno. Un criterio que no separa nada, como un estado que nadie escribió o
 * el archivo cuando sólo hay uno, no se ofrece. Lo elegido se conserva aunque
 * deje de existir, para poder quitarlo.
 *
 * @param {readonly Requirement[]} requirements @param {RequirementFilters} filters
 * @returns {FilterGroup[]}
 */
export function listFilterGroups(requirements, filters) {
    return CRITERIA.map(({ name, title, order, isFixed = false, valuesOf }) => {
        const options = new Map();
        const add = (value, count) => {
            const key = foldText(value);
            const option = options.get(key) ?? {
                value, count: 0, isChosen: filters[name].some(chosen => isSame(chosen, value))
            };
            options.set(key, { ...option, count: option.count + count });
        };

        if (isFixed) {
            order.forEach(value => add(value, 0));
        }

        for (const requirement of requirements) {
            // Repetido en la misma ficha cuenta una vez.
            new Map(valuesOf(requirement).map(value => [foldText(value), value])).forEach(value => add(value, 1));
        }

        const isUseful = isFixed || [...options.values()].some(({ count }) => count < requirements.length);
        filters[name].forEach(value => add(value, 0));

        return {
            name, title,
            options: isUseful || filters[name].length > 0 ? [...options.values()].sort(compareBy(order)) : []
        };
    }).filter(({ options }) => options.length > 0);
}

/**
 * La especificación con los requisitos que cumplen los filtros. `filtering`
 * sólo aparece si falta alguno: con todos, es la especificación completa.
 *
 * @param {Specification} specification @param {RequirementFilters} filters
 * @returns {Specification & { filtering?: Filtering }}
 */
export function filterSpecification(specification, filters) {
    const words = foldText(filters.text).split(/\s+/u).filter(Boolean);
    const criteria = CRITERIA.filter(({ name }) => filters[name].length > 0);
    const requirements = specification.requirements.filter(requirement =>
        criteria.every(({ name, valuesOf }) => valuesOf(requirement)
            .some(value => filters[name].some(chosen => isSame(chosen, value)))) &&
        hasWords(requirement, words));

    return requirements.length === specification.requirements.length ? specification : {
        ...specification,
        requirements,
        filtering: { total: specification.requirements.length, criteria: describeCriteria(filters) }
    };
}

/**
 * Lo que un archivo parcial dice de sí mismo, para que nadie lo tome por el
 * completo. Por ejemplo: «Selección: 4 de 12 requisitos. Filtros: prioridad
 * «Alta» o «Media»; cobertura «Sin verificar».».
 *
 * @param {Specification & { filtering?: Filtering }} specification
 * @returns {string|null} null si la especificación está completa
 */
export function describeSelection({ requirements, filtering }) {
    if (filtering == null) {
        return null;
    }

    const criteria = filtering.criteria.map(({ title, values }) =>
        `${title.toLowerCase()} ${values.map(value => `«${value}»`).join(" o ")}`);

    return `Selección: ${requirements.length} de ${filtering.total} requisitos. Filtros: ${criteria.join("; ")}.`;
}

/** @param {RequirementFilters} filters */
function describeCriteria(filters) {
    const text = filters.text.trim().replace(/\s+/gu, " ");

    return [
        ...(text === "" ? [] : [{ title: TEXT_TITLE, values: [text] }]),
        ...CRITERIA.filter(({ name }) => filters[name].length > 0)
            .map(({ name, title, order }) => ({ title, values: [...filters[name]].sort(compareTextBy(order)) }))
    ];
}

/** Busca todas las palabras, en cualquier orden, en el identificador, el nombre y la descripción. */
function hasWords({ id, name, description }, words) {
    if (words.length === 0) {
        return true;
    }

    const text = foldText([id, name, ...textsOf(description)].filter(Boolean).join(" "));

    return words.every(word => text.includes(word));
}

/** Un criterio con los valores que se escribieron en una etiqueta. */
function labelCriterion(name, label) {
    const { title, values } = REQUIREMENT_LABELS.get(label);

    return {
        name, title, order: values,
        valuesOf: ({ tables }) => tables
            .flatMap(({ rows }) => rows)
            .filter(row => row.label === label)
            .flatMap(({ value }) => textsOf(value))
    };
}

/** @param {readonly import("./RequirementCommentReader.js").ValueBlock[]} blocks */
function textsOf(blocks) {
    return blocks.flatMap(block => block.kind === "list" ? block.items : [block.text]);
}

/** «alta» y «Alta» son el mismo valor. */
function isSame(left, right) {
    return foldText(left) === foldText(right);
}

function compareTextBy(order) {
    const known = order.map(foldText);
    const rank = value => {
        const index = known.indexOf(foldText(value));

        return index < 0 ? known.length : index;
    };

    return (left, right) => rank(left) - rank(right) || left.localeCompare(right, "es", { numeric: true });
}

function compareBy(order) {
    const compare = compareTextBy(order);

    return (left, right) => compare(left.value, right.value);
}
