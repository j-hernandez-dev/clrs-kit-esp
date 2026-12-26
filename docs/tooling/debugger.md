# Depurador DAP

Las sesiones GUI conservan la ubicación CLRS al entrar o salir de callbacks,
esperar diálogos y suspenderse mientras hay ventanas activas. Step Over espera
la operación; pausa y terminación alcanzan el mismo proceso Node/GTK. Las
variables publicadas no exponen objetos nativos.
Contrato: [runtime GUI, control y callbacks](../gui/runtime-pipeline.md).
Validación: [aceptación GUI](../gui/acceptance.md).

## Depurador DAP

El tipo de depuración contribuido es `clrs`. La configuración inicial equivale a:

```json
{
  "type": "clrs",
  "request": "launch",
  "name": "Depurar programa CLRS",
  "program": "${file}",
  "stopOnEntry": true
}
```

| Componente | Responsabilidad |
|---|---|
| `CLRSDebugAdapter` | Implementa solicitudes, respuestas y eventos DAP. |
| `CLRSDebugExecutionSession` | Vincula un adaptador con el control y la traza de su propio lanzamiento. |
| `CLRSDebugAdapterFactory` | Crea una sesión por lanzamiento. |
| `CLRSDebugConfigurationProvider` | Completa y valida configuración. |
| `CLRSDebugStateStore` | Pila, ámbitos, variables y referencias expandibles. |
| `BreakpointExpressionCompiler` | Condiciones, hit counts, triggers y logpoints. |
| `ExecutionControlFileSession` | Canal de control con el proceso instrumentado. |
| `VSCodeCodeHost` y `VSCodeExecutionSessions` | El primero inicia la terminal; el segundo posee sus archivos, control, lector y limpieza por sesión. |
| `ExecutionTraceProtocol` y `ExecutionTraceService` | El protocolo lee y valida los eventos JSONL. El servicio conserva y publica el estado por identificador de traza. |

Se admiten pausa inicial, continue, Step Into, Step Over, Step Out, cancelación, breakpoints básicos, condicionales, por impacto, disparados y logpoints. Las ubicaciones visibles siempre deben volver a líneas CLRS.

Pueden coexistir varias sesiones DAP, incluso del mismo archivo CLRS.
La ruta identifica el programa para los breakpoints, no el lanzamiento.
Cada sesión tiene su propia terminal, identificador de traza y canal de
control. Al cerrar una terminal se consume su traza pendiente y se retiran
sus archivos sin afectar a las otras sesiones. La ejecución interactiva
normal mantiene una sola terminal activa y se reemplaza al volver a ejecutar.

El archivo lateral no lleva la identidad de VS Code: el Host la asocia al
registrar la traza. Al depurar un archivo `.prueba.clrs` no hay terminal: la
sesión recibe los canales del proceso que ejecuta las pruebas. Consulta
[Panel de pruebas](../testing/library-3.0.md#panel-de-pruebas-de-vs-code).

El lanzamiento DAP no escribe un comando sobre un shell recién creado. La terminal de depuración inicia directamente `node`, `CliEntry.js` y el documento CLRS con sus argumentos privados de traza/control; así conserva entrada y salida interactivas, pero elimina la carrera entre la creación del terminal, la aparición del prompt y el primer evento `stopped`.

Cada adaptador acepta breakpoints únicamente para el archivo `program` de su configuración y los que éste incluye. Las solicitudes que VS Code reenvía para otros documentos se responden como no verificadas sin reemplazar los breakpoints ya compilados del programa activo. Las pruebas de Extension Host correlacionan inicio y terminación por identidad de sesión, evitando que un cierre anterior satisfaga por error la espera de un lanzamiento posterior.

Si el programa [incluye otros archivos](../language/frontend.md#inclusión-de-archivos), `CLRSDebugSources` lo enlaza al iniciar la sesión y relaciona cada archivo con su índice en el runtime (`sourceIndex`). Los breakpoints se guardan por archivo y se verifican en cualquiera que forme parte del programa; en los demás, VS Code muestra «El archivo no forma parte del programa iniciado.». La pila de llamadas y la salida abren el archivo de cada marco, y los pasos entran y salen de las funciones incluidas como de cualquier otra.

Con ámbito de bloque, cada bloque que declara variables las registra al entrar (`enterRuntimeBlock`) con una lectura creada dentro del propio bloque y las retira al salir; el marco de una función sólo lee sus parámetros. La variable de control de un `para` se lee desde la condición en cada vuelta. Una variable todavía no declarada devuelve un centinela y se omite, también mientras se calcula su primer valor, por lo que el panel Variables, las condiciones de breakpoint y los logpoints sólo ven lo visible en la línea pausada. Las variables de bloques del programa aparecen junto a las globales únicamente mientras la ejecución está fuera de toda función.

Las expresiones DAP comparten el mismo frontend, por lo que condiciones de breakpoint y logpoints admiten literales de arreglo. Siguen las mismas [reglas de los valores](../language/compilation.md#valores-y-arreglos) que el programa: un índice que no es válido da el mismo error, `+` une textos igual y las funciones de biblioteca son las mismas. Una posición sin valor aparece como `NULO`. `CLRSDebugStateStore` conserva referencias expandibles para arreglos anidados y publica sus índices como hijos, mientras la traza mantiene las ubicaciones CLRS de llamadas y sentencias contenidas en la inicialización.

---

