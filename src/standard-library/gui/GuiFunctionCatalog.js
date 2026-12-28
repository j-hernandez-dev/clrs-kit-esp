import {
    freezeGuiContract, GUI_CONTRACT, GUI_DOMAINS as D, guiParameter as arg, guiReference
} from "./GuiContract.js";
import { GUI_COMPONENTS } from "./GuiComponentCatalog.js";
import { guiFunctionCost } from "./GuiCostCatalog.js";
import { GuiFunctionName as G } from "../LibraryNames.js";

// Un componente que acompaña a otro, o que depende de una ventana, nombra al que ya existe.
const relationErrors = ({ anchor, owner }) => [
    ...(anchor || owner ? ["CLRS_GUI_COMPONENT_NOT_FOUND", "CLRS_GUI_WRONG_COMPONENT_TYPE"] : []),
    ...(anchor ? ["CLRS_GUI_TARGET_CONFLICT"] : [])
];
const functions = Object.fromEntries(Object.values(GUI_COMPONENTS).map(component => [
    component.factory.name, {
        kind: "factory", parameters: component.factory.parameters, returns: D.void,
        componentType: component.type, documentation: component.description,
        effects: ["create-component", "write-session"],
        constraints: [{ kind: "unique-id", argument: 0, scope: "programKey" },
            // Sólo si el rango se da al crear el componente.
            ...component.constraints.filter(rule => rule.kind === "ordered-range"
                && component.factory.parameters.some(({ name }) => name === rule.minimum))],
        errors: ["CLRS_GUI_INVALID_ARGUMENT", "CLRS_GUI_INVALID_ID", "CLRS_GUI_DUPLICATE_ID", ...relationErrors(component)],
        source: component.source
    }
]));

const id = arg("componente", D.id, "Identificador de un componente de esta ejecución.");
const propertyName = arg("propiedad", D.string, "Nombre público de una propiedad catalogada.");
const componentErrors = ["CLRS_GUI_INVALID_ARGUMENT", "CLRS_GUI_INVALID_ID", "CLRS_GUI_COMPONENT_NOT_FOUND"];
const propertyErrors = [...componentErrors, "CLRS_GUI_PROPERTY_NOT_FOUND"];
Object.assign(functions, {
    [G.SET]: {
        kind: "property-write", parameters: [id, propertyName, arg("dato", D.value, "Valor compatible con la propiedad.")],
        returns: D.void, documentation: "Modifica una propiedad pública del componente.",
        effects: ["write-component"], constraints: [{ kind: "property-domain", component: 0, property: 1, value: 2 }],
        // Con la selección desactivada, una lista no admite que se le asigne.
        errors: [...propertyErrors, "CLRS_GUI_PROPERTY_READ_ONLY", "CLRS_GUI_INVALID_PROPERTY_VALUE",
            "CLRS_GUI_WRONG_COMPONENT_TYPE", "CLRS_GUI_ACTION_NOT_SUPPORTED"],
        source: { document: "docs/gui/api-catalog.md", heading: `4.1 ${G.SET}` }
    },
    [G.GET]: {
        kind: "property-read", parameters: [id, propertyName], returns: { type: "property-dependent", component: 0, property: 1 },
        documentation: "Consulta una propiedad pública; devuelve el tipo declarado por esa propiedad.",
        effects: ["read-component"], errors: [...propertyErrors, "CLRS_GUI_PROPERTY_WRITE_ONLY"],
        source: { document: "docs/gui/api-catalog.md", heading: `4.2 ${G.GET}` }
    },
    [G.CONNECT]: {
        kind: "event-connect", parameters: [id, arg("evento", D.string, "Nombre público de un evento catalogado."),
            arg("funcion", D.functionReference, "Identificador de función CLRS resuelto; no una cadena.")],
        returns: D.void, documentation: "Conecta una función CLRS a un evento. El callback recibe primero el identificador del componente.",
        effects: ["connect-event"], constraints: [{ kind: "event-callback", component: 0, event: 1, callback: 2 }],
        errors: [...componentErrors, "CLRS_GUI_EVENT_NOT_FOUND", "CLRS_GUI_INVALID_CALLBACK", "CLRS_GUI_CALLBACK_PARAMETERS",
            "CLRS_GUI_CALLBACK_REQUIRES_SYNC"],
        source: { document: "docs/gui/api-catalog.md", heading: `4.3 ${G.CONNECT}` }
    }
});

