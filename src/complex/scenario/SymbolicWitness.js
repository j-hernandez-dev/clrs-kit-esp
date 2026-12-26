import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { evaluatedEntries } from "../ir/ExpressionEvaluation.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { lengthSymbol, StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { INDEX_SYMBOL } from "./Facts.js";
import {
    addAffine,
    constantAffine,
    isConstant,
    scaleAffine,
    subtractAffine,
    symbolAffine
} from "../algebra/AffineForm.js";
import { toAffine } from "./AffineReading.js";
import { nameTable } from "../algebra/NameTable.js";

// El presupuesto limita propuestas, no la evaluación posterior de un testigo.
// Nunca se recortan las condiciones reales del programa.
const MAX_GUARDS = 24;
const MAX_INPUTS = 8;
const MAX_FAMILIES = 12;
const ZERO = constantAffine(0);
const integerForm = form => form && Number.isSafeInteger(form.constant) &&
    Object.values(form.coefficients).every(Number.isSafeInteger);

function substitute(form, resolve) {
    if (!integerForm(form)) return null;
    let result = constantAffine(form.constant);
    for (const [name, factor] of Object.entries(form.coefficients)) {
        const value = resolve(name);
        if (!value) return null;
        result = addAffine(result, scaleAffine(value, factor));
        if (!integerForm(result)) return null;
    }
    return result;
}

// Extensión de toAffine para elementos de arreglos: una misma familia
// define A[k] para TODA posición, no por ocurrencia de una lectura.
function formOf(source, cell) {
    const node = unwrapGroup(source);
    if (node?.type === T.ACCESS && node.indexes.length === 1) {
        return cell(node.identifier.name, node.indexes[0]);
    }
    if (node?.type !== T.BINARY_EXPRESSION) return toAffine(node);
    const left = formOf(node.left, cell);
    const right = formOf(node.right, cell);
    if (!integerForm(left) || !integerForm(right)) return null;
    if (node.operator === "+") return addAffine(left, right);
    if (node.operator === "-") return subtractAffine(left, right);
    if (node.operator !== "*") return null;
    if (isConstant(left)) return scaleAffine(right, left.constant);
    if (isConstant(right)) return scaleAffine(left, right.constant);
    return null;
}

function evaluateTerm(node, context, values) {
    const replace = name => values.scalars.get(name) ?? symbolAffine(name);
    const form = formOf(node, (name, at) => {
        const family = values.arrays.get(name);
        if (!family) return null;
        const index = context.affineOf(at);
        return substitute(family, symbol => symbol === INDEX_SYMBOL ? index : symbolAffine(symbol));
    });
    return form && substitute(context.substitute(form), replace);
}

function labelOf(form) {
    const parts = Object.keys(form.coefficients).sort().map(key => {
        const factor = form.coefficients[key];
        return (factor === 1 ? "" : factor === -1 ? "-" : factor + "·") + (key === INDEX_SYMBOL ? "posición" : key);
    });

    if (form.constant || !parts.length) parts.push(String(form.constant));
    return parts.join(" + ").replaceAll("+ -", "- ");
}

function describe(values) {
    return [
        ...[...values.scalars].map(([name, value]) => name + " = " + labelOf(value)),
        ...[...values.arrays].map(([name, value]) => name + "[posición] = " + labelOf(value)),
        ...[...values.flags].map(([name, value]) => name + " = " + (value ? "VERDAD" : "FALSO"))
    ].sort().join(", ");
}

