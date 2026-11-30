# Persistencia y versiones de datos

## Persistencia y versiones de datos

La partida es global al perfil de VS Code, no al workspace.

| Dato | Almacenamiento | Clave o esquema |
|---|---|---|
| Partida, contratos, economía, estadísticas y aprendizaje | `ExtensionContext.globalState` | `broker95.gameState` |
| Snapshot inválido en cuarentena | `globalState` | `broker95.gameState.corrupt` |
| Configuración de proveedor, perfiles de modelos/URL local y audio | `globalState` | `broker95.settings` |
| Configuración inválida | `globalState` | `broker95.settings.corrupt` |
| API keys por proveedor | `ExtensionContext.secrets` | `broker95.llm.credentials.<provider>.apiKey` |
| Historial conversacional interno acotado | `globalState` | Repositorio de conversación |

| Contrato versionado | Versión actual |
|---|---:|
| Esquema del dominio de partida | 4 |
| Formato del snapshot | 4 |
| Configuración y snapshot de ajustes | 5 |
| Protocolo Host/Webview | 8 |
| Protocolo neutral LLM | 1 |

### Política vigente

- La partida conserva su política de rechazo de snapshots históricos incompatibles; no se migran reglas, contratos ni credenciales.
- La configuración admite exclusivamente la migración validada de ajustes v4 a v5, conserva los perfiles anteriores e incorpora los nuevos perfiles vacíos sin trasladar API keys al snapshot público.
- Un snapshot incompatible o corrupto se rechaza y se pone en cuarentena antes de crear estado limpio; la cuarentena de ajustes no copia posibles secretos del contenido inválido.
- Una versión futura se rechaza sin sobrescribirla.
- La reconciliación actual sí recalcula campos derivados y enlaces de contratos; no es una migración de versión.
- La carga se puede reintentar si falla el almacenamiento. Las solicitudes concurrentes comparten la misma carga; sólo se reutiliza una carga exitosa.
- Cada transición de partida avanza `revision` exactamente una vez y se publica únicamente tras confirmar el guardado del snapshot completo. Saldo, contrato, estadísticas y aprendizaje forman parte del mismo guardado.

Los repositorios de BROKER.95 comparten una cola por `globalState`: VS Code puede reflejar un candidato en la caché de `Memento` antes de resolver `update`. Si la escritura se rechaza, el repositorio restaura el valor anterior y no guarda otra clave de BROKER.95 mientras esa recuperación siga pendiente. Si no puede confirmar el guardado, el juego conserva la última revisión publicada y comunica el error. Este control aísla las escrituras de un Extension Host; no convierte `globalState` en una transacción entre ventanas ni garantiza un flush físico ante un apagado.

---

Las restricciones de acceso están en [Seguridad](security.md).