const windows = arg("ventana", guiReference("toplevel", true), "Ventana padre de la sesión o NULO.");
const child = arg("componente", guiReference("widget"), "Hijo widget de la misma sesión.");
// Una barra de menú no contiene widgets, sino menús; la de herramientas, sólo algunos controles.
const listed = arg("componente", { ...guiReference("widget"), componentTypes: ["Menu"] },
    "Hijo de la misma sesión: un widget, o un menú si el contenedor es una barra de menú. Una barra de herramientas sólo admite botones, enlaces y separadores.");
const day = arg("dia", D.day, "Día entre 1 y 31; GTK valida su sentido en el mes actual.");
const action = (documentation, parameters = [], options = {}) => ({ documentation, parameters, ...options });
const actions = {
    [G.SHOW]: action("Muestra un widget; presenta las ventanas de nivel superior."),
    [G.HIDE]: action("Oculta un widget."),
    [G.FOCUS]: action("Intenta enfocar el widget. Devuelve Lógico.", [], { returns: D.boolean }),
    [G.CONTAIN]: action("Establece el único hijo principal de un contenedor vacío.", [child], { relation: "attach-single" }),
    [G.REMOVE_CHILD]: action("Retira un hijo que pertenece al contenedor indicado.", [listed], { relation: "remove-child" }),
    [G.APPEND_CHILD]: action("Agrega un componente al final del contenedor.", [listed], { relation: "attach" }),
    [G.PREPEND_CHILD]: action("Agrega un componente al principio del contenedor.", [listed], { relation: "attach" }),
    [G.PLACE]: action("Coloca un componente en una cuadrícula.", [child,
        arg("columna", D.natural, "Columna de inicio, desde 0."), arg("fila", D.natural, "Fila de inicio, desde 0."),
        arg("ancho", D.positiveInteger, "Cantidad de columnas ocupadas."),
        arg("alto", D.positiveInteger, "Cantidad de filas ocupadas.")], { relation: "attach" }),
    [G.ADD_SECTION]: action("Agrega al final una sección con su título y su contenido.", [
        arg("titulo", D.sectionTitle, "Título no vacío de la sección."),
        arg("contenido", guiReference("widget"), "Componente visual sin padre que se muestra en la sección.")], { relation: "attach" }),
    [G.CLOSE]: action("Solicita el cierre de una ventana respetando su evento cerrar."),
    [G.MAXIMIZE]: action("Maximiza una ventana."),
    [G.MINIMIZE]: action("Minimiza una ventana."),
    [G.FULLSCREEN]: action("Solicita pantalla completa para una ventana."),
    [G.RESTORE]: action("Restaura una ventana según su estado actual."),
    [G.PULSE_PROGRESS]: action("Avanza el pulso de una barra de progreso indeterminada."),
    [G.START]: action("Inicia el indicador de carga."),
    [G.STOP]: action("Detiene el indicador de carga."),
    [G.MARK_DAY]: action("Marca un día del calendario.", [day]),
    [G.UNMARK_DAY]: action("Retira la marca de un día del calendario.", [day]),
    [G.CLEAR_MARKS]: action("Retira todas las marcas del calendario."),
    [G.CLEAR_IMAGE]: action("Limpia la fuente de una imagen."),
    [G.APPEND_ROW]: action("Agrega una fila a la tabla.", [arg("fila", D.row, "Una celda por columna.")], { constraints: [{ kind: "row-width", argument: 1, model: "columnas" }] }),
    [G.REMOVE_ROW]: action("Retira una fila de la tabla.", [arg("indice", D.natural, "Índice de una fila existente.")], { constraints: [{ kind: "existing-row", argument: 1 }] }),
    [G.CLEAR_ROWS]: action("Retira todas las filas de la tabla."),
    [G.SHOW_ALERT]: action("Muestra una alerta sin esperar respuesta.", [windows], { wait: false }),
    [G.CHOOSE_ALERT]: action("Espera la elección de un botón de alerta. Devuelve su índice o -1 al cancelar sin botón de cancelación.", [windows],
        { returns: D.naturalOrUnset, wait: true, cancellation: { when: "no-cancel-button", value: -1 } }),
    [G.OPEN_FILE]: action("Selecciona una ruta local sin leer el archivo. Devuelve Cadena o NULO al cancelar.", [windows],
        { returns: D.nullableString, wait: true, cancellation: { value: null }, selectsPath: true }),
    [G.OPEN_FILES]: action("Selecciona rutas locales sin leer archivos. Devuelve un arreglo de cadenas; vacío al cancelar.", [windows],
        { returns: D.strings, wait: true, cancellation: { value: [] }, selectsPath: true }),
    [G.SAVE_FILE]: action("Selecciona un destino sin crear ni escribir el archivo. Devuelve Cadena o NULO al cancelar.", [windows],
        { returns: D.nullableString, wait: true, cancellation: { value: null }, selectsPath: true }),
    [G.CHOOSE_FOLDER]: action("Selecciona una carpeta local. Devuelve Cadena o NULO al cancelar.", [windows],
        { returns: D.nullableString, wait: true, cancellation: { value: null }, selectsPath: true }),
    [G.CHOOSE_FOLDERS]: action("Selecciona carpetas locales. Devuelve un arreglo de cadenas; vacío al cancelar.", [windows],
        { returns: D.strings, wait: true, cancellation: { value: [] }, selectsPath: true })
};
for (const [name, descriptor] of Object.entries(actions)) {
    const componentTypes = Object.values(GUI_COMPONENTS).filter(component => Object.hasOwn(component.actions, name)).map(component => component.type);
    functions[name] = {
        kind: "action", documentation: descriptor.documentation,
        parameters: [arg(descriptor.relation ? "contenedor" : "componente",
            guiReference(componentTypes), "Componente que admite esta acción."), ...descriptor.parameters],
        returns: descriptor.returns ?? D.void,
        componentTypes, effects: ["act-on-component", ...(descriptor.wait ? ["await-user"] : []), ...(descriptor.selectsPath ? ["select-local-path"] : [])],
        asynchronous: descriptor.wait === true,
        cancellation: descriptor.cancellation ?? null,
        fileSystemEffect: "none",
        constraints: [...(descriptor.constraints ?? []), ...(descriptor.relation ? [{ kind: descriptor.relation,
            sameSession: true, noImplicitReparent: true, validateMembership: true }] : [])],
        errors: [...componentErrors, "CLRS_GUI_ACTION_NOT_SUPPORTED", "CLRS_GUI_WRONG_COMPONENT_TYPE",
            ...(descriptor.relation ? ["CLRS_GUI_PARENT_CONFLICT", "CLRS_GUI_CHILD_NOT_FOUND"] : []),
            ...(descriptor.selectsPath ? ["CLRS_GUI_FILE_NOT_LOCAL", "CLRS_GUI_DIALOG_RESOURCES_UNAVAILABLE"] : []), ...(descriptor.extraErrors ?? [])],
        source: { document: "docs/gui/api-catalog.md", heading: "12. Tabla resumida de acciones" }
    };
}