// Parámetros que el programa no escribe, ni usa como medida, dirección
// de memoria o argumento de una llamada opaca. No se especializa n = m.
function domain(fn, facts) {
    const scalars = new Set([...facts.valueParameters, ...facts.freeScalars]);
    const arrays = new Set((fn.parameters ?? []).filter(parameter => parameter.dimensions?.length === 1)
        .map(parameter => parameter.identifier.name)
        .filter(name => facts.orderedArrays.has(name) && facts.poolArrays.has(name)));
    const guards = [];
    const restricted = new Set();
    const dependencies = new Map();
    const visit = (node, sensitive = false, assigned = null) => {
        if (!node || typeof node !== "object") return;
        if (node.type === T.ACCESS) scalars.delete(node.identifier.name);
        if (node.type === T.IDENTIFIER) {
            if (sensitive) restricted.add(node.name);
            if (assigned) dependencies.get(assigned).add(node.name);
        }
        if (node.type === T.ASSIGNMENT && node.left.type === T.ACCESS) arrays.delete(node.left.identifier.name);
        if (node.type === T.FUNCTION_CALL && node.identifier.name === S.LENGTH) {
            scalars.delete(unwrapGroup(node.arguments[0])?.name);
            // El índice puede depender de la longitud sin depender de los datos.
            if (node.arguments[0]?.type === T.IDENTIFIER) return;
        }
        if (node.condition && guards.length < MAX_GUARDS) guards.push(node.condition);
        for (const [key, item] of evaluatedEntries(node)) {
            if (key === "location") continue;
            let target = assigned;
            if (node.type === T.ASSIGNMENT && key === "right") {
                target = node.left.identifier?.name ?? node.left.name;
                if (!dependencies.has(target)) dependencies.set(target, new Set());
            }
            const divisor = node.type === T.BINARY_EXPRESSION && key === "right" &&
                (node.operator === "/" || node.operator === "%");
            visit(item, sensitive || divisor || key === "indexes" || (node.type === T.FUNCTION_CALL &&
                key === "arguments" && node.identifier.name !== S.LENGTH), target);
        }
    };
    visit(fn.body);
    // El iterador de Set visita también los nombres incorporados. Así se
    // excluye x en t = x; A[t], aun con varias copias y ciclos de asignación.
    for (const name of restricted) {
        scalars.delete(name);
        arrays.delete(name);
        for (const source of dependencies.get(name) ?? []) restricted.add(source);
    }
    const measures = new Set([...facts.sizeParameters, ...[...arrays].map(lengthSymbol)]);
    return { scalars, arrays, flags: facts.freeFlags, measures, guards };
}

const targets = new Map([
    ["==", [0, 1]], ["!=", [1, 0]], ["<", [-1, 0]],
    [">", [1, 0]], ["<=", [0, 1]], [">=", [0, -1]]
]);

function collectAtoms(guard, atoms, inputs, positive = true) {
    if (atoms.length >= MAX_GUARDS) return;
    const node = unwrapGroup(guard);
    if (node.type === T.LOGICAL_NOT) {
        collectAtoms(node.operand, atoms, inputs, !positive);
    } else if (node.type === T.LOGICAL_EXPRESSION) {
        collectAtoms(node.left, atoms, inputs, positive);
        collectAtoms(node.right, atoms, inputs, positive);
    } else if (node.type === T.IDENTIFIER && inputs.flags.has(node.name)) {
        atoms.push({ flag: node.name, positive });
    } else if (node.type === T.BINARY_EXPRESSION && targets.has(node.operator)) {
        const reads = new Map();
        const delta = cell => {
            const a = formOf(node.left, cell);
            const b = formOf(node.right, cell);
            return integerForm(a) && integerForm(b) ? subtractAffine(a, b) : null;
        };
        const form = delta((name, at) => {
            if (!inputs.arrays.has(name)) return null;
            reads.set(name, unwrapGroup(at));
            return symbolAffine(name);
        });
        if (!integerForm(form)) return;
        const names = Object.keys(form.coefficients).filter(name =>
            inputs.scalars.has(name) || reads.has(name));
        if (names.length) atoms.push({ form, names, reads, positive, operator: node.operator });
        // Si dos accesos a A cancelan el término constante, probar A[k]=p·k.
        // La diferencia A[i+d]-A[i] se vuelve d·p sin elegir un i concreto.
        if (reads.size === 1 && isConstant(form)) {
            const [array] = reads.keys();
            const unit = delta((name, index) => toAffine(index));
            if (integerForm(unit) && isConstant(unit) && unit.constant !== form.constant) {
                const step = unit.constant - form.constant;
                atoms.push({ slope: array, step, form, positive, operator: node.operator });
            }
        }
    }
}

function divided(value, divisor) {
    if (!integerForm(value) || !Number.isSafeInteger(divisor) || !divisor) return null;
    const coefficients = nameTable();
    for (const name in value.coefficients) {
        coefficients[name] = value.coefficients[name] / divisor;
    }
    const result = { coefficients, constant: value.constant / divisor };
    return integerForm(result) ? result : null;
}

