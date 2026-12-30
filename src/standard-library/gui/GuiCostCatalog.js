import { freezeGuiContract, GUI_DOMAINS as D, guiParameter as arg } from "./GuiContract.js";
import { GUI_COMPONENTS, GUI_WIDGET_PROPERTIES } from "./GuiComponentCatalog.js";
import { ADDED_GUI_COMPONENTS } from "./GuiAddedComponents.js";
import { GuiFunctionName as G } from "../LibraryNames.js";

/** Modelo estático del trabajo directo de la API; no mide lo que tarda en dibujarse. */
export const GUI_COST_ASSUMPTIONS = freezeGuiContract([
    "GUI: se cuenta el trabajo directo de cada llamada con argumentos válidos; accesos al registro y operaciones elementales de las ventanas tienen costo unitario en este modelo.",
    "GUI: volumen GUI(dato) mide caracteres y valores/celdas recorridos, incluidas dimensiones interiores; los identificadores, los nombres de propiedades y eventos y la cantidad de menús de una barra se consideran acotados.",
    "GUI: dato GUI(v, l) sólo anota volumen v y longitud exterior l, cuando se conoce, durante la composición algebraica; no es un número ni una función CLRS. Las medidas de entrada presuponen que otros callbacks no mutan esos datos concurrentemente.",
    "GUI: se excluyen aprovisionamiento/inicialización del entorno, dibujado/composición nativa, latencia de E/S y espera humana. Una ventana abierta no determina por sí misma la complejidad del algoritmo.",
    `GUI: ${G.CONNECT} registra, no ejecuta el callback. Cada callback se analiza por invocación; ni la cantidad de eventos ni su despacho (incluidos payloads y callbacks inmediatos) forman parte del costo directo de las llamadas GUI. El informe no acota la sesión interactiva completa.`
]);

// Esta medida sólo existe en el álgebra: NO es un símbolo invocable desde CLRS.
export const GUI_VOLUME_MEASURE = "volumen GUI";
const constant = detail => ({ kind: "constant", formula: "c", detail });
const volume = (argumentsList, detail) => ({ kind: "volume", arguments: argumentsList,
    formula: "c + volumen de los argumentos indicados", detail });
const state = (formula, detail) => ({ kind: "state", formula, detail });

