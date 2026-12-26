/** Contratos de datos puros: importar este módulo no carga GTK ni instala paquetes. */
export function freezeGuiContract(value) {
    if (value !== null && typeof value === "object") {
        for (const child of Object.values(value)) {
            freezeGuiContract(child);
        }
        Object.freeze(value);
    }
    return value;
}

export const GUI_CONTRACT = freezeGuiContract({
    schemaVersion: 1,
    sourceRevision: "2026-09-09",
    capability: "gui",
    availability: "semantic-and-codegen",
    identity: {
        publicType: "string",
        scope: "programKey",
        nonEmpty: true,
        uniqueAcrossTypes: true,
        inferTypeFromId: false,
        exposeNativeObjects: false
    },
    detection: "resolved-standard-library-call",
    // Identidad CLRS, no clase GTK: dos componentes pueden usar la misma clase.
    profiles: {
        visual: { widget: true, toplevel: false },
        window: { widget: true, toplevel: true },
        resource: { widget: false, toplevel: false }
    },
    // Relaciones distintas: cada una valida y libera de otra forma.
    // Anclar admite ventanas: también son un widget que puede ser destino.
    relations: {
        contain: { related: "visual", changesParent: true, endsWith: "child-removal-or-parent-release" },
        associate: { related: "resource", changesParent: true, endsWith: "child-removal-or-parent-release" },
        anchor: { related: "widget", changesParent: false, endsWith: "target-release" },
        own: { related: "toplevel", changesParent: false, endsWith: "owner-release" }
    },
    session: {
        registry: "component-id-to-record",
        recordFields: ["id", "type", "gtk", "programKey"],
        nativeObjectsPrivate: true,
        applicationCount: 1,
        retainWhile: ["live-windows", "pending-operations"],
        cleanup: "all-resources-of-programKey",
        themeStoredOnComponents: false
    },
    callback: {
        functionArgumentIndex: 2,
        firstParameter: "component-id",
        referenceKind: "resolved-clrs-function",
        firstClassFunctions: false
    },
    theme: {
        scope: "session",
        initialMode: "sistema",
        overrideGtkByDefault: false,
        systemMode: "restore-initial-preference",
        preserveExplicitThemeName: true,
        publicCss: false,
        backend: "Gtk.Settings",
        unavailableErrorRequiresReliableDetection: true
    }
});

export const NODE_GTK_RUNTIME_DEPENDENCY = freezeGuiContract({
    name: "node-gtk",
    version: "4.1.1",
    supportedNodeMajors: [22, 24, 26],
    referenceNodeMajor: 22,
    namespace: "Gtk",
    namespaceVersion: "4.0",
    minimumGtkVersion: "4.10",
    loading: "lazy-esm-public-exports",
    installation: "private-on-demand",
    runtimeDirectory: ".runtime",
    packagesDirectory: "packages",
    cacheDirectory: "npm-cache",
    installSystemPackages: false
});

export const GUI_ENUMS = freezeGuiContract({
    orientation: ["horizontal", "vertical"],
    alignment: ["inicio", "centro", "fin", "rellenar"],
    justification: ["izquierda", "derecha", "centro", "rellenar"],
    wrap: ["ninguno", "caracter", "palabra", "palabra_caracter"],
    ellipsis: ["ninguno", "inicio", "medio", "fin"],
    position: ["izquierda", "derecha", "arriba", "abajo"],
    selection: ["ninguno", "unica", "explorar", "multiple"],
    scrollPolicy: ["automatico", "siempre", "nunca"],
    themeMode: ["sistema", "claro", "oscuro"],
    badgePosition: ["inicio", "fin"],
    cursor: ["normal", "puntero", "texto", "espera", "cruz", "mover", "prohibido"]
});