// Resolver una frontera afín sólo propone valores. Las desigualdades se
// deciden después sobre la MISMA asignación en todo el árbol de ejecución.
function propose(atom, truth, values, inputs, reverse) {
    const positive = truth === atom.positive;
    if (atom.flag) {
        values.flags.set(atom.flag, positive);
        return;
    }
    const target = targets.get(atom.operator)[positive ? 0 : 1];
    const { form } = atom;
    if (atom.slope) {
        const p = (target - form.constant) / atom.step;
        if (Number.isSafeInteger(p)) values.arrays.set(atom.slope, scaleAffine(symbolAffine(INDEX_SYMBOL), p));
        return;
    }
    // En una cadena a < b < c, extender la asignación conocida antes
    // de sobrescribir un valor que ya satisface una comparación.
    const bound = key => values.scalars.has(key) || values.arrays.has(key);
    const names = [...atom.names];
    if (reverse) names.reverse();
    names.sort((a, b) => Number(bound(a)) - Number(bound(b)));
    for (const name of names) {
        const index = atom.reads.get(name);
        const rest = substitute(form, key => {
            if (key === name) return ZERO;
            if (inputs.measures.has(key)) return symbolAffine(key);
            if (inputs.scalars.has(key)) return values.scalars.get(key) ?? ZERO;
            if (atom.reads.has(key)) return values.arrays.get(key) ?? ZERO;
            if (index?.type === T.IDENTIFIER && index.name === key) return symbolAffine(INDEX_SYMBOL);
            return null;
        });
        if (!rest) continue;
        const result = divided(subtractAffine(constantAffine(target), rest), form.coefficients[name]);
        if (!result || (!index && INDEX_SYMBOL in result.coefficients)) continue;
        for (const other of names) {
            const map = atom.reads.has(other) ? values.arrays : values.scalars;
            if (!map.has(other)) map.set(other, ZERO);
        }
        (index ? values.arrays : values.scalars).set(name, result);
        return;
    }
}

/**
 * Familias constructivas y acotadas. Un objetivo incompatible puede no
 * producir nada útil, pero nunca se asume verdadero ni se poda un camino
 * por no haber encontrado un testigo. La búsqueda no enumera productos.
 */
export function symbolicFamilies(fn, facts) {
    if (!fn?.body || (!facts.valueParameters.size && !facts.freeScalars.size &&
        !facts.orderedArrays.size && facts.freeFlags.size < 2)) return [];
    const inputs = domain(fn, facts);
    const groups = [];
    for (const guard of inputs.guards) {
        const atoms = [];
        collectAtoms(guard, atoms, inputs);
        if (atoms.length) groups.push(atoms);
    }
    if (!groups.length) return [];
    const all = groups.flat().slice(0, MAX_GUARDS);
    if (all.every(atom => atom.flag) && inputs.flags.size < 2) return [];
    const families = new Map();
    function attempt(atoms, truth, reverse, zero = false) {
        const values = { scalars: new Map(), arrays: new Map(), flags: new Map() };
        for (const atom of atoms) propose(atom, truth, values, inputs, reverse);
        if (values.scalars.size + values.arrays.size + values.flags.size > MAX_INPUTS) return;
        if (zero) {
            for (const map of [values.scalars, values.arrays]) for (const name of map.keys()) map.set(name, ZERO);
        }
        const label = describe(values);
        if (!label || families.has(label)) return;
        families.set(label, {
            label,
            flag: name => values.flags.get(name) ?? null,
            term: (node, context) => evaluateTerm(node, context, values)
        });
    }
    for (const group of [all, ...groups]) {
        for (const desired of [true, false]) {
            attempt(group, desired, false);
            if (families.size >= MAX_FAMILIES) return [...families.values()];
            if (group.length > 1) attempt([...group].reverse(), desired, true);
            if (families.size >= MAX_FAMILIES) return [...families.values()];
        }
        if (group === all) attempt(group, true, false, true);
        if (families.size >= MAX_FAMILIES) break;
    }
    return [...families.values()];
}