const ACTION_COSTS = {
    [G.SHOW]: constant("Una solicitud de presentación; no incluye el renderizado nativo ni el despacho de eventos."),
    [G.HIDE]: constant("Una solicitud de ocultación."), [G.FOCUS]: constant("Una solicitud de foco."),
    [G.CONTAIN]: state("c + h", "Recorre h ancestros para comprobar ciclos de contención."),
    [G.APPEND_CHILD]: state("c + h", "Recorre h ancestros antes de anexar el hijo."),
    [G.PREPEND_CHILD]: state("c + h", "Recorre h ancestros antes de anteponer el hijo."),
    [G.PLACE]: state("c + h", "Recorre h ancestros y valida una cantidad fija de coordenadas."),
    [G.ADD_SECTION]: state("c + h + longitud del título", "Recorre h ancestros antes de agregar la sección y transfiere su título."),
    [G.REMOVE_CHILD]: constant("Retira un hijo y actualiza el registro, sin destruir su subárbol."),
    [G.CLOSE]: state("costo de desmontar el estado alcanzado", "El cierre recorre ventanas y puede liberar subárboles, handlers y diálogos. La búsqueda y retirada de conexiones puede ser cuadrática en su cantidad; no se presume un cierre constante o lineal."),
    [G.MAXIMIZE]: constant("Una solicitud de estado de ventana."), [G.MINIMIZE]: constant("Una solicitud de estado de ventana."),
    [G.FULLSCREEN]: constant("Una solicitud de estado de ventana."), [G.RESTORE]: constant("Una cantidad fija de solicitudes de estado de ventana."),
    [G.PULSE_PROGRESS]: constant("Un pulso; no incluye el dibujado posterior."), [G.START]: constant("Activa el indicador."), [G.STOP]: constant("Desactiva el indicador."),
    [G.MARK_DAY]: constant("Una marca en un calendario de tamaño acotado."), [G.UNMARK_DAY]: constant("Una marca en un calendario de tamaño acotado."),
    [G.CLEAR_MARKS]: constant("El calendario tiene como máximo 31 marcas."), [G.CLEAR_IMAGE]: constant("Retira la referencia a la imagen; no decodifica un recurso."),
    [G.APPEND_ROW]: volume([1], "Valida, copia y serializa todas las celdas de la fila; costo amortizado de anexado al modelo, sin dibujado de celdas."),
    [G.REMOVE_ROW]: state("c + filas", "La retirada depende del tamaño y actualización del modelo de filas."),
    [G.CLEAR_ROWS]: state("c + volumen de las filas almacenadas", "La limpieza depende del modelo almacenado, no sólo del identificador recibido."),
    [G.SHOW_ALERT]: state("c + volumen de la configuración", "Reconstruye una instantánea de la alerta sin esperar su respuesta."),
    [G.CHOOSE_ALERT]: state("c + volumen de la configuración", "Reconstruye la alerta; la espera del usuario no es trabajo computacional."),
    [G.OPEN_FILE]: state("c + volumen de la configuración + longitud de la ruta", "Reconstruye el selector y convierte su resultado; no lee el archivo ni cuenta la espera humana."),
    [G.OPEN_FILES]: state("c + volumen de la configuración + volumen de las rutas", "Recorre todos los resultados seleccionados; no lee los archivos ni cuenta la espera humana."),
    [G.SAVE_FILE]: state("c + volumen de la configuración + longitud de la ruta", "Selecciona una ruta; no escribe el archivo ni cuenta la espera humana."),
    [G.CHOOSE_FOLDER]: state("c + volumen de la configuración + longitud de la ruta", "Convierte una ruta seleccionada; no recorre su contenido ni cuenta la espera humana."),
    [G.CHOOSE_FOLDERS]: state("c + volumen de la configuración + volumen de las rutas", "Recorre las rutas seleccionadas, no sus contenidos ni la espera humana.")
};

/** Los componentes por su tipo, con sus propiedades. El tipo de los añadidos es su nombre. */
export const GUI_COST_COMPONENTS = freezeGuiContract({
    ...GUI_COMPONENTS,
    ...Object.fromEntries(Object.entries(ADDED_GUI_COMPONENTS).map(([name, { properties }]) =>
        [name, { events: {}, properties: { ...GUI_WIDGET_PROPERTIES, ...properties } }]))
});

function variableDomain(domain) {
    if (domain.oneOf) { return domain.oneOf.some(variableDomain); }
    if (domain.tuple) { return domain.tuple.some(variableDomain); }
    return domain.type === "array" || (domain.type === "string" && !domain.enum && !["component-id", "group-key"].includes(domain.role));
}

export function guiFunctionCost(name, definition) {
    if (definition.kind === "factory") {
        if (GUI_COST_COMPONENTS[definition.componentType].factoryCost === "resource") {
            return freezeGuiContract({ kind: "external", formula: "c + carga y decodificación de la imagen",
                detail: "La longitud de la ruta no mide los bytes ni los píxeles decodificados; no se conoce ese costo desde el AST." });
        }
        const indices = definition.parameters.flatMap((parameter, index) => index > 0 && variableDomain(parameter.domain) ? [index] : []);
        return freezeGuiContract(indices.length ? volume(indices, "Valida y transfiere el contenido inicial; las colecciones se recorren y copian.")
            : constant("Crea un componente con una cantidad acotada de campos."));
    }
    if (name === G.SET || name === G.GET) {
        return freezeGuiContract({ kind: "property", formula: "según propiedad y estado del componente",
            detail: "Las propiedades escalares no equivalen a las de texto, selección, datos o filtros. Una propiedad dinámica no recibe costo constante por defecto." });
    }
    if (name === G.CONNECT) { return freezeGuiContract({ kind: "event", formula: "c + instantánea inicial del evento, si corresponde",
        detail: "Registra señales/controladores; los eventos de cambio pueden copiar y serializar el estado inicial para evitar duplicados. No suma el cuerpo del callback." }); }
    if (definition.kind === "theme") { return freezeGuiContract(constant("Consulta o elige uno de los temas, que son unos pocos; no incluye volver a dibujar las ventanas.")); }
    if (!Object.hasOwn(ACTION_COSTS, name)) { throw new Error(`Falta el contrato de costo GUI de ${name}.`); }
    return freezeGuiContract(ACTION_COSTS[name]);
}