for (const [name, parameter, returns, description, errors] of [
    [G.SET_THEME, arg("nombre", D.themeName, "Nombre de un tema GTK disponible; no es un enum cerrado."), D.void,
        "Establece el tema GTK global de la sesión.", ["CLRS_GUI_INVALID_THEME_NAME", "CLRS_GUI_THEME_UNAVAILABLE"]],
    [G.GET_THEME, null, D.string, "Consulta el nombre de tema vigente en GTK.", []],
    [G.SET_THEME_MODE, arg("modo", D.themeMode, "sistema, claro u oscuro."), D.void,
        "Establece la preferencia global de apariencia sin sustituir el nombre del tema.", ["CLRS_GUI_INVALID_THEME_MODE"]],
    [G.GET_THEME_MODE, null, D.themeMode, "Consulta la preferencia de apariencia; inicialmente sistema.", []]
]) {
    functions[name] = { kind: "theme", parameters: parameter ? [parameter] : [], returns,
        documentation: description, scope: "session", effects: [parameter ? "write-theme" : "read-theme"],
        errors, source: { document: "docs/gui/api-catalog.md", heading: "9. Configuración global de tema" } };
}

/** Proyección estándar única; la ejecución se delega al runtime GUI preparado. */
export const GUI_FUNCTION_DEFINITIONS = freezeGuiContract(Object.fromEntries(
    Object.entries(functions).map(([name, descriptor]) => [name, {
        name, capability: GUI_CONTRACT.capability, requiresGui: true,
        capabilities: ["gui"],
        availability: GUI_CONTRACT.availability,
        cost: guiFunctionCost(name, descriptor), costStatus: "modeled",
        symbolicEffect: { kind: "opaque", argument: 0 },
        returnType: standardReturnType(descriptor.returns),
        constraints: [], asynchronous: false, ...descriptor,
        arity: descriptor.parameters.length,
        signature: `${name}(${descriptor.parameters.map(parameter => parameter.name).join(", ")})`
    }])
));

function standardReturnType(domain) {
    if (domain.oneOf || domain.type === "property-dependent") {
        return "unknown";
    }
    return domain.type;
}
