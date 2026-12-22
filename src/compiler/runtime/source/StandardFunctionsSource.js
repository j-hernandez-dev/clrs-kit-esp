import { StandardFunctionName as S } from "../../../standard-library/LibraryNames.js";

/**
 * Implementaciones emitidas de la biblioteca estándar; el catálogo no depende
 * de ellas. Cada programa lleva solo las que usa.
 *
 * `uses`: otras funciones de la biblioteca a las que llama la implementación.
 * `imports`: nombres de `fs/promises` que necesita.
 */
const SECTIONS = Object.freeze([
    {
        title: "FILES",
        functions: [
            { name: S.READ_FILE, imports: ["readFile"], source: `async function ${S.READ_FILE}(ruta) {
    try {
        return await readFile(ruta, 'utf8');
    } catch (err) {
        if (err.code === 'ENOENT') {
            return "";
        }
        throw err;
    }
}` },
            { name: S.FILE_EXISTS, imports: ["stat"], source: `async function ${S.FILE_EXISTS}(ruta) {
    try {
        return (await stat(ruta)).isFile();
    } catch {
        return false;
    }
}` },
            { name: S.FILE_SIZE, imports: ["stat"], source: `async function ${S.FILE_SIZE}(ruta) {
    try {
        return (await stat(ruta)).size;
    } catch (err) {
        if (err.code === 'ENOENT') {
            return 0;
        }
        throw err;
    }
}` },
            { name: S.CREATE_FILE, imports: ["writeFile"], source: `async function ${S.CREATE_FILE}(ruta) {
    await writeFile(ruta, "");
}` },
            { name: S.WRITE_FILE, imports: ["appendFile"], source: `async function ${S.WRITE_FILE}(ruta, contenido) {
    await appendFile(ruta, contenido, "utf8");
}` },
            { name: S.DELETE_FILE, imports: ["unlink"], source: `async function ${S.DELETE_FILE}(ruta) {
    try {
        await unlink(ruta);
    } catch (err) {
        if (err.code !== "ENOENT") {
            throw err;
        }
    }
}` }
        ]
    },
    {
        title: "MATH",
        functions: [
            { name: S.ABSOLUTE, source: `async function ${S.ABSOLUTE}(x) {
    return Math.abs(x);
}` },
            { name: S.MINIMUM, source: `async function ${S.MINIMUM}(a, b) {
    return Math.min(a, b);
}` },
            { name: S.MAXIMUM, source: `async function ${S.MAXIMUM}(a, b) {
    return Math.max(a, b);
}` },
            { name: S.ROUND, source: `async function ${S.ROUND}(decimal) {
    return Math.round(decimal);
}` },
            { name: S.FLOOR, source: `async function ${S.FLOOR}(decimal) {
    return Math.floor(decimal);
}` },
            { name: S.SQUARE_ROOT, source: `async function ${S.SQUARE_ROOT}(x) {
    return Math.sqrt(x);
}` },
            { name: S.CUBE_ROOT, source: `async function ${S.CUBE_ROOT}(x) {
    return Math.cbrt(x);
}` },
            { name: S.EXPONENTIAL, source: `async function ${S.EXPONENTIAL}(x) {
    return Math.exp(x);
}` },
            { name: S.NATURAL_LOG, source: `async function ${S.NATURAL_LOG}(x) {
    return Math.log(x);
}` },
            { name: S.LOG10, source: `async function ${S.LOG10}(x) {
    return Math.log10(x);
}` },
            { name: S.LOG2, source: `async function ${S.LOG2}(x) {
    return Math.log2(x);
}` },
            { name: S.SINE, source: `async function ${S.SINE}(x) {
    return Math.sin(x);
}` },
            { name: S.COSINE, source: `async function ${S.COSINE}(x) {
    return Math.cos(x);
}` },
            { name: S.TANGENT, source: `async function ${S.TANGENT}(x) {
    return Math.tan(x);
}` },
            { name: S.ARCSINE, source: `async function ${S.ARCSINE}(x) {
    return Math.asin(x);
}` },
            { name: S.ARCCOSINE, source: `async function ${S.ARCCOSINE}(x) {
    return Math.acos(x);
}` },
            { name: S.TO_RADIANS, source: `async function ${S.TO_RADIANS}(x) {
    return x * (Math.PI / 180);
}` },
            { name: S.TO_DEGREES, source: `async function ${S.TO_DEGREES}(x) {
    return x * (180 / Math.PI);
}` },
            { name: S.PI, source: `async function ${S.PI}() {
    return Math.PI;
}` },
            { name: S.E, source: `async function ${S.E}() {
    return Math.E;
}` },
            { name: S.RANDOM, source: `async function ${S.RANDOM}(min, max) {
    if (min === undefined || max === undefined) {
        return Math.random();
    }
    return Math.random() * (max - min) + min;
}` },
            { name: S.MEAN, uses: [S.SUM], source: `async function ${S.MEAN}(x) {
    const suma = await ${S.SUM}(x);
    return suma / x.length;
}` },
            { name: S.SUM, source: `async function ${S.SUM}(x) {
    return x.reduce((acc, val) => acc + val, 0);
}` },
            { name: S.MEDIAN, source: `async function ${S.MEDIAN}(x) {
    const sorted = [...x].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);

    if (sorted.length % 2 === 0) {
        return (sorted[mid - 1] + sorted[mid]) / 2;
    }
    return sorted[mid];
}` },
            { name: S.VARIANCE, uses: [S.MEAN], source: `async function ${S.VARIANCE}(x) {
    const prom = await ${S.MEAN}(x);
    return ${S.MEAN}(x.map(v => (v - prom) ** 2));
}` }
        ]
    },
    {
        title: "STRINGS",
        functions: [
            { name: S.LENGTH, source: `async function ${S.LENGTH}(estructura) {
    return estructura.length;
}` },
            { name: S.CHARACTER_AT, source: `async function ${S.CHARACTER_AT}(cadena, posicion) {
    return cadena.charAt(posicion);
}` },
            { name: S.SUBSTRING, source: `async function ${S.SUBSTRING}(cadena, inicio, fin) {
    return cadena.slice(inicio, fin);
}` },
            { name: S.TO_UPPERCASE, source: `async function ${S.TO_UPPERCASE}(cadena) {
    return cadena.toUpperCase();
}` },
            { name: S.TO_LOWERCASE, source: `async function ${S.TO_LOWERCASE}(cadena) {
    return cadena.toLowerCase();
}` },
            { name: S.TRIM, source: `async function ${S.TRIM}(cadena) {
    return cadena.trim();
}` },
            { name: S.REPLACE, source: `async function ${S.REPLACE}(cadena, viejo, nuevo) {
    return cadena.replaceAll(viejo, nuevo);
}` },
            { name: S.SPLIT, source: `async function ${S.SPLIT}(cadena, separador) {
    return cadena.split(separador);
}` },
            { name: S.IS_NUMERIC_STRING, source: `async function ${S.IS_NUMERIC_STRING}(cadena) {
    return !isNaN(cadena) && String(cadena).trim() !== "";
}` },
            { name: S.IS_EMPTY, source: `async function ${S.IS_EMPTY}(cadena) {
    return cadena.length === 0;
}` },
            { name: S.STARTS_WITH, source: `async function ${S.STARTS_WITH}(cadena, texto) {
    return cadena.startsWith(texto);
}` },
            { name: S.ENDS_WITH, source: `async function ${S.ENDS_WITH}(cadena, texto) {
    return cadena.endsWith(texto);
}` }
        ]
    },
    {
        title: "ARRAY",
        functions: [
            { name: S.APPEND, source: `async function ${S.APPEND}(arreglo, valor) {
    arreglo.push(valor);
    return arreglo;
}` },
            { name: S.REMOVE, source: `function ${S.REMOVE}(arreglo, indice) {
    arreglo.splice(indice, 1);
    return arreglo;
}` },
            { name: S.INSERT, source: `function ${S.INSERT}(arreglo, indice, valor) {
    arreglo.splice(indice, 0, valor);
    return arreglo;
}` },
            { name: S.INDEX_OF, source: `function ${S.INDEX_OF}(arreglo, valor) {
    return arreglo.indexOf(valor);
}` },
            { name: S.CONTAINS, source: `function ${S.CONTAINS}(arreglo, valor) {
    return arreglo.includes(valor);
}` },
            { name: S.SORT, source: `function ${S.SORT}(arreglo) {
    arreglo.sort((a, b) => {
        if (typeof a === "number" && typeof b === "number") {
            return a - b;
        }

        return String(a).localeCompare(String(b));
    });

    return arreglo;
}` },
            { name: S.REVERSE, source: `async function ${S.REVERSE}(arreglo) {
    return arreglo.reverse();
}` },
            { name: S.COPY, source: `async function ${S.COPY}(arreglo) {
    return arreglo.slice();
}` },
            { name: S.JOIN, source: `async function ${S.JOIN}(arreglo, separador) {
    return arreglo.join(separador);
}` }
        ]
    },
    {
        title: "TYPES",
        functions: [
            { name: S.IS_NUMBER, source: `async function ${S.IS_NUMBER}(valor) {
    return typeof valor === "number";
}` },
            { name: S.IS_STRING, source: `async function ${S.IS_STRING}(valor) {
    return typeof valor === "string";
}` },
            { name: S.IS_BOOLEAN, source: `async function ${S.IS_BOOLEAN}(valor) {
    return typeof valor === "boolean";
}` },
            { name: S.TO_STRING, source: `async function ${S.TO_STRING}(valor) {
    return valor.toString();
}` },
            { name: S.TO_NUMBER, source: `async function ${S.TO_NUMBER}(valor) {
    return Number(valor);
}` },
            { name: S.TO_BOOLEAN, source: `async function ${S.TO_BOOLEAN}(valor) {
    return Boolean(valor);
}` }
        ]
    },
    {
        title: "ERROR",
        functions: [
            { name: S.THROW_ERROR, source: `async function ${S.THROW_ERROR}(mensaje) {
    const error = new Error(mensaje);
    error.name = "CLRSUserError";
    throw error;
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
 * @returns {{ source: string, imports: ReadonlySet<string> }}
 */
export function buildStandardFunctions(names = null) {
    const selected = names == null
        ? new Set(FUNCTIONS.keys())
        : withDependencies(names);
    const imports = new Set();
    const blocks = [];

    for (const { title, functions } of SECTIONS) {
        const included = functions.filter(item => selected.has(item.name));

        if (included.length > 0) {
            blocks.push(`// ${title}`, ...included.map(item => item.source));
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