/** Las funciones que crean los componentes añadidos, como las de `GUI_FUNCTION_DEFINITIONS`. */
export const ADDED_GUI_DEFINITIONS = freezeGuiContract(Object.fromEntries(Object.entries(ADDED_GUI_COMPONENTS).map(([name, { description, parameters }]) => {
    const definition = { name, kind: "factory", componentType: name, asynchronous: false, documentation: description, returns: D.void,
        parameters: [arg("id", D.id, "Identificador del componente."), ...parameters] };

    return [name, { ...definition, cost: guiFunctionCost(name, definition) }];
})));

// Eventos que copian un valor de tamaño variable al conectarse, para no repetirlo.
const SNAPSHOT_EVENTS = new Set(Object.values(GUI_COMPONENTS).flatMap(component =>
    Object.values(component.events).filter(event => event.notifies === "state"
        && event.payload.properties.some(name => variableDomain(readDomainOf(component.properties[name]))))
        .map(event => event.name)));

function readDomainOf(property) {
    return property.readDomain ?? property.domain;
}

export function guiEventConnectionCost(event) {
    if (event == null || SNAPSHOT_EVENTS.has(event)) {
        return state("c + volumen de la instantánea inicial", "La conexión puede leer, copiar y serializar texto o selección almacenados para evitar eventos duplicados; el callback no se ejecuta al registrarlo.");
    }
    return constant("Registra un número acotado de señales/controladores y, cuando corresponde, una instantánea escalar o de fecha fija; no suma el cuerpo del callback.");
}

// Perfiles que declara el catálogo cuando el dominio no basta para conocer el costo.
const PROPERTY_COSTS = freezeGuiContract({
    scalar: constant("Consulta o modifica un escalar."),
    group: state("c + tamaño de los grupos afectados", "La consulta o reasignación puede recorrer los miembros ya registrados del grupo."),
    columns: state("validación de filas y reconstrucción de columnas/conexiones", "Valida las filas existentes, desmonta columnas anteriores y reconstruye sus factories y conexiones; el costo no depende sólo de los nuevos títulos."),
    branches: state("c + ramas que se abren o se pliegan y sus elementos", "Recorre las ramas afectadas para mostrar u ocultar sus elementos; depende de los datos y de la expansión ya almacenados."),
    sections: state("c + secciones", "Recorre las secciones hasta la que ocupa ese índice."),
    "stored-model": state("c + volumen del valor almacenado", "Recorre, valida o copia los datos que guarda el componente."),
    model: state("c + volumen del modelo anterior y del nuevo", "El costo depende del modelo, el modo de selección o el grupo ya almacenado; puede recorrer, validar, copiar u ordenar valores."),
    selection: state("c + filas + seleccionados log(seleccionados)", "El costo depende del modelo, el modo de selección o el grupo ya almacenado; puede recorrer, validar, copiar u ordenar valores."),
    resource: { kind: "external", formula: "c + carga del recurso", detail: "La ruta o nombre no determina el costo de cargar la imagen." },
    configuration: state("c + volumen de la configuración", "El setter reconstruye toda la instantánea del diálogo, incluidos botones o filtros anteriores.")
});

/** El costo lo declara cada propiedad en su componente; si no, se deduce de su dominio. */
export function guiPropertyCost(descriptor, write) {
    const profile = descriptor.cost?.[write ? "write" : "read"];
    if (profile) { return PROPERTY_COSTS[profile]; }
    if (variableDomain(descriptor.domain)) {
        return write ? volume([2], "Valida y transfiere el texto o colección recibidos.")
            : state("c + volumen del valor almacenado", "La lectura copia o valida un valor cuyo tamaño depende del estado del componente.");
    }
    return constant("Consulta o modifica una propiedad de tamaño acotado.");
}
