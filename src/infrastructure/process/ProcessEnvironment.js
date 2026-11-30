const NODE_PRELOAD_ENV = Object.freeze(["NODE_OPTIONS", "NODE_PATH", "ELECTRON_RUN_AS_NODE"]);
const SESSION_ENV = Object.freeze([
    "CLRS_TRACE_FILE", "CLRS_CONTROL_FILE", "CLRS_TEST_MODE", "CLRS_TEST_DEBUG",
    "CLRS_TEST_SEED", "CLRS_TEST_INPUT_FILE"
]);
const TEST_ENV = Object.freeze([
    "SYSTEMROOT", "COMSPEC", "PATHEXT", "PATH", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE"
]);
const TEST_GUI_ENV = Object.freeze([
    "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS", "XDG_DATA_DIRS"
]);

/** Los programas interactivos conservan su entorno de usuario sin precargas del host. */
export function createProgramEnvironment(source = process.env, overrides = {}, platform = process.platform) {
    const entries = new Map();
    for (const [key, value] of [...Object.entries(source), ...Object.entries(overrides)]) {
        const upper = key.toUpperCase();
        if (NODE_PRELOAD_ENV.includes(upper)) { continue; }
        const identity = platform === "win32" ? upper : key;
        const outputKey = platform === "win32" && (SESSION_ENV.includes(upper) || upper === "CLRS_DEBUG") ? upper : key;
        if (typeof value === "string") { entries.set(identity, [outputKey, value]); }
        else { entries.delete(identity); }
    }
    return Object.fromEntries(entries.values());
}

/** VS Code interpreta null como eliminación del entorno que hereda la terminal. */
export function createTerminalEnvironment(source = process.env, overrides = {}, platform = process.platform) {
    const excluded = [...NODE_PRELOAD_ENV, ...SESSION_ENV];
    const present = platform === "win32" ? [] : Object.keys(source).filter(key => excluded.includes(key.toUpperCase()));
    return { ...Object.fromEntries([...excluded, ...present].map(key => [key, null])), ...overrides };
}

/** Las pruebas usan una lista de entorno más estrecha; nunca heredan otra traza. */
export function createTestProcessEnvironment(source, { seed, tracePath, gui = false, platform = process.platform }) {
    const allowed = gui ? [...TEST_ENV, ...TEST_GUI_ENV] : TEST_ENV;
    const environment = {};
    for (const [key, value] of Object.entries(source ?? {})) {
        const normalized = platform === "win32" ? key.toUpperCase() : key;
        if (typeof value === "string" && (allowed.includes(normalized) ||
            (platform !== "win32" && (key === "SystemRoot" || key === "ComSpec" || key === "Path")))) {
            environment[normalized] = value;
        }
    }
    return {
        ...environment,
        LANG: "C",
        LC_ALL: "C",
        CLRS_TEST_MODE: "1",
        CLRS_TEST_SEED: String(seed),
        CLRS_TRACE_FILE: tracePath
    };
}

/** La prueba depurada tiene el mismo filtro, con sus canales explícitos de DAP. */
export function createDebugTestProcessEnvironment(source, gui) {
    const environment = createTestProcessEnvironment(source, {
        gui,
        seed: source.CLRS_TEST_SEED ?? "0",
        tracePath: source.CLRS_TRACE_FILE
    });
    for (const key of ["CLRS_CONTROL_FILE", "CLRS_TEST_INPUT_FILE", "CLRS_DEBUG"]) {
        if (typeof source[key] === "string") { environment[key] = source[key]; }
    }
    environment.CLRS_TEST_DEBUG = "1";
    return environment;
}
