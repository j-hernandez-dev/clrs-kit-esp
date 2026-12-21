# Marco de pruebas CLRS

Los casos GUI preparan el runtime una vez por solicitud y ejecutan cada caso
en un proceso aislado con su cobertura y límites. Una interacción pendiente
puede agotar el tiempo; el framework no inventa respuestas del usuario.
Los fallos de infraestructura se distinguen de diferencias de salida.
Las evidencias de las pruebas GUI están documentadas en
[pruebas y evidencias GUI](../../test/fixtures/gui/testing-evidence.md).

## Explorador de pruebas CLRS

La extensión integra los programas CLRS con la Testing API nativa de VS Code. El panel de pruebas es una proyección de fuentes declarativas; no contiene un segundo compilador, un runtime alternativo ni lógica de evaluación propia.

```mermaid
flowchart LR
    FILE["*.clrs-tests.json"] --> DISCOVERY["CLRSTestDiscoveryService"]
    EXTERNAL["Fuente externa registrada"] --> TREE
    DISCOVERY --> TREE["Test Explorer"]
    TREE -->|"Ejecutar"| EXECUTOR["CLRSTestExecutor"]
    TREE -->|"Depurar"| DAP["DAP clrs"]
    EXECUTOR --> RESULTS["Resultados y cobertura nativos"]
    DAP --> RESULTS
```

### Capas y responsabilidades

| Capa | Componentes principales | Responsabilidad |
|---|---|---|
| Dominio | `src/testing/domain/` | Suites, casos, comparadores, divergencias, explicaciones, cobertura y resultados inmutables. |
| Formato | `src/testing/declarative/` y `extension/schemas/clrs-tests.schema.json` | Decodificación estricta y validación editorial de `*.clrs-tests.json`. |
| Descubrimiento | `src/testing/discovery/` | Índice neutral, refresco y aislamiento de definiciones inválidas o programas ausentes. |
| Ejecución | `src/testing/execution/` | Análisis CLRS, generación JavaScript instrumentada, proceso determinista, límites, comparación y evidencia de cobertura. |
| VS Code | `extension/testing/` | Árbol nativo, perfiles Ejecutar/Depurar/Cobertura, cancelación, diferencias, salida y detalles por archivo. |
| Fuentes externas | `attachExternalSource` de la capacidad de Testing | Proyección de casos aportados por otra fuente sobre el mismo árbol y ejecutor. |

### Formato declarativo

Una suite se guarda junto al proyecto con el sufijo `.clrs-tests.json` y referencia un programa `.clrs` mediante una ruta relativa:

```json
{
  "version": 1,
  "id": "suite:suma",
  "name": "Pruebas de suma",
  "program": "suma.clrs",
  "cases": [
    {
      "id": "case:positivos",
      "name": "Suma dos positivos",
      "input": ["5", "8"],
      "expectedOutput": ["13"],
      "comparison": "number",
      "timeoutMs": 5000
    }
  ]
}
```

`input` y `expectedOutput` son arreglos de líneas. Una lista no vacía se normaliza con un salto de línea final; una lista vacía representa texto vacío. `comparison` es opcional y utiliza `exact` de forma predeterminada. El dominio también admite texto recortado o normalizado, líneas ordenadas o no ordenadas, números exactos o con tolerancia, JSON, arreglos con o sin orden, booleanos, inclusión y regex segura. `timeoutMs` es opcional, parte de 5000 ms y permanece entre 1 y 60000 ms. El decodificador rechaza campos adicionales, rutas absolutas, versiones desconocidas, controles inseguros, límites excesivos e identificadores duplicados.

La activación `workspaceContains:**/*.clrs-tests.json` permite descubrir suites aun antes de abrir un archivo CLRS. Los watchers sólo reaccionan a definiciones y programas relevantes; cada cambio reemplaza el snapshot completo y cancela refrescos obsoletos del mismo archivo. El `TestController` y sus perfiles nativos se construyen de forma diferida: permanecen ausentes hasta descubrir una suite declarativa o casos públicos de un contrato BROKER.95.

### Ejecución y resultados

