import { LibraryModule } from "./LibraryNames.js";

/** Nombre corriente de cada biblioteca que se puede incluir. */
export const LIBRARY_MODULE_LABEL = Object.freeze({
    [LibraryModule.STANDARD]: "Biblioteca estándar",
    [LibraryModule.GUI]: "Biblioteca de interfaz gráfica",
    [LibraryModule.TESTING]: "Biblioteca de pruebas",
    [LibraryModule.MEMORY]: "Biblioteca de memoria"
});

const CONTENTS = Object.freeze({
    [LibraryModule.STANDARD]: "funciones de matemáticas, estadística, cadenas, arreglos, tipos y archivos.",
    [LibraryModule.GUI]: "ventanas, controles, eventos, diálogos y temas.",
    [LibraryModule.TESTING]: "afirmaciones sobre resultados y errores, y entrada y salida preparadas para probar un programa completo.",
    [LibraryModule.MEMORY]: "reservar, usar y liberar bloques de memoria, con errores que explican qué pasó."
});

/** Qué contiene cada una. */
export const LIBRARY_MODULE_HELP = Object.freeze(Object.fromEntries(
    Object.entries(CONTENTS).map(([library, contents]) => [library, `${LIBRARY_MODULE_LABEL[library]}: ${contents}`])));
