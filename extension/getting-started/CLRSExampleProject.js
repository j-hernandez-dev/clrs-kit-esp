export const CLRS_CLI_PROGRAM_SOURCE = [
    "Principal()",
    "    escribir \"¡Hola mundo!\"",
    ""
].join("\n");

export const CLRS_CLI_TEST_SUITE_SOURCE =
    `${JSON.stringify(
        {
            version: 1,
            id: "suite:programa-cli",
            name: "Pruebas del programa CLI",
            program: "programa.clrs",
            cases: [{
                id: "case:hola-mundo",
                name: "Escribe el saludo inicial",
                input: [],
                expectedOutput: [
                    "¡Hola mundo!"
                ],
                comparison: "exact"
            }]
        },
        null,
        2
    )}\n`;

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

export const CLRS_GUI_TEST_SUITE_SOURCE =
    `${JSON.stringify(
        {
            version: 1,
            id: "suite:programa-gui",
            name: "Pruebas del programa GUI",
            program: "programa.clrs",
            cases: [{
                id: "case:inicio-gui",
                name: "Inicia sin salida de consola",
                input: [],
                expectedOutput: [],
                comparison: "exact",
                timeoutMs: 30000
            }]
        },
        null,
        2
    )}\n`;

export const CLRS_CLI_PROJECT = project(
    "Proyecto CLRS de CLI",
    CLRS_CLI_PROGRAM_SOURCE,
    CLRS_CLI_TEST_SUITE_SOURCE
);

export const CLRS_GUI_PROJECT = project(
    "Proyecto CLRS de GUI",
    CLRS_GUI_PROGRAM_SOURCE,
    CLRS_GUI_TEST_SUITE_SOURCE
);

function project(name, programSource, testSuiteSource) {
    return Object.freeze({
        name,
        files: Object.freeze([
            file("programa.clrs", programSource),
            file(
                "programa.clrs-tests.json",
                testSuiteSource
            )
        ])
    });
}

function file(relativePath, content) {
    return Object.freeze({
        relativePath,
        content
    });
}
