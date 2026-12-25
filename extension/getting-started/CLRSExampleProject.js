export const CLRS_CLI_PROGRAM_SOURCE = [
    "Principal()",
    "    escribir \"¡Hola mundo!\"",
    ""
].join("\n");

export const CLRS_CLI_TEST_SOURCE = [
    "incluir \"clrs.lib.tst\"",
    "incluir \"./programa.clrs\"",
    "",
    "ProbarSaludo()",
    "    Principal()",
    "    AfirmarIgual([\"¡Hola mundo!\"], ObtenerSalida())",
    ""
].join("\n");

export const CLRS_GUI_PROGRAM_SOURCE = [
    "incluir \"clrs.lib.gui\"",
    "",
    "principalVentana = \"principalVentana\"",
    "saludoCaja = \"saludoCaja\"",
    "saludoEtiqueta = \"saludoEtiqueta\"",
    "saludarBoton = \"saludarBoton\"",
    "sistemaTema = \"sistema\"",
    "",
    "Saludar()",
    "    Establecer(saludoEtiqueta, \"texto\", \"¡Hola mundo desde GUI!\")",
    "    escribir \"¡Hola mundo desde CLI!\"",
    "",
    "Principal()",
    "    EstablecerTema(sistemaTema)",
    "",
    "    Ventana(principalVentana, \"Mi primera interfaz\")",
    "    Caja(saludoCaja, \"vertical\", 8)",
    "    Etiqueta(saludoEtiqueta, \"Pulsa el botón\")",
    "    Boton(saludarBoton, \"Saludar\")",
    "",
    "    Contener(principalVentana, saludoCaja)",
    "    Anexar(saludoCaja, saludoEtiqueta)",
    "    Anexar(saludoCaja, saludarBoton)",
    "    Conectar(saludarBoton, \"clic\", Saludar)",
    "",
    "    Mostrar(principalVentana)",
    ""
].join("\n");

export const CLRS_GUI_TEST_SOURCE = [
    "incluir \"clrs.lib.tst\"",
    "incluir \"clrs.lib.gui\"",
    "incluir \"./programa.clrs\"",
    "",
    "ProbarSaludar()",
    "    Principal()",
    "    Saludar()",
    "    AfirmarIgual(\"¡Hola mundo desde GUI!\", Obtener(saludoEtiqueta, \"texto\"))",
    "    AfirmarIgual([\"¡Hola mundo desde CLI!\"], ObtenerSalida())",
    ""
].join("\n");

/** Las pruebas de un programa que está en la misma carpeta. Pasan tal como están. */
export function createTestSource(programName) {
    return [
        "incluir \"clrs.lib.tst\"",
        `incluir "./${programName}"`,
        "",
        "/* Cambia este ejemplo: primero lo que esperas y después la llamada a tu función. */",
        "ProbarEjemplo()",
        "    AfirmarIgual(4, 2 + 2)",
        ""
    ].join("\n");
}

/** Sin ningún programa que incluir, la función que se prueba está en el mismo archivo. */
export const CLRS_STANDALONE_TEST_SOURCE = [
    "incluir \"clrs.lib.tst\"",
    "",
    "/* Guarda este archivo con un nombre que termine en .prueba.clrs para ejecutar sus pruebas. */",
    "Doble(n)",
    "    retornar n * 2",
    "",
    "ProbarDoble()",
    "    AfirmarIgual(6, Doble(3))",
    ""
].join("\n");

export const CLRS_CLI_PROJECT = project(
    "Proyecto CLRS de CLI",
    CLRS_CLI_PROGRAM_SOURCE,
    CLRS_CLI_TEST_SOURCE
);

export const CLRS_GUI_PROJECT = project(
    "Proyecto CLRS de GUI",
    CLRS_GUI_PROGRAM_SOURCE,
    CLRS_GUI_TEST_SOURCE
);

function project(name, programSource, testSource) {
    return Object.freeze({
        name,
        files: Object.freeze([
            file("programa.clrs", programSource),
            file("programa.prueba.clrs", testSource)
        ])
    });
}

function file(relativePath, content) {
    return Object.freeze({
        relativePath,
        content
    });
}
