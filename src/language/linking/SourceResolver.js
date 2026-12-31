/**
 * @typedef {object} SourceResolver
 * Quien lee los archivos incluidos.
 *
 * @property {(path: string) => string|null} canonicalize
 * Recibe una ruta normalizada (ver `SourcePaths.js`) y devuelve la identidad
 * del archivo, también normalizada, o null si no existe como archivo. Dos
 * rutas del mismo archivo deben dar la misma identidad: la ruta real, o la que
 * usa el editor si abrió el proyecto por un enlace, con las mayúsculas del disco
 * cuando el sistema no las distingue.
 * @property {(sourceId: string) => string} read
 * Devuelve el texto del archivo; lanza un error si no puede leerlo.
 * @property {(sourceId: string, stamp: string|null) => Promise<{ text: string, stamp: string|null }|null>} [readIfChanged]
 * El texto y una marca de esa versión, o null si sigue siendo la de `stamp`. Es
 * para leer muchos archivos sin detener lo demás.
 * @property {(directory: string) => Promise<{ files: string[], directories: string[] }>} [listDirectory]
 * Contenido directo de una carpeta normalizada, que termina en «/» como las
 * que devuelve. No sigue enlaces simbólicos, y una carpeta que no se puede
 * leer está vacía. Es asíncrono porque sirve para recorrer un proyecto.
 */