// Los dominios refinan valores CLRS existentes; no agregan tipos al lenguaje.
const string = { type: "string" };
const number = { type: "number", finite: true };
const integer = { ...number, integer: true };
const boolean = { type: "boolean" };
const nil = { type: "null" };
const scalar = { oneOf: [string, number, boolean, nil] };
const strings = { type: "array", items: string };
const menuOption = { ...string, minLength: 1, role: "menu-option" };
const routeStep = { ...string, minLength: 1, role: "route-step" };
const nodeKey = { ...string, minLength: 1, role: "node-key" };
const selection = { oneOf: [
    { ...integer, minimum: -1 },
    { type: "array", items: { ...integer, minimum: 0 } }
] };

export const GUI_DOMAINS = freezeGuiContract({
    string, number, integer, boolean, null: nil, scalar, strings,
    void: { type: "void" },
    value: { type: "clrs-value" },
    id: { ...string, minLength: 1, role: "component-id" },
    themeName: { ...string, minLength: 1, role: "theme-name" },
    groupKey: { ...string, minLength: 1, role: "group-key" },
    sectionTitle: { ...string, minLength: 1, role: "section-title" },
    menuOption,
    menuOptions: { type: "array", items: menuOption },
    routeStep,
    route: { type: "array", items: routeStep },
    nodeKey,
    nullableNodeKey: { oneOf: [nodeKey, nil] },
    nodeKeys: { type: "array", items: nodeKey },
    // [clave, padre, texto], con claves únicas y cada padre antes que sus hijos.
    nodes: { type: "array", items: { type: "array", tuple: [nodeKey, { oneOf: [nodeKey, nil] }, string] }, format: "tree-nodes" },
    nullableString: { oneOf: [string, nil] },
    nonNegative: { ...number, minimum: 0 },
    positive: { ...number, exclusiveMinimum: 0 },
    unit: { ...number, minimum: 0, maximum: 1 },
    natural: { ...integer, minimum: 0 },
    // Límites de GTK: con un número mayor, no hace el cambio o lo recorta sin avisar.
    spacing: { ...integer, minimum: 0, maximum: 32767 },
    textLength: { ...integer, minimum: 0, maximum: 65535 },
    positiveInteger: { ...integer, minimum: 1 },
    headingLevel: { ...integer, minimum: 1, maximum: 3 },
    naturalOrUnset: { ...integer, minimum: -1 },
    day: { ...integer, minimum: 1, maximum: 31 },
    date: { type: "array", tuple: [integer,
        { ...integer, minimum: 1, maximum: 12 },
        { ...integer, minimum: 1, maximum: 31 }], format: "calendar-date" },
    time: { oneOf: [[23, 59], [23, 59, 59]].map(limits => ({ type: "array",
        tuple: limits.map(maximum => ({ ...integer, minimum: 0, maximum })) })) },
    row: { type: "array", items: scalar },
    rows: { type: "array", items: { type: "array", items: scalar } },
    filters: { type: "array", items: { type: "array", tuple: [string, strings] } },
    selectionValue: selection,
    selectionResult: { oneOf: [...selection.oneOf, nil] },
    nullableCursor: { oneOf: [{ type: "string", enum: GUI_ENUMS.cursor }, nil] },
    functionReference: { type: "function-reference", languageType: null,
        role: "resolved-clrs-function", specialArgumentOnly: true },
    ...Object.fromEntries(Object.entries(GUI_ENUMS).map(([name, values]) => [
        name, { type: "string", enum: values }
    ]))
});

/** `allowed`: una capacidad de los perfiles («widget» o «toplevel») o una lista de tipos. */
export function guiReference(allowed, nullable = false) {
    const reference = { ...GUI_DOMAINS.id,
        ...(typeof allowed === "string" ? { componentCapability: allowed } : { componentTypes: allowed }),
        sameSession: true };
    return nullable ? { oneOf: [reference, GUI_DOMAINS.null] } : reference;
}

export function guiParameter(name, domain, description) {
    return { name, domain, description };
}

export function getGuiOwnEntry(catalog, name) {
    return typeof name === "string" && Object.hasOwn(catalog, name)
        ? catalog[name] : null;
}
