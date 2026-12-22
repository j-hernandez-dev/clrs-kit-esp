# Persistencia y versiones de datos

## Persistencia y versiones de datos

CLRS Kit no guarda datos propios en el perfil de VS Code: no usa `ExtensionContext.globalState`, `workspaceState` ni `SecretStorage`. Lo que persiste son archivos del usuario, que el usuario elige y guarda: programas `.clrs`, suites `*.clrs-tests.json`, proyectos JavaScript exportados, diagramas SVG, informes PDF y, si se solicita, las instrucciones personales de Copilot CLI.

### Datos de BROKER.95 en versiones anteriores

Hasta la versión 2.2.0, BROKER.95 guardaba en el perfil de VS Code la partida, la configuración y la conversación (`globalState`, claves `broker95.gameState`, `broker95.settings` y `broker95.conversation`, con sus copias `.corrupt`) y las claves de API de los proveedores (`SecretStorage`, claves `broker95.llm.credentials.<proveedor>.apiKey`). A partir de la 3.0.0, el videojuego es una extensión aparte y CLRS Kit no lee, migra ni borra esos datos. El README explica cómo eliminarlos manualmente.

---

Las restricciones de acceso están en [Seguridad](security.md).

