import { StandardFunctionName as S } from "../../../standard-library/LibraryNames.js";
// Implementaciones emitidas de la biblioteca; el catálogo no depende de ellas.
export const standardFunctionsSource = `// FILES

async function ${S.READ_FILE}(ruta) {
    try {
        return await readFile(ruta, 'utf8');
    } catch (err) {
        if (err.code === 'ENOENT') {
            return "";
        }
        throw err;
    }
}

async function ${S.FILE_EXISTS}(ruta) {
    try {
        return (await stat(ruta)).isFile();
    } catch {
        return false;
    }
}

async function ${S.FILE_SIZE}(ruta) {
    try {
        return (await stat(ruta)).size;
    } catch (err) {
        if (err.code === 'ENOENT') {
            return 0;
        }
        throw err;
    }
}

async function ${S.CREATE_FILE}(ruta) {
    await writeFile(ruta, "");
}

async function ${S.WRITE_FILE}(ruta, contenido) {
    await appendFile(ruta, contenido, "utf8");
}

async function ${S.DELETE_FILE}(ruta) {
    try {
        await unlink(ruta);
    } catch (err) {
        if (err.code !== "ENOENT") {
            throw err;
        }
    }
}

// MATH

async function ${S.ABSOLUTE}(x) {
    return Math.abs(x);
}

async function ${S.MINIMUM}(a, b) {
    return Math.min(a, b);
}

async function ${S.MAXIMUM}(a, b) {
    return Math.max(a, b);
}

async function ${S.ROUND}(decimal) {
    return Math.round(decimal);
}

async function ${S.FLOOR}(decimal) {
    return Math.floor(decimal);
}

async function ${S.SQUARE_ROOT}(x) {
    return Math.sqrt(x);
}

async function ${S.CUBE_ROOT}(x) {
    return Math.cbrt(x);
}

async function ${S.EXPONENTIAL}(x) {
    return Math.exp(x);
}

async function ${S.NATURAL_LOG}(x) {
    return Math.log(x);
}

async function ${S.LOG10}(x) {
    return Math.log10(x);
}

async function ${S.LOG2}(x) {
    return Math.log2(x);
}

async function ${S.SINE}(x) {
    return Math.sin(x);
}

async function ${S.COSINE}(x) {
    return Math.cos(x);
}

async function ${S.TANGENT}(x) {
    return Math.tan(x);
}

async function ${S.ARCSINE}(x) {
    return Math.asin(x);
}

async function ${S.ARCCOSINE}(x) {
    return Math.acos(x);
}

async function ${S.TO_RADIANS}(x) {
    return x * (Math.PI / 180);
}

async function ${S.TO_DEGREES}(x) {
    return x * (180 / Math.PI);
}

async function ${S.PI}() {
    return Math.PI;
}

async function ${S.E}() {
    return Math.E;
}

async function ${S.RANDOM}(min, max) {
    if (min === undefined || max === undefined) {
        return Math.random();
    }
    return Math.random() * (max - min) + min;
}

async function ${S.MEAN}(x) {
    const suma = await ${S.SUM}(x);
    return suma / x.length;
}

async function ${S.SUM}(x) {
    return x.reduce((acc, val) => acc + val, 0);
}

async function ${S.MEDIAN}(x) {
    const sorted = [...x].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);

    if (sorted.length % 2 === 0) {
        return (sorted[mid - 1] + sorted[mid]) / 2;
    }
    return sorted[mid];
}

async function ${S.VARIANCE}(x) {
    const prom = await ${S.MEAN}(x);
    return ${S.MEAN}(x.map(v => (v - prom) ** 2));
}

// STRINGS

async function ${S.LENGTH}(estructura) {
    return estructura.length;
}

async function ${S.CHARACTER_AT}(cadena, posicion) {
    return cadena.charAt(posicion);
}

async function ${S.SUBSTRING}(cadena, inicio, fin) {
    return cadena.slice(inicio, fin);
}

async function ${S.TO_UPPERCASE}(cadena) {
    return cadena.toUpperCase();
}

async function ${S.TO_LOWERCASE}(cadena) {
    return cadena.toLowerCase();
}

async function ${S.TRIM}(cadena) {
    return cadena.trim();
}

async function ${S.REPLACE}(cadena, viejo, nuevo) {
    return cadena.replaceAll(viejo, nuevo);
}

async function ${S.SPLIT}(cadena, separador) {
    return cadena.split(separador);
}

async function ${S.IS_NUMERIC_STRING}(cadena) {
    return !isNaN(cadena) && String(cadena).trim() !== "";
}

async function ${S.IS_EMPTY}(cadena) {
    return cadena.length === 0;
}

async function ${S.STARTS_WITH}(cadena, texto) {
    return cadena.startsWith(texto);
}

async function ${S.ENDS_WITH}(cadena, texto) {
    return cadena.endsWith(texto);
}

// ARRAY

async function ${S.APPEND}(arreglo, valor) {
    arreglo.push(valor);
    return arreglo;
}

function ${S.REMOVE}(arreglo, indice) {
    arreglo.splice(indice, 1);
    return arreglo;
}

function ${S.INSERT}(arreglo, indice, valor) {
    arreglo.splice(indice, 0, valor);
    return arreglo;
}

function ${S.INDEX_OF}(arreglo, valor) {
    return arreglo.indexOf(valor);
}

function ${S.CONTAINS}(arreglo, valor) {
    return arreglo.includes(valor);
}

function ${S.SORT}(arreglo) {
    arreglo.sort((a, b) => {
        if (typeof a === "number" && typeof b === "number") {
            return a - b;
        }

        return String(a).localeCompare(String(b));
    });

    return arreglo;
}

async function ${S.REVERSE}(arreglo) {
    return arreglo.reverse();
}

async function ${S.COPY}(arreglo) {
    return arreglo.slice();
}

async function ${S.JOIN}(arreglo, separador) {
    return arreglo.join(separador);
}

// TYPES

async function ${S.IS_NUMBER}(valor) {
    return typeof valor === "number";
}

async function ${S.IS_STRING}(valor) {
    return typeof valor === "string";
}

async function ${S.IS_BOOLEAN}(valor) {
    return typeof valor === "boolean";
}

async function ${S.TO_STRING}(valor) {
    return valor.toString();
}

async function ${S.TO_NUMBER}(valor) {
    return Number(valor);
}

async function ${S.TO_BOOLEAN}(valor) {
    return Boolean(valor);
}

// ERROR

async function ${S.THROW_ERROR}(mensaje) {
    const error = new Error(mensaje);
    error.name = "CLRSUserError";
    throw error;
}
`;
