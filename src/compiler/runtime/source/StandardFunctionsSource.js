import { StandardFunctionName as S } from "../../../standard-library/LibraryNames.js";

/** Lo que admite el primer argumento de una función, y cómo se comprueba. */
const TEXT = { kinds: ["string"], isMissing: name => `typeof ${name} !== "string"` };
const LIST = { kinds: ["array"], isMissing: name => `!Array.isArray(${name})` };
const SEQUENCE = { kinds: ["string", "array"], isMissing: name => `${TEXT.isMissing(name)} && ${LIST.isMissing(name)}` };

/** Una función que calcula un valor con `Math`, sin comprobar qué recibe. */
const math = (name, parameters, expression) => ({
    name, source: () => `function ${name}(${parameters}) {
    return ${expression};
}`
});

/** Una función que explica qué necesita si su primer argumento es otra cosa. */
const checked = (name, parameters, accepts, body, options = {}) => {
    const [first] = /^\w+/u.exec(parameters);

    return { ...options, name, source: (rules, hasPointers) => `${options.isAsync ? "async " : ""}function ${name}(${parameters}) {
    if (${accepts.isMissing(first)}) { ${rules}.rejectArgument(${first}, ${JSON.stringify(accepts.kinds)}, "${name}"); }
${typeof body === "function" ? body(rules, hasPointers) : body}
}` };
};

/** Buscar un puntero en un arreglo: como con «==», es el mismo si apunta al mismo sitio. */
const findPointer = (method, rules, hasPointers) => hasPointers
    ? `    if (valor?.isMemoryPointer === true) { return arreglo.${method}(item => ${rules}.isEqual(item, valor)); }\n`
    : "";

/** Las de archivos esperan al disco y dicen qué archivo falló. */
const file = (name, parameters, imports, body) => checked(name, parameters, TEXT, rules => `
    try {
${typeof body === "function" ? body(rules) : body}
    } catch (error) {
        throw ${rules}.describeFileError(error, ruta);
    }`, { imports, isAsync: true });

/**
 * Implementaciones emitidas de la biblioteca estándar; el catálogo no depende
 * de ellas. Cada programa lleva solo las que usa.
 *
 * `uses`: otras funciones de la biblioteca a las que llama la implementación.
 * `imports`: nombres de `fs/promises` que necesita.
 * `source`: recibe el nombre de las reglas de los valores (`createValueRules`) y si el
 * programa puede tener punteros.
 */
