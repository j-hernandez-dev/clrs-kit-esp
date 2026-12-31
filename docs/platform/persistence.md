# Persistencia y versiones de datos

## Persistencia y versiones de datos

CLRS Kit no guarda datos propios en el perfil de VS Code: no usa `ExtensionContext.globalState`, `workspaceState` ni `SecretStorage`. Lo que persiste son archivos del usuario, que el usuario elige y guarda: programas `.clrs`, sus pruebas `.prueba.clrs`, diagramas SVG, informes PDF y, si se solicita, las instrucciones personales de Copilot CLI.

---

Las restricciones de acceso están en [Seguridad](security.md).

