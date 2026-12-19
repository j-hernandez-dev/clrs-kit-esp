import { Worker } from "node:worker_threads";
import {
    checkRandomProgram, DIFFERENTIAL_INPUTS, generateRandomProgram, generateRandomRecursiveProgram
} from "./RandomProgramDifferential.js";

const generators = { ciclos: generateRandomProgram, recursion: generateRandomRecursiveProgram };

// Ambos generadores usan estado uint32. El cero, los desbordamientos y los
// rangos vacíos no deben presentarse como campañas independientes.
export function validateRange(seed, count) {
    if (!Number.isSafeInteger(seed) || seed < 1 || !Number.isSafeInteger(count) ||
        count < 1 || count > 10000 || seed + count - 1 > 0xffffffff) {
        throw new RangeError("Se requieren semillas positivas de 32 bits y entre 1 y 10000 casos por familia.");
    }
}

export function samplingPlan(seed, count) {
    validateRange(seed, count);
    const tasks = [];
    for (const [family, generate] of Object.entries(generators)) {
        const sources = new Map();
        for (let index = seed; index < seed + count; index++) {
            const program = generate(index);
            const existing = sources.get(program.source);
            if (existing) {
                existing.seeds.push(index);
            } else {
                const task = { family, seeds: [index], program };
                sources.set(program.source, task);
                tasks.push(task);
            }
        }
    }
    return tasks;
}

export async function runSample(tasks) {
    const rows = [];
    for (const { family, seeds, program } of tasks) {
        try {
            const { checked, runs, claims, inconclusive, findings, errors } = await checkRandomProgram(program);
            if (checked + inconclusive.length + findings.length !== claims.length * DIFFERENTIAL_INPUTS.length) {
                throw new Error("Faltan contrastes del programa.");
            }
            rows.push({ family, seeds, checked, runs, claims: claims.length, inconclusive, findings, errors });
        } catch (error) {
            rows.push({ family, seeds, errors: [{ reason: error.message }] });
        }
    }
    return rows;
}

function workerBatch(tasks) {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL("../../scripts/complexity/sample-worker.mjs", import.meta.url),
            { workerData: tasks, execArgv: [] });
        let rows;
        worker.once("error", reject);
        worker.once("message", result => { rows = result; });
        worker.once("exit", code => {
            if (code !== 0 || rows?.length !== tasks.length) {
                reject(new Error("El proceso de muestreo no completó su lote: " + code));
            } else {
                resolve(rows);
            }
        });
    });
}

// El reparto sólo cambia el tiempo de ejecución. Se restituye el orden de
// primera aparición antes de agrupar; los fallos no eliminan semillas.
export async function differentialSample({ seed, count, jobs = 1 }) {
    if (!Number.isSafeInteger(jobs) || jobs < 1 || jobs > 8) {
        throw new RangeError("El número de procesos de muestreo debe estar entre 1 y 8.");
    }
    const tasks = samplingPlan(seed, count);
    const batches = Array.from({ length: Math.min(jobs, tasks.length) }, () => []);
    tasks.forEach((task, i) => batches[i % batches.length].push(task));
    const results = await Promise.all(batches.map(jobs === 1 ? runSample : workerBatch));
    const rows = tasks.map((_, i) => results[i % batches.length][Math.floor(i / batches.length)]);
    return Object.fromEntries(Object.keys(generators).map(name =>
        [name, summarizeSample(rows.filter(row => row.family === name))]));
}

export function summarizeSample(rows) {
    const group = {
        seeds: 0, distinct: rows.length, withClaims: 0, compared: 0, checked: 0,
        runs: { returned: 0, exhausted: 0, error: 0 },
        inconclusive: {}, examples: {}, contradictions: 0, errors: 0, failures: []
    };
    for (const row of rows) {
        group.seeds += row.seeds.length;
        if (row.claims) group.withClaims++;
        if (row.checked || row.findings?.length) group.compared++;
        group.checked += row.checked ?? 0;
        group.contradictions += row.findings?.length ?? 0;
        group.errors += row.errors.length;
        for (const key of Object.keys(group.runs)) group.runs[key] += row.runs?.[key] ?? 0;
        for (const { code, family, claim } of row.inconclusive ?? []) {
            group.inconclusive[code] = (group.inconclusive[code] ?? 0) + 1;
            group.examples[code] ??= { seed: row.seeds[0], family, claim };
        }
        if (row.findings?.length || row.errors.length) {
            group.failures.push({ seeds: row.seeds, findings: row.findings ?? [], errors: row.errors });
        }
    }
    return group;
}