const SECTIONS = Object.freeze([
    {
        title: "FILES",
        functions: [
            // Un archivo que no existe se lee vacío y mide 0.
            file(S.READ_FILE, "ruta", ["readFile"], `        return await readFile(ruta, "utf8").catch(error => {
            if (error.code === "ENOENT") { return ""; }
            throw error;
        });`),
            file(S.FILE_EXISTS, "ruta", ["stat"], "        return await stat(ruta).then(found => found.isFile(), () => false);"),
            file(S.FILE_SIZE, "ruta", ["stat"], `        return await stat(ruta).then(found => found.size, error => {
            if (error.code === "ENOENT") { return 0; }
            throw error;
        });`),
            file(S.CREATE_FILE, "ruta", ["writeFile"], "        await writeFile(ruta, \"\");\n        return null;"),
            file(S.WRITE_FILE, "ruta, contenido", ["appendFile"], rules =>
                `        await appendFile(ruta, ${rules}.toText(contenido), "utf8");\n        return null;`),
            file(S.DELETE_FILE, "ruta", ["unlink"], `        await unlink(ruta).catch(error => {
            if (error.code !== "ENOENT") { throw error; }
        });
        return null;`)
        ]
    },
    {
        title: "MATH",
        functions: [
            math(S.ABSOLUTE, "x", "Math.abs(x)"),
            math(S.MINIMUM, "a, b", "Math.min(a, b)"),
            math(S.MAXIMUM, "a, b", "Math.max(a, b)"),
            math(S.ROUND, "x", "Math.round(x)"),
            math(S.FLOOR, "x", "Math.floor(x)"),
            math(S.SQUARE_ROOT, "x", "Math.sqrt(x)"),
            math(S.CUBE_ROOT, "x", "Math.cbrt(x)"),
            math(S.EXPONENTIAL, "x", "Math.exp(x)"),
            math(S.NATURAL_LOG, "x", "Math.log(x)"),
            math(S.LOG10, "x", "Math.log10(x)"),
            math(S.LOG2, "x", "Math.log2(x)"),
            math(S.SINE, "x", "Math.sin(x)"),
            math(S.COSINE, "x", "Math.cos(x)"),
            math(S.TANGENT, "x", "Math.tan(x)"),
            math(S.ARCSINE, "x", "Math.asin(x)"),
            math(S.ARCCOSINE, "x", "Math.acos(x)"),
            math(S.TO_RADIANS, "x", "x * (Math.PI / 180)"),
            math(S.TO_DEGREES, "x", "x * (180 / Math.PI)"),
            math(S.PI, "", "Math.PI"),
            math(S.E, "", "Math.E"),
            { name: S.RANDOM, source: () => `function ${S.RANDOM}(minimo, maximo) {
    return minimo == null || maximo == null
        ? Math.random()
        : Math.random() * (maximo - minimo) + minimo;
}` },
            checked(S.MEAN, "arreglo", LIST, `    return ${S.SUM}(arreglo) / arreglo.length;`, { uses: [S.SUM] }),
            checked(S.SUM, "arreglo", LIST, "    return arreglo.reduce((suma, valor) => suma + valor, 0);"),
            checked(S.MEDIAN, "arreglo", LIST, `    const orden = Array.from(arreglo, valor => valor ?? null).sort((a, b) => a - b);
    const mitad = Math.floor(orden.length / 2);

    return orden.length % 2 === 0
        ? (orden[mitad - 1] + orden[mitad]) / 2
        : orden[mitad];`),
            checked(S.VARIANCE, "arreglo", LIST, `    const promedio = ${S.MEAN}(arreglo);

    return ${S.MEAN}(Array.from(arreglo, valor => ((valor ?? null) - promedio) ** 2));`, { uses: [S.MEAN] })
        ]
    },
    {
        title: "STRINGS",
        functions: [
            checked(S.LENGTH, "estructura", SEQUENCE, "    return estructura.length;"),
            checked(S.CHARACTER_AT, "cadena, posicion", TEXT, "    return cadena.charAt(posicion);"),
            checked(S.SUBSTRING, "cadena, inicio, fin", SEQUENCE, "    return cadena.slice(inicio ?? undefined, fin ?? undefined);"),
            checked(S.TO_UPPERCASE, "cadena", TEXT, "    return cadena.toUpperCase();"),
            checked(S.TO_LOWERCASE, "cadena", TEXT, "    return cadena.toLowerCase();"),
            checked(S.TRIM, "cadena", TEXT, "    return cadena.trim();"),
            // Como función: en un texto, JavaScript da otro sentido a «$&» o «$1».
            checked(S.REPLACE, "cadena, viejo, nuevo", TEXT, rules =>
                `    return cadena.replaceAll(${rules}.toText(viejo), () => ${rules}.toText(nuevo));`),
            checked(S.SPLIT, "cadena, separador", TEXT, "    return cadena.split(separador ?? undefined);"),
            { name: S.IS_NUMERIC_STRING, source: () => `function ${S.IS_NUMERIC_STRING}(cadena) {
    return (typeof cadena === "string" || typeof cadena === "number") &&
        !Number.isNaN(Number(cadena)) && String(cadena).trim() !== "";
}` },
            checked(S.IS_EMPTY, "cadena", SEQUENCE, "    return cadena.length === 0;"),
            checked(S.STARTS_WITH, "cadena, texto", TEXT, rules => `    return cadena.startsWith(${rules}.toText(texto));`),
            checked(S.ENDS_WITH, "cadena, texto", TEXT, rules => `    return cadena.endsWith(${rules}.toText(texto));`)
        ]
    },
    {
        title: "ARRAY",
        functions: [
            checked(S.APPEND, "arreglo, valor", LIST, "    arreglo.push(valor);\n    return arreglo;"),
            // Como en JavaScript, un índice negativo cuenta desde el final.
            checked(S.REMOVE, "arreglo, indice", LIST, "    arreglo.splice(indice, 1);\n    return arreglo;"),
            checked(S.INSERT, "arreglo, indice, valor", LIST, "    arreglo.splice(indice, 0, valor);\n    return arreglo;"),
            // Una posición sin valor es NULO, y JavaScript la distingue de `null`.
            checked(S.INDEX_OF, "arreglo, valor", SEQUENCE, (rules, hasPointers) => `    if (typeof arreglo === "string") { return arreglo.indexOf(${rules}.toText(valor)); }
${findPointer("findIndex", rules, hasPointers)}    return valor == null ? arreglo.findIndex(item => item == null) : arreglo.indexOf(valor);`),
            checked(S.CONTAINS, "arreglo, valor", SEQUENCE, (rules, hasPointers) => `    if (typeof arreglo === "string") { return arreglo.includes(${rules}.toText(valor)); }
${findPointer("some", rules, hasPointers)}    return arreglo.includes(valor) || (valor == null && arreglo.includes(undefined));`),
            checked(S.SORT, "arreglo", LIST, rules => `    return arreglo.sort((a, b) => typeof a === "number" && typeof b === "number"
        ? a - b
        : ${rules}.toText(a).localeCompare(${rules}.toText(b)));`),
            checked(S.REVERSE, "arreglo", LIST, "    return arreglo.reverse();"),
            checked(S.COPY, "arreglo", SEQUENCE, rules => `    return ${rules}.copy(arreglo);`),
            checked(S.JOIN, "arreglo, separador", LIST, rules =>
                `    return Array.from(arreglo, ${rules}.toText).join(separador ?? ",");`)
        ]
    },
    {
        title: "TYPES",
        functions: [
            math(S.IS_NUMBER, "valor", "typeof valor === \"number\""),
            math(S.IS_STRING, "valor", "typeof valor === \"string\""),
            math(S.IS_BOOLEAN, "valor", "typeof valor === \"boolean\""),
            { name: S.TO_STRING, source: rules => `function ${S.TO_STRING}(valor) {
    return ${rules}.toText(valor);
}` },
            math(S.TO_NUMBER, "valor", "Number(valor)"),
            math(S.TO_BOOLEAN, "valor", "Boolean(valor)")
        ]
    },
    {
        title: "ERROR",
        functions: [
            { name: S.THROW_ERROR, source: rules => `function ${S.THROW_ERROR}(mensaje) {
    return ${rules}.fail(mensaje == null ? "El programa se detuvo con «${S.THROW_ERROR}», sin un mensaje." : ${rules}.toText(mensaje));
}` }
        ]
    }
]);