`CLRSTestExecutor` recibe código, URI y versión documental cuando están disponibles, suite, selección de casos, semilla y señal de cancelación. El adaptador captura el texto de un buffer abierto junto con su URI y versión; una lectura de disco queda sin versión de editor. El ejecutor reutiliza `DocumentAnalysisService` y conserva el código capturado aunque cambie el documento abierto. La ruta del programa de la suite sigue identificando la ejecución y sus resultados. Si el código contiene errores sintácticos o semánticos, produce resultados localizados sin iniciar Node.js. Si es válido, ejecuta los casos secuencialmente mediante `CLRSNodeTestProcessRunner` con entrada estándar controlada, `Math.random` sembrado, timeout por caso, presupuesto total y salida acotada.

`CLRSTestResultPresenter` traduce cada resultado a estados nativos aprobados, fallidos, erróneos, omitidos o cancelados. La salida de la prueba incluye entrada, salida esperada, salida real, stderr, duración y semilla. Cada bloque elimina únicamente su terminador de línea final antes de aplicar la separación visual, por lo que conserva líneas vacías pertenecientes a la evidencia sin producir espacios dobles entre secciones. Los fallos de aserción usan la comparación visual de VS Code, conservan la primera divergencia estructurada y agregan una explicación pedagógica determinista separada del diagnóstico técnico. Los diagnósticos con ubicación enlazan al programa CLRS.

El perfil **Depurar** admite un único caso por sesión. Inyecta su entrada y semilla en la configuración DAP privada, inicia el mismo adaptador `clrs`, conserva pausa, breakpoints y pasos, y espera un evento `test-result` antes de cerrar el `TestRun`. La cancelación se correlaciona mediante un ID por lanzamiento y nunca detiene una sesión DAP ajena.

`CLRSTestDebugSession` asocia el resultado a ese lanzamiento, no al nombre
del archivo; otra sesión del mismo programa no puede satisfacer la espera.
La ejecución determinista y la depuración convierten la evidencia de proceso
al mismo modelo de resultados. Comparten la lectura del protocolo JSONL y la
captura acotada de salida, pero el modo interactivo muestra el texto completo
y el modo determinista controla su entrada, semilla y plazo. La cobertura
publicada por el perfil correspondiente proviene sólo de eventos observados
del proceso y validados contra el catálogo de la versión ejecutada.

### Cobertura por prueba y acumulada

La generación JavaScript incorpora puntos de instrumentación estables para instrucciones, declaraciones y condiciones, sin cambiar el resultado observable del programa. `CLRSNodeTestProcessRunner` recoge evidencia acotada por proceso; `CLRSTestExecutor` la normaliza contra el catálogo fuente y produce cobertura aun cuando un caso no alcance todos los puntos.

`CLRSTestCoveragePresenter` publica conteos y rangos mediante la Coverage API de VS Code, conserva detalles por caso y acumula únicamente ejecuciones del mismo archivo y versión documental. `CLRSTestCoverageStore` expone esa proyección al diagrama enlazado, que representa estados ejecutado, parcial o no ejecutado sin implementar una segunda métrica. Evidencia ausente, truncada o perteneciente a una versión obsoleta se marca como incompleta en lugar de inferirse.

Si el programa [incluye otros archivos](../language/frontend.md#inclusión-de-archivos), cada caso ejecuta el programa completo, pero la cobertura sólo mide el archivo que indica `program`. Las funciones incluidas no generan puntos de instrumentación ni aparecen en el catálogo. Sin esa separación, una línea ejecutada en un archivo incluido podría contarse como ejecutada en el mismo número de línea del programa.

### Fuentes externas de casos

La capacidad de Testing admite fuentes de casos además de las suites declarativas. Una fuente se registra con un identificador propio y publica instantáneas de raíces y casos; el árbol sólo guarda identificadores, y la entrada, la expectativa, la comparación y el timeout se resuelven en el Extension Host al ejecutar o depurar. La ejecución delega en `CLRSTestExecutor` mediante el puerto `execute` de la fuente y la depuración mediante `prepareDebug`, de modo que todos los casos comparten `compareCLRSTestOutput` y el mismo runtime determinista. El fallo de una fuente opcional no bloquea el descubrimiento declarativo, y una suscripción pendiente no repuebla el árbol después de desactivar.

CLRS Kit 3.0.0 no registra ninguna fuente externa propia; el mecanismo queda disponible para integraciones futuras.

---