const FUNCTIONS = new Map(
    SECTIONS.flatMap(section => section.functions).map(item => [item.name, item])
);

/**
 * Fuente de las funciones indicadas y de las que ellas llaman.
 *
 * @param {Iterable<string>|null} [names] null: toda la biblioteca.
 * @param {string} [rules] cómo se llaman en el programa las reglas de los valores
 * @param {{ hasPointers?: boolean }} [options] `hasPointers`: el programa usa la memoria
 * @returns {{ source: string, imports: ReadonlySet<string> }}
 */
export function buildStandardFunctions(names = null, rules = "values", { hasPointers = false } = {}) {
    const selected = names == null
        ? new Set(FUNCTIONS.keys())
        : withDependencies(names);
    const imports = new Set();
    const blocks = [];

    for (const { title, functions } of SECTIONS) {
        const included = functions.filter(item => selected.has(item.name));

        if (included.length > 0) {
            blocks.push(`// ${title}`, ...included.map(item => item.source(rules, hasPointers)));
            included.forEach(item => item.imports?.forEach(name => imports.add(name)));
        }
    }

    return {
        source: blocks.length === 0 ? "" : blocks.join("\n\n") + "\n",
        imports
    };
}

function withDependencies(names) {
    const selected = new Set();
    const pending = [...names];

    while (pending.length > 0) {
        const name = pending.pop();

        if (!selected.has(name) && FUNCTIONS.has(name)) {
            selected.add(name);
            pending.push(...FUNCTIONS.get(name).uses ?? []);
        }
    }

    return selected;
}
