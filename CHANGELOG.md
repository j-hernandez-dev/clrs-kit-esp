# Change Log

All notable changes to the "clrs-kit-esp" extension will be documented in this file.

## [Unreleased]

## [4.0.0-beta.1] - 2027-01-01

First beta of 4.0.0. It needs CLRS SDK 4.0.0-beta.1 or later, and it is installed from its VSIX file: the Marketplace keeps 3.0.0 until 4.0.0 is released.

- **The buttons of the editor are now five menus**: **Crear**, **Ejecutar**, **Herramientas**, **Visualización** and **Generar**. Showing or hiding the cost and the inlay hints, which only had a command, are in **Visualización**.
- **Every command starts with `CLRS:` in the Command Palette**, and most have a new name, which says what is done with the algorithm: **Depurar algoritmo**, **Editar diagrama de flujo**, **Analizar complejidad algorítmica** or **Especificar requisitos**. Their identifiers do not change, so shortcuts keep working.
- **New commands Generar archivo compilado and Generar archivo ejecutable** create `programa.clrsb` and the executable next to the program, without the terminal. A notice says what was created and shows it in its folder, or explains the error and its line.
- **New command Probar algoritmo** opens the test explorer of VS Code. **Crear prueba** opens it too, next to the new file.
- **The extension is now called CLRS Kit.** Its identifier, `j-hernandez-dev.clrs-kit-esp`, does not change, so it updates as usual.
- The license changes from GPL-3.0-only to MIT. Versions 3.x and earlier keep their license.
- **Run CLRS code now uses CLRS SDK**, which is installed separately, instead of Node.js. The extension looks for it in the folder of the new `clrs.sdk.carpeta` setting, then where its installer puts it and in the `PATH`, and recognizes it without restarting VS Code. If it is missing or its version does not work, it says why and offers to open the download page; it never downloads anything by itself. The flow diagram and the results of test files keep working as before.
- **The help of the editor comes from CLRS SDK**: errors and warnings, completion, explanations, signatures, navigation, renaming, formatting, corrections and colors, with the same answers as 3.0.0 except in the help of functions, described below. It also works in Restricted Mode, because it never runs a program. Without the SDK, VS Code keeps the basic colors, the snippets and the requirements.
- **Flow diagrams, the complexity report, the cost of each line and the requirements read programs with CLRS SDK**, with the same results as 3.0.0. VS Code no longer stops while a long program is read. If the SDK is missing, the diagram and the report say so, and appear as soon as it is installed.
- The complexity report knows the cost of `SelectorColor`, `BotonMenu`, `BarraEstado` and `Medidor`, and the basic colors include them.
- When a program with windows runs with the SDK, each answer to an event follows its own path in the flow diagram, and the dialog that waits for the person is marked, as in 3.0.0.
- **Debugging and the Pruebas panel use CLRS SDK** instead of Node.js: running, debugging and coverage. The debugger waits without using the processor and answers each step in about a millisecond. A program is debugged in a terminal opened by VS Code. `launch.json` accepts `cwd`.
- **Breaking change (4.0.0): Generar código JavaScript is gone**, with its command and its editor button. To deliver a program, `clrs exportar programa.clrs` creates one executable that needs nothing installed.
- **CLRS Kit no longer needs Node.js or GTK.** The extension had its own JavaScript compiler, which read and ran programs until CLRS SDK replaced it piece by piece. Now that nothing uses it, it is gone, with its runtime, its debugger and its private copy of `node-gtk`.
- **macOS is no longer supported.** Version 4.0.0 is for Windows and Linux, 64-bit. In any other system the extension says so.
- **The guided start begins by installing CLRS SDK** and goes on until the first program runs. That step is marked by itself when the SDK is ready, and running or debugging are marked only when they really start. New files open beside the guide instead of covering it.
- **The help of a function has a new signature, with colors**: `Función Longitud(estructura) → Número`, `Procedimiento Mostrar(x)` or `Método Persona.Crecer(n) → Lógico`. It says what a function of the program returns, which CLRS SDK works out, and where it is defined, with its line and column. It is the same in the hover, in completion and while writing a call, for the libraries, the included files and the current one. The declared costs are gone from the help of the libraries: costs belong to the complexity report. In the list of suggestions, the only thing beside a name is the library that is still not included.
- **A field can be another structure**, also one of an included file: `nacimiento: Fecha`. It goes inside, and its fields and methods are used at once: `p.nacimiento.dia = 5`, `p.nacimiento.Mostrar()`. The editor offers the structures that fit when writing the type of a field, and then only what each one has. The debugger opens what goes inside, a structure of the flow diagram accepts such fields, and the complexity report treats them as any other field.
- **The snippets that repeated a suggestion are gone**: those of the functions of `clrs.lib.std`, those of `clrs.lib.gui`, which began with `gui`, and `leer`, `escr` and `reto`. Each function appears once in the list, and choosing it also includes its library. The snippets that write a whole block, such as `para`, `func`, `estructura` or `prueba`, stay.
- When CLRS SDK is missing or does not work, every notice offers a button that fixes that case, and the language status in the status bar keeps it in view, or shows the version in use. After installing it, the extension says that it is ready. New commands: **Descargar CLRS SDK** and **Indicar la carpeta de CLRS SDK**, which asks for the folder and saves it only if the SDK is there.
- Fixed the form that inserts a call in the flow diagram: it offers the same functions as the SDK, also `SelectorColor`, `BotonMenu`, `BarraEstado` and `Medidor`.
- When the flow diagram cannot be updated, the message is only the problem and its line, without a repeated title.
- A program that does nothing takes 6 MB of memory, where it took 44 with Node.js.
- **The README is now a short introduction**: what the extension needs, a quick start, what it can do, its buttons and its commands. The full documentation will be on the website of CLRS.
- The rules of the language and of its libraries are documented in the repository of CLRS SDK. The technical documentation of the extension has a new order: its tools, how it is made and how to work on it.
- A test file that was deleted no longer comes back to the **Pruebas** panel when it is refreshed.
- After running a program, the terminals of VS Code know the `clrs` command.
- New logo, in the icon of the extension and in the header of its PDF files.
- CLRS SDK lives in [its own repository](https://github.com/j-hernandez-dev/clrs-sdk), with [its own list of changes](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/CHANGELOG.md). The extension and the SDK share only the first number of their versions, which is the one of the language.
- A program with windows can have its own logo: `EstablecerLogo("logo.png")` chooses it, and `ObtenerLogo` says which one is in use. The complexity report, the flow diagram and the basic colors know both.
- `EstablecerTema` now takes `"sistema"` (the default), `"claro"` or `"oscuro"`, and `ObtenerTema` returns one of them.
- The complexity report, the flow diagram, the basic colors and the instructions for Copilot know the 51 new functions of `clrs.lib.std` for mathematics, files, texts, types, arrays and errors. The cost of `Repetir(s, n)` is the length of what it writes, so printing a triangle of asterisks costs Θ(n²); `BuscarBinario` costs Θ(log n), and a loop that empties an array with `ExtraerUltimo`, Θ(n).
- The complexity report knows the length of an array filled by a loop: adding n elements and then sorting them costs O(n log n). It also knows the length of what `Rellenar` and `Repetir` create, so a loop up to `Longitud(T)` has its cost.
- **The complexity analyzer follows the functions that are passed to others.** `Mapear(A, Doble)` costs Θ(n), and with a linear function, whatever corresponds. It works too with the functions of the program that receive another, such as sorting with a given order, and with functions declared inside others, which now have their own cost.
- **The complexity analyzer knows what an error does.** What comes after `LanzarError` or `TerminarPrograma` is not executed, and neither is what comes after calling a function that fails. `Asegurar(n >= 0, "…")` at the start of a recursion does not change its cost, and a loop that checks each element costs Θ(1) at best and Θ(n) at worst. `Intentar(F, [n])` costs what `F(n)` costs.
- The cost of every function of `clrs.lib.std` was compared with the work it does when it runs. `EmpiezaCon` and `TerminaCon` stop at the first different character, so their best case is no longer the length of the text, and `Reemplazar` and `ReemplazarPrimero` also count what they write: with a new text that grows, O(n m) and O(n + m).
- **The complexity analyzer follows `Techo` and `Truncar`** in loops, summations and recurrences, as it did with `Piso`: `F(Techo(n / 2))` with the base case `n <= 1` costs Θ(log n).
- Fixed false bounds of the complexity analyzer in loops and recursions that never end because of rounding. `F(Piso(n / 2) + 1)` with the base case `n <= 1` stays at 2 forever, and the report said Θ(log n). The same happened with `Redondear(n / 2)` and the base case `n <= 0`, with `Redondear(i - 0.5)`, with the middle point of an interval rounded up, with a square root whose base case leaves out 1, and with two functions that call each other. Now it follows the small values one by one, and gives a bound only if all of them reach the base case. It also solves cases it did not before, such as a binary search with `Redondear`.
- Fixed a false bound of the complexity analyzer when a variable holds one array or another, as in `B = A o []`: a loop that moved elements from `A` to `B` seemed to end.
- JavaScript names such as `parseInt`, `Math` or `process`, which worked in 3.0.0 only because programs ran on Node.js, do not exist in the SDK.

## [3.0.0] - 2026-12-28

This version changes the language, so most programs written for 2.x need adjustments. The README has a guide to update them, with the new name of every library function.

Known limit: on macOS with Apple Silicon, `node-gtk` 4.1.1 could not be loaded in our tests, so programs with a graphical interface may not open. Console programs and every tool of the extension work.

- Added block comments between `/*` and `*/`, on one line or across several. Block comments do not nest. Interior lines do not affect indentation. Code after the `*/` that closes a multi-line comment is rejected. An unclosed `/*` or a stray `*/` is reported as a lexical error at the delimiter.
- The formatter keeps block comments, including those between tokens, and shifts interior lines with their opening line so their alignment is preserved. Completion, signature help and function detection ignore code inside block comments.
- Editing from the flow diagram keeps block comments intact: it never inserts inside a comment, deletes a comment together with the statement whose line opens it, ignores its lines when inferring indentation, and rejects a comment typed in a field that would hide the code after it. A comment written to the left of its block now stays with the block when the next code line belongs to it, for `//` comments too.
- The editor colors block comments, also inside parentheses and brackets, and marks a stray `*/`. `Shift+Alt+A` toggles a block comment, and `Enter` inside one keeps the indentation.
- **Breaking change (3.0.0):** the standard and GUI libraries are renamed to PascalCase with full words. For example, `LONG` becomes `Longitud`, `LOGN` becomes `LogaritmoN`, `CAR_EN` becomes `CaracterEn`, `ES_NUM` becomes `EsNumero`, `A_CAD` becomes `ACadena`, `VENTANA_APLICACION` becomes `VentanaAplicacion` and `ESTABLECER_TEMA` becomes `EstablecerTema`. `PI()` and `E()` keep their names. The entry function is now `Principal` instead of `PRINCIPAL`. The old names are no longer recognized and there are no aliases: programs written for 2.x must update their calls, and a function named `PRINCIPAL` no longer runs automatically. GUI property and event strings are unchanged.
- Help, completion, hover, signature help, snippets, syntax highlighting, the flow diagram, the complexity report and the getting-started project use the new names.
- A function you declare with the name of a library function keeps taking precedence over the library. The editor now warns about it on the declaration, and the complexity analyzer analyzes your function instead of applying the library's cost.
- The documentation recommends PascalCase for your own function names. It is a recommendation only: any valid identifier still works.
- **Breaking change (3.0.0):** BROKER.95 is no longer part of CLRS Kit Español. The game will be rewritten and distributed as a separate extension that requires CLRS Kit, with no compatibility with the previous game. The **Jugar BROKER.95** command, its editor button, its getting-started step and its contextual-start option are removed, along with the game itself, its AI provider connections and its webview. With the new flow diagram engine, the package shrinks from 11.8 MB to about 3.1 MB. Version 2.x remains on the `2.x` branch.
- CLRS Kit 3.0.0 does not read, migrate or delete the data BROKER.95 saved in earlier versions: game progress, settings, the CIPHER conversation and AI provider API keys. The README explains how to delete them manually and recommends revoking those API keys with each provider.
- **Breaking change (3.0.0):** variables are now block-scoped. A variable exists from its first assignment to the end of the block where it was assigned: the program, a function, or the body of a `si`, `sino si`, `sino`, `mientras` or `para`. Assigning a name that is already visible reassigns it. Reading a variable before its first assignment or outside its block is now a semantic error, where it used to produce `undefined`. To use a variable after a block, assign it before the block, even if every branch of a `si` assigns it.
- The control variable of a `para` belongs to the loop and is not visible after it, unless it already existed before the loop. In that case the loop reuses it and it keeps its last value. Sibling blocks may reuse a name for distinct variables.
- A function that assigns a name creates a local variable in the whole function and never modifies the outer variable with the same name. Reading that name in the function before assigning it is now an error, where `total = total + 1` used to produce `NaN`. A function that reads a program variable not yet assigned now stops with a Spanish runtime error instead of `undefined`.
- The generated JavaScript declares variables with `let` and no longer uses `var`.
- The debugger shows only the variables visible on the paused line, also in breakpoint conditions and logpoints. Variables not yet assigned, or from a block that already ended, no longer appear.
- Completion offers only the variables visible at the cursor. Renaming keeps sibling variables independent, rejects a name that already exists in an inner block, and no longer produces duplicate edits for a `para` variable. Quick actions explain how to fix the new scope errors.
- **Breaking change (3.0.0):** the descending `para` is now written `bajahasta` instead of `bajando`, and `para` accepts an optional `paso` clause at the end of its header. Together they give the four forms of CLRS pseudocode: `para i = a hasta b` (to), `para i = a bajahasta b` (downto), `para i = a hasta b paso k` (to … by) and `para i = a bajahasta b paso k` (downto … by). `bajando` no longer exists and is reported as an ordinary syntax error, with no alias. `paso` is a reserved word and can no longer name a variable.
- As in CLRS, the step is a magnitude: it must be a number greater than zero, decimals included, and `hasta` or `bajahasta` gives the direction. A literal step of `0`, a negative literal or a literal that is not a number is a semantic error. The step is evaluated on every iteration, like the bound. A computed step that is not greater than zero stops the program with a Spanish runtime error that points at the step. Bounds stay inclusive: `para i = 1 hasta 10 paso 4` visits 1, 5 and 9.
- The complexity analyzer counts ⌊(b − a)/k⌋ + 1 iterations for a step the loop does not change, even a symbolic one: `paso k` is Θ(n k^-1 + 1), and an outer index used as the step gives the harmonic Θ(n log n). A step that depends on the loop is analyzed like the equivalent `mientras`, so `paso i` is Θ(log n). The report states that the index advances by `k`. A step the body changes is never treated as its entry value.
- The editor offers `paso` and `bajahasta` in completion and hover, highlights them, rejects them as rename targets and formats the `paso` clause. There is one snippet per form (`para`, `bajahasta`, `parapaso`, `bajahastapaso`). A quick fix turns `hasta … paso -2` into `bajahasta … paso 2` and removes the sign from a negative step with `bajahasta`.
- The flow diagram shows the step in the loop label, and the `para` node editor has an optional **Paso** field. Leaving it empty keeps the implicit step of 1.
- The `paso` argument of `CampoNumerico` and `Deslizador` is renamed `incremento` in help and snippets. It is passed by position, so existing programs keep working, and the `paso` property keeps its name.
- The last argument of `Conectar` is shown as `funcion` instead of `FUNCION` in inlay hints, help and snippets. It is passed by position, so existing programs keep working. The function editor of the flow diagram now suggests the name `Funcion`.
- Syntax errors are now short and specific. They used to list every token sequence the grammar allows, up to 380 for `x = (1`. An unclosed `(` or `[` is named and marked at its opening. Other errors say what was expected after which symbol, such as `una expresión` or `un operador`, and mark the symbol that fails. Indentation errors no longer show internal names such as `<DEDENT>`.
- The flow diagram shows the actual syntax error and its line instead of `Ocurrió un error interno inesperado`. Its error box, the coverage legend and the minimap no longer cover the execution bar, even when the bar takes two rows.
- Programs can now span several files with `incluir "./util.clrs"`, written in the header of the file, before any other statement. `./` is the folder of the file, `../` its parent, also outside the workspace, and `/` the root of its drive. Other drives and network paths are rejected. **Breaking change (3.0.0):** `incluir` is a reserved word and can no longer name a variable or function.
- Each file loads once, before the files that include it, and runs completely, including its `Principal`, before the including file starts. A file can use its own names and those of the files it includes, directly or indirectly, but never those of the file that includes it. It can reassign the global variables of an included file.
- **Breaking change (3.0.0):** the built-in functions are now two libraries that a program includes in its header, like a file: `incluir "clrs.lib.std"` for the standard library and `incluir "clrs.lib.gui"` for the GUI library. Every built-in function needs its library, `Longitud` too. `leer` and `escribir` remain part of the language. Programs written for 2.x must add these lines. Libraries also work in unsaved documents.
- A file sees the libraries it includes and those of the files it includes, directly or indirectly, but never those of the file that includes it. Without the library, its function names are free for your own functions. Replacing a function of an included library still works and shows a warning, and now affects only the files that see your function.
- Using a function without its library is an error that names the line to add. A quick fix adds it, and completion offers the functions of missing libraries last and adds the line when you accept one. Completion also suggests the library names inside `incluir ""`, hover says which library each function belongs to, and an included library that the file does not use is faded. The new `incluirbiblioteca` snippet writes the line.
- **Breaking change (3.0.0):** seven GUI components have names that say what they are for: `ENTRADA` becomes `CampoEntrada`, `ENTRADA_CONTRASENA` becomes `CampoContrasena`, `ENTRADA_NUMERICA` becomes `CampoNumerico`, `BOTON_ENLACE` becomes `Enlace`, `CALENDARIO` becomes `SelectorFecha`, `LISTA_VISUAL` becomes `CuadroLista` and `VISTA_COLUMNAS` becomes `Tabla`. There are no aliases. Their properties, events and actions are unchanged.
- Added `BotonRadio(id, texto, grupo)`, an option that excludes the others with the same `grupo`. The group is a name you choose, not a component. `alternado` reports first the option that turns off and then the one that turns on.
- Added `Interruptor(id)`, an on/off switch with the `activo` property and the `alternado` event. It keeps its own size instead of filling the space.
- Added `Grupo(id, titulo)`, a titled frame around related controls, and `Expandible(id, titulo)`, a section that opens and closes, with the `expandido` property and the `alternado` event. Each holds one child, usually a `Caja`.
- Added `Encabezado(id, texto)`, a title with three levels, and `Separador(id, orientacion)`, a dividing line.
- Added `Insignia(id, texto)`, a short badge that stands alone or sits on the corner of the control it contains. An empty text hides only the badge.
- Added `AyudaEmergente(id, destino, texto)`, the text shown when the pointer rests on another component or window. Each target has one, and it lasts as long as its target. `habilitado` turns it off.
- Added `SelectorHora(id)`, a time picker whose `valor` is `[hora, minuto]` or `[hora, minuto, segundo]`. The number of values you assign decides whether it shows seconds, and `valor_cambiado` reports the whole time once per change.
- Added `CuadroCombinado(id, opciones)`, a text field that suggests options as you type and also accepts any other text. `texto` is what the field contains and `seleccion` is the index of the matching option, or `-1`. It reports `cambio`, `seleccion_cambiada` and `activar`, always in that order.
- Added `Pestanas(id)`, a set of pages where one is visible at a time, and `Acordeon(id)`, a stack of titled sections where at most one is open. `AgregarSeccion(contenedor, titulo, contenido)` adds a section to either, `seleccion` is the index of the visible or open one, and `seleccion_cambiada` reports each change once.
- Added `Dialogo(id, titulo, padre)`, a dialog window with your own content. It does not stop the program: closing it hides it and keeps its content, and `cerrar` can cancel the close. It hides and ends with its parent window, and a hidden dialog does not keep the program running. A dialog can also be the parent of alerts and file selectors.
- Added `Menu(id, titulo, opciones)` and `BarraMenu(id)`. A menu bar holds menus, added with `Anexar` or `Preponer`, and each menu has a flat list of texts. Choosing one reports `opcion_activada` on its menu with the index and the text, exactly once. `Quitar` frees a menu for another bar.
- Added `MenuContextual(id, destino, opciones)`, the menu that opens with the right mouse button, the Menu key or `Shift` + `F10` on another component or window. Each target has one, and it lasts as long as its target. In text fields and selectable labels its options follow the editing commands.
- Added `MigasPan(id, ruta)`, a breadcrumb trail. Every item before the last one can be chosen, which reports `elemento_activado` with its index and text; your program decides whether to change `ruta`. `actual` is the last item.
- Added `BarraHerramientas(id)`, a horizontal or vertical toolbar for `Boton`, `BotonAlternable`, `Enlace` and `Separador`.
- Added `BarraDesplazamiento(id, orientacion)`, a scrollbar for a number between `minimo` and `maximo`, with `paso` and `pagina`. It works with the mouse and the keyboard and reports `valor_cambiado`. It does not scroll another component; `ContenedorDesplazable` does that.
- Added `ListaJerarquica(id)`, a list of items inside other items, in branches that open and close. `datos` is a list of `[clave, padre, texto]`, `seleccion` is the key of the chosen item or `NULO`, and `expandidos` holds the keys of the open branches. It reports `expansion_cambiada`, `seleccion_cambiada` and `elemento_activado`. Closing a branch remembers which inner branches were open and moves a selection inside it to the branch. Assigning new data keeps the selection and the open branches whose keys remain.
- Clicking a window blocked by a modal one no longer resizes the modal window.
- **Breaking change (3.0.0):** the common property `ayuda` is gone. `Establecer("guardar", "ayuda", "Guardar cambios")` becomes `AyudaEmergente("pista", "guardar", "Guardar cambios")`.
- Every visual component and window has a `cursor` property for the shape of the mouse pointer: `normal`, `puntero`, `texto`, `espera`, `cruz`, `mover` or `prohibido`. `NULO` restores the component's own pointer.
- **Breaking change (3.0.0):** `Casilla` no longer has the `grupo` property. Use `BotonRadio` for options that exclude each other. `BotonAlternable` keeps its `grupo`.
- **Breaking change (3.0.0):** assigning `valor` a number outside `minimo` and `maximo` in `CampoNumerico` or `Deslizador` is now an error. It used to be replaced silently by the nearest limit.
- **Breaking change (3.0.0):** `Colocar` rejects negative columns and rows. They start at `0`.
- The JavaScript generated for a GUI program is about 130 KB smaller. It no longer carries the editor help of the library.
- The generated JavaScript contains only the standard functions the program uses. A program is graphical when it includes `clrs.lib.gui`, even if it calls none of its functions.
- The call form of the flow diagram names the missing library when a call uses one of its functions, and checks the number of arguments of library functions.
- Including a file or a library twice in one header, a cycle, a missing file, an unknown library, two files that declare the same function or global variable without including each other, and a second `Principal` are errors. A problem inside an included file is shown on the `incluir` line that leads to it, with a link to its real location. Runtime errors name the file: `Archivo lib/util.clrs, línea 3`.
- The editor suggests folders and files inside an `incluir` path and opens the file with `Ctrl` + click. Go to definition, references and the call hierarchy work across files. Hover and completion say which file a name comes from. Renaming is allowed only from the file that declares the name and changes only that file. Diagnostics refresh when an included file changes, even without saving it.
- A file without `Principal` or global calls to user functions is assumed to be included by other files, so its functions are no longer reported as unreachable.
- The editor no longer underlines recursive functions. The two informational notices, for direct and for indirect recursion, are gone. The hint for unreachable functions and the warning for functions that hide a library function remain.
- The debugger steps into included files and accepts breakpoints in them.
- The complexity analyzer uses the real cost of included functions. The report lists the functions of every file and names the file of each one. Inline costs cover only the open file.
- The flow diagram has an **Inclusiones** panel to add and remove libraries and included files and to open those files, and a trail of file names to go back. It draws only the open file: calls to included functions are ordinary, editable nodes, and the call form suggests the functions of included files and included libraries. During playback, steps in other files are counted and shown as `Ejecutando util.clrs` while the call stays highlighted.
- The menus and controls of the flow diagram now follow the style of the VS Code settings editor, in light, dark and high-contrast themes. Its toolbar uses SVG icons in the style of Codicons for saving, exporting, creating a subprocess, centering, fitting the flow and toggling the minimap.
- The complexity report follows the same style and takes every color from the active VS Code theme. Its status colors and growth curves used to be fixed and were hard to read in light themes.
- Hiding the **Inclusiones** panel now has a short exit transition, like the one it already had when shown. It is disabled when the system asks for reduced motion.
- The editor toolbar is reorganized. It now shows, in this order, the **Crear** and **Ejecutar** menus and the **Depurar**, **Diagrama de flujo**, **Complejidad algorítmica**, **Requisitos** and **Generar código JavaScript** buttons. The **Inicio** menu is gone: the guided start, the contextual start and Copilot CLI support are available from the Command Palette, and the guided start still appears in the VS Code walkthroughs.
- **Mostrar/ocultar costo algorítmico** is now available only from the Command Palette. Inline costs stay hidden by default.
- Added the **Mostrar/ocultar indicaciones (Inlay Hints)** command, which shows or hides the parameter names in calls. They are visible by default.
- **Breaking change (3.0.0):** the **Exportar diagrama de flujo SVG** command (`CLRS.exportSVG`) is removed. Use the export button in the flow diagram toolbar.
- **Generar código JavaScript** produces a single JavaScript file for the whole program, with no absolute paths in it.
- The complexity report exports each function as a PDF with the new **PDF** button. The document has a page header with the extension icon and name and the file name, the asymptotic notation and growth chart of each case, the highlighted source of the function, and every section of the report broken down. Its text can be selected and searched. In a restricted workspace, exporting requires trust.
- The **Ir al código fuente** button of the complexity report is now **Ir**.
- Fixed long names, titles, badges and formulas spilling out of their panels and controls in the complexity report. In a narrow editor group the report uses its whole width.
- The figures and edit fields of the flow diagram use the font family, size and weight set for the code editor, and each figure is sized for that font. Figures used to be measured with a different font, which left them too wide or too narrow.
- Fixed exported SVG diagrams drawing a long label on a single line that spilled out of its figure.
- Fixed formulas in the complexity report that showed names of several words, such as `dato de longitud`, without spaces.
- The flow diagram has a new drawing engine, written for CLRS Kit, instead of a third-party library. A program of 500 figures appears in about 20 ms, where it took more than a second. The limits of 500 connections and 50,000 characters are gone: programs of up to about 16,000 figures are drawn, and moving around, searching, playback and export cover the whole program.
- The flow diagram lays out each function from its structure. Branches have their own lane and an even spacing, a loop returns around its body, and arrows no longer cross figures, labels or each other. The three connection styles are drawn differently, and **Curvo** is really curved.
- The flow diagram stays visible while it is redrawn, and changing the theme only changes its colors. Text, outlines and arrows have enough contrast in the six themes, whichever editor theme you use. Figures at rest no longer have a soft shadow.
- An exported SVG looks exactly like the diagram in the panel, is much smaller, and keeps its text inside the figures on a computer that does not have your font. Consecutive spaces of a text are kept.
- Playing back an execution in the flow diagram has a new animation: a comet travels along the connection, lighting it up as it goes, and on arrival its light surrounds the next figure and fades out in a wave. The executed path uses a more intense green that stands out on light and dark themes.
- A `para` loop is a single figure in the flow diagram. The decision that used to follow it is gone: the header already states the start, the limit and the step, so checking and updating the variable are implied, and each turn is one step of the playback.
- While an execution is played back in the flow diagram, every step says what the program is doing, always in the same style: **Asignando total = 0**, **Evaluando si total > 5**, **Llamando a Doble(2)**. Several figures used to show nothing.
- Playback in the flow diagram has a new **0.1×** speed to follow the program very slowly.
- The arrows of the flow diagram have a new head, and it no longer overlaps the line when you point at them.
- The button that hides the **Inclusiones** panel is now an icon.
- Fixed test coverage never appearing on the flow diagram. It had been missing since 2.0.5. It now also appears on the diagram of a selection.
- Fixed the flow diagram confusing a `si`, `mientras` or `para` written right after a loop with that loop. Playback showed the wrong step, and the cursor, errors and coverage marked the wrong figure.
- Fixed several problems when playing back an execution in the flow diagram. Playback now advances while the program is still running, a runtime error no longer removes the end of functions that had already finished, a breakpoint in a GUI program no longer repeats a step, and showing a single function keeps the step you were on.
- The flow diagram keeps its zoom and position when you edit it, change the code or change the connection style, and the point you were looking at stays centered when the panel is resized. **Ajustar** and centering use the space left free by the toolbars, the panels and the open form.
- The flow diagram is no longer redrawn when a change does not affect it, such as a comment, a blank line or a syntax error while you type. With invalid code, the error and the cursor mark the figure they belong to, and the edit form says why it cannot apply changes.
- An open edit form of the flow diagram follows its figure when the code changes and keeps what you typed. Focus returns to the diagram when the form closes.
- A figure of the flow diagram shows several states at once, such as an error, a search match and its coverage, instead of only one of them.
- Clicking a line of the flow diagram selects that connection, also where several of them run close together.
- Fixed exporting the flow diagram when a text contains a control character. The SVG was saved but no viewer could open it.
- Exporting the flow diagram while it is being redrawn now waits for the new drawing instead of reporting that there is no diagram.
- The flow diagram keeps up with programs that run many steps. It no longer goes through the whole execution again each time new steps arrive.
- The flow diagram of a large program appears sooner. Its analysis takes up to four times less, and while you type in a large file the diagram waits until you pause. Diagnostics and completion of large files benefit from the faster analysis too.
- A flow diagram that does not fit in the panel now opens at the beginning of the program. It used to open at the center of the drawing, which could be empty. However long the program is, you can zoom in until the text is readable.
- When a program is too large to be drawn or exported whole, the message says what you can do. If drawing fails, the panel says so and offers to try again instead of staying empty.
- When two functions have the same name, the flow diagram draws both, and you can fix the error by renaming either of them from the diagram.
- **New testing library (3.0.0):** `incluir "clrs.lib.tst"` gives access to eleven functions for checking a program from CLRS itself. The expected value always goes first, as in `AfirmarIgual([1, 2, 3], Ordenar([3, 1, 2]))`. `AfirmarIgual` compares the content of arrays, including nested ones, and `AfirmarDistinto`, `AfirmarVerdadero`, `AfirmarFalso`, `AfirmarAproximado` and `AfirmarContiene` complete the assertions. `AfirmarError(Retirar, [100, 500])` checks that a call fails and returns its message. `FallarPrueba` and `OmitirPrueba` end a test.
- When an assertion is not met, the program stops with exit code 70. The message shows both values as they are written in CLRS, the first position where they differ and the line of the assertion. It points out differences that are easy to miss: only the type, the case, the spaces, the accents or the last decimals change.
- A file whose name ends in `.prueba.clrs` is a test file: **Ejecutar código CLRS** runs its tests instead of the program and shows a summary in the terminal. Each function whose name starts with `Probar` is a test. A test with parameters takes its data from the function with the same name that starts with `Casos`, and each row is an independent case. The exit code is not zero if a test does not pass.
- **Breaking change (3.0.0):** `.clrs-tests.json` files no longer work, and their comparators and JSON schema are gone. Tests are now written with `clrs.lib.tst`; the README explains how to move a case.
- The generated JavaScript no longer carries coverage marks. Coverage is only measured when you ask for it in the Test panel.
- **Crear archivo de pruebas CLRS** replaces **Crear suite de pruebas CLRS**: for `orden.clrs` it creates `orden.prueba.clrs` in the same folder with a passing example, or opens it if it already exists. The example projects, the walkthrough, the guide and the Copilot instructions now use `clrs.lib.tst`, and the snippets `prueba`, `pruebacasos` and `archivopruebas` write the structure. The command id changed from `CLRS.createFirstTestSuite` to `CLRS.createTestFile`.
- The VS Code Test panel lists the tests of every `.prueba.clrs` file, also while you type, and runs a file, a test or a single case. The editor shows a run button next to each test and marks each failure on its line. Tags work in the panel filter, as in `@clrs:lenta`. A test file outside the open folder is listed too while it is open.
- **Step through a test in the flow diagram:** when the diagram shows a `.prueba.clrs` file, its playback bar lists the tests of that file. Before running, choosing one moves the view to its function. Running marks each test with its result, lists each case separately and opens the first one that does not pass, on the figure where it failed and with the reason below. Playback covers only the chosen test, starting at its function, and includes the events that a graphical test triggers. It works with **Ejecutar código CLRS**, from the Test panel and after debugging. A test stopped by an endless loop keeps the steps it took. Editing the file clears the results.
- Running a program from the editor is faster. Recording its steps for the flow diagram reopened a file at every step, which cost almost two seconds in a program that reaches the limit of 10,000 steps, and now takes a few hundredths of a second.
- The flow diagram keeps the first 100,000 steps of a program instead of 10,000. Beyond that, a notice below the playback controls says how the rest went, such as `Se muestran los primeros 100,000 pasos; el programa siguió hasta terminar.`, instead of the word `limitada` next to the counter. Each test keeps up to 10,000 steps, as before.
- If a program failed after the steps the flow diagram keeps, the last one it shows is no longer marked as the one that failed.
- Showing an execution in the flow diagram of a very large program is much faster. Every step looked through all the figures of the program: with 9,600 figures, 100,000 steps took more than 40 seconds and now take about one.
- Fixed temporary folders left behind when VS Code closed right after running or debugging a program. They could keep the values of its variables. VS Code now removes them as it closes, and also removes, when it opens, those that a sudden close left more than a day ago.
- The playback bar of the flow diagram uses drawn icons, like the upper bar, instead of text symbols, and is arranged in three groups: running the program, moving through its steps, and the current step with the speed. The step counter separates thousands.
- Fixed the **Inclusiones** button and the minimap of the flow diagram overlapping the playback bar when it takes two rows in a narrow panel.
- **Run Tests with Coverage** measures the files a `.prueba.clrs` file includes: VS Code colors their lines and shows a percentage per file, and the flow diagram marks the same on each figure. Results of several test files that include the same program are added up. The percentage in the diagram is now calculated like the one in VS Code, which also counts both outcomes of each condition.
- Fixed debugging getting stuck if the file where the program announces a pause was busy at that moment, for example while an antivirus was scanning it. The program stayed paused and the editor did not show it.
- A test, a single case or a whole file can be debugged from the Test panel, in one session with breakpoints and variables, also in the files it includes. Without breakpoints in those files it stops at the first line of each test. It runs what the editor shows, without saving any file. There is no time limit while debugging, and **Depurar código CLRS** on a test file debugs its tests.
- Every case starts from scratch, with new program variables. An endless loop, a crash or running out of memory only loses its own case. A test waits for the GUI events it causes, and needs no input from the terminal.
- The Problems panel warns about tests that check nothing, missing or unused cases, files without tests, tests outside a test file and misplaced tags. Tags are free words written as `/* @etiquetas lenta, examen */` before a test.
- `PrepararEntrada` sets what the following `leer` statements receive, and `ObtenerSalida` returns the lines written with `escribir`, so a whole program can be checked.
- A function that calls itself without end now says so and suggests checking the case that ends the recursion, instead of showing a general error.
- Fixed programs saved by other editors, such as Notepad, with an invisible mark at the start of the file. They worked in the editor, but running or including them reported an unrecognized character.
- Programs can declare their requirements in block comments. `#id`, `#requisito` and `#descripcion` declare one, `#titulo` starts a table with any title you choose, `#cabecera One:Two` names its two columns, and the other labels are its rows. `#proyecto` gives the project its title and makes its folder the root. `#implementa` and `#verifica` link the code that follows to a requirement. After a colon, `#verifica` can carry the result of the test, as in `#verifica RF-001:Aprobada`, which the window and the exported files show.
- The editor colors the reserved words, symbols and identifiers of those comments with the active theme. Ordinary comments keep their color.
- The Problems panel warns about misspelled or misplaced labels, wrong indentation, repeated identifiers, and links or dependencies that point to a requirement that does not exist. Warnings cover the whole project and never prevent a program from running. Two `#proyecto` in the same folder are reported as an error.
- A function with a comment before it on the same line, such as `/* note */ Sumar(a, b)`, is recognized by completion, hover and signature help while the program has errors. Words inside a block comment are no longer colored as code in that case.
- Typing `#` in a requirement comment suggests the labels, sections and headings that are still missing, in the right place. After a label it suggests common values, the next free identifier or the requirements of the project. Five snippets write a whole comment: `requisito`, `requisitocompleto`, `proyecto`, `implementa` and `verifica`.
- Hovering a label explains it, and hovering an identifier summarizes its requirement. `Ctrl`+click on an identifier opens its declaration, and **Find All References** lists its dependencies and linked code.
- Completion no longer offers functions and keywords inside comments.
- Fixed the `Enter` rules of the editor, which VS Code was ignoring. Splitting a `//` comment continues it on the next line, and `Enter` keeps the inner indentation of a ` * ` line.
- **Mostrar especificación de requisitos**, also a button in the editor, opens every requirement of the project in one window. The panel on the left has a search box and a list with each requirement and its file; the document on the right has its description, its tables and the functions that implement or verify it. **Ir** opens the line where the requirement is declared. The window follows your changes as you type, and files you create, move or delete, without losing your place. The panel can be hidden, and the arrow keys move through the list.
- The list of functions of the complexity report can be hidden with a button, so the report uses the whole width. The button replaces the general status bar; each function keeps its own status.
- The **PDF** button of the requirements window exports the whole specification with the look of the complexity report: the project with its totals, a box for each requirement, numbered sections and tables that repeat their headings on the next page. The identifiers of the dependencies are links to their requirement.
- **Filtros** in the requirements window narrows the requirements by type, missing implementation or verification, status, priority and file. It starts folded and with nothing selected. The PDF and Markdown files contain what the window shows; a filtered file states how many requirements it has and which filters were used, and its name ends in `-requisitos-filtrados`.
- The **MD** button of the requirements window saves the specification as plain Markdown: headings, descriptions and tables, ready to edit, convert or hand to an agent.
- The complexity report has a search box, **Buscar función**, instead of the drop-down with every function. It finds words of the name, the parameters or the file, in any order and ignoring accents. The list can be used with the arrow keys.
- The tab of the complexity report is now titled **Análisis de complejidad**, followed by the name of its file.
- A program without functions shows a notice in the complexity report that explains how to start, instead of an empty page.
- The flow diagram, the complexity report and the requirements window share the same loading and error screens. The error screen says what happened and on which line. A program that already had an error when its flow diagram was opened used to appear as an empty program.
- A view that cannot be loaded, or that fails, now says so instead of staying blank.
- The menu to insert a figure in the flow diagram has new icons. Each one has the shape that the figure has in the diagram.
- When you insert a figure in the flow diagram, a single sentence says where it will go, such as **Se insertará al inicio de Principal, antes de «x = 1»**.
- The fields to insert a figure or create a function in the flow diagram start empty, with an example as a hint. Every form of the diagram warns about a field only after you leave it, not while you type.
- **Breaking change (3.0.0):** each statement takes its own line. Two statements on one line (`a = 1 b = 2`) and an expression that continues on the next line (`x = 5` followed by `- 3`) are now errors. An expression may still span several lines inside parentheses or brackets.
- **Breaking change (3.0.0):** a string ends on the line where it starts. Use `\n` for a line break. An unclosed string is now reported where it opens, instead of at a quote of a later line.
- Fixed `no` before a comparison: `no a == b` and `no a > 10` negated only `a`, so `si` and `mientras` could take the wrong branch.
- Fixed two consecutive signs: `- -x` subtracted 1 from the variable `x`. `-x ^ 2` and a call raised to a power, such as `F(x) ^ 2`, stopped the program with an internal error. An exponent may now have a sign: `2 ^ -1`.
- Fixed `!=`, which ignored types while `==` did not: `"1" == 1` and `"1" != 1` were both false. They are now always opposites, also in breakpoint conditions. An array position without a value equals `NULO`.
- Names that start with `VERDAD` or `FALSO`, such as `VERDADERO`, are now valid.
- Clearer errors for common mistakes: a reserved word used as a name (`y = 2`), `=` instead of `==`, chained comparisons (`0 < x < 10`), accented letters in names, symbols from other languages (`&&`, `≤`) and invisible characters. Errors appear in the order of the file, and an incomplete line is marked on that line instead of the next one.
- The location of a statement now covers exactly its text. It used to end at the last operator or comma, and a `si`, a loop or a function reached into the following statement.
- The README explains that assigning an array to another variable does not copy it, and shows the order of operations.
- Completion offers only the names you can use at the cursor while you type too. With any error in the file, it used to offer variables of blocks that had already ended and functions declared inside others, and it left out the parameters of an inner function. The body of a function you start writing already knows its parameters.
- Go to definition, references, the outline and the call hierarchy keep working when the file has errors in other lines, except syntax errors. They also work with the cursor right after a name, as does renaming.
- Renaming rejects a name that another function assigns in one of its blocks: that function would stop reading the renamed variable.
- Parameter hints and signature help belong to the function that is really called, also when it comes from an included file or two functions share a name. Signature help no longer closes inside an argument such as `F(1, 2 y (3`.
- Hover no longer explains words inside comments and strings, and completion no longer suggests code inside a string. Completing the name of a call that already has parentheses changes only the name.
- The quick fix that replaces `=` with `==` is offered only for the condition with that error, also when it spans several lines. The advice for an undefined function says that a declaration needs its statements below, because a comment is not enough.
- Accepting a suggestion inside an `incluir` path replaces the part already written after the cursor, and the link to the file works even if the rest of the file has errors.
- In a project opened through a symbolic link, a `subst` drive or a Windows short name, definitions, unsaved changes and breakpoints of included files belong to the files you have open. They used to open a second copy.
- The editor is faster in large files. With 4,500 lines, completion, signature help, parameter hints and colors take 30 ms together instead of 1.4 seconds after each change. With ten included files, each change is analyzed in 24 ms instead of 115.
- On Linux and macOS, a program no longer loses its last lines of output when whoever reads them is slower.
- **Breaking change (3.0.0):** an array must be created before writing to its positions, with `A = []` or with its values. `A[0] = 1` used to create the array, and to replace a number, a text or `NULO` with one without notice. Each row of a matrix is created too: `M[0] = []` before `M[0][0] = 1`. The editor marks a missing array and its quick fix adds `A = []` in the right place.
- **Breaking change (3.0.0):** inside a function, `A[0] = 9` changes the array of the program. It used to create a local array when the function did not receive it.
- **Breaking change (3.0.0):** an index must be an integer from zero. A negative, decimal or non-numeric index stops the program and the message shows it; it used to read nothing or store a hidden value. The characters of a text can be read with an index but not changed. The editor reports the uses that would always fail, and the program, the tests, the debugger and exported projects give the same message for the rest.
- **Breaking change (3.0.0):** `escribir` shows values as they are written in CLRS: `VERDAD`, `FALSO`, `NULO` and whole arrays such as `[1, "dos", FALSO]`, also when joined to a text. A matrix that does not fit in one line has one row per line. It used to show `true` and `null`, cut long arrays and give a special meaning to `%d`.
- **Breaking change (3.0.0):** `Copiar` copies the arrays inside an array too, such as the rows of a matrix. The complexity analyzer counts the elements of every level and knows that no row is shared.
- **Breaking change (3.0.0):** a call must have one argument for each parameter of the function. `Doble()` used to run with `NULO`, and `Doble(3, 4)` ignored the second argument. The editor marks the extra arguments, or the call that lacks some, and says which ones: `«Sumar(a, b)» recibe 2 argumentos, y aquí hay 1. Falta «b».` It also applies to methods, to the array of `AfirmarError`, to breakpoint conditions and to every library function: `Aleatorio()`, `Dividir(texto)`, `Unir(datos)` and `Subcadena(texto, 2)` need all of theirs. Only the amount of `Reservar` and the functions that reserve like it can be omitted. A function stored in a variable is checked when it is called.
- **Breaking change (3.0.0):** `Principal` cannot have parameters, because it runs by itself and nobody would give them a value. A function connected to an event can declare fewer parameters than the values the event gives, but not more.
- A position without a value and a function that returns nothing are always `NULO`. They used to be an undefined value that showed up as `undefined`, `NaN` or an empty array.
- Fixed `leer` with redirected input: a program that read more than one value stopped with an internal message of Node.js. When the input runs out, the program says so. In a terminal, several lines pasted at once are kept for the next `leer`.
- Fixed errors shown on the wrong line: after calling a function, an error later in the same line was reported inside that function.
- Clearer errors while running: calling something that is not a function, giving a library function a value it cannot use, and reading or writing a file name what is wrong. For example: «`Longitud` necesita una cadena o un arreglo, y recibió `NULO`».
- Fixed `Reemplazar` giving a special meaning to `$&` or `$1` in the new text, and `EsCadenaNumerica` accepting `VERDAD`, `NULO` and arrays.
- Programs run between 1.3 and 4 times faster, and up to 9 times faster if they used to fill arrays by position.
- The debugger does not list a variable until it has a value, instead of showing it as `indefinido`.
- Fixed the complexity analyzer stating that a loop ends when a function it calls makes a global array longer, or when that array is also the one the function receives.
- The VSIX now contains only the files listed in `package.json`, so a stray file in the project folder can no longer end up in the package. It also drops `.gitignore`, an unused image and icons nobody uses.
- GUI programs start about 37% faster on Windows (1.92 s to 1.22 s in our measurements). A program no longer repeats the environment check its launcher just made, and an unchanged private GTK installation is not loaded again only to check it.
- In a GUI program, functions that only compute no longer wait internally, so recursion is faster and endless recursion is reported with its line.
- Responses to GUI events now run one at a time. Two responses that could open a dialog used to interleave, for example mixing the rows of two searches in one table. Another response can still start while one waits for a dialog or `leer`.
- `Cerrar` now closes a window that was never shown and reports `cerrar`. The program used to keep running forever.
- State events are no longer missed: `SelectorFecha` reports another month or year with the same day, `ListaDesplegable` reports another text in the same position, and `CuadroLista` and `Tabla` report a selection that moves when rows or the selection mode change.
- Assigning `NULO` to `icono` keeps the text or the image when there is no icon. `opacidad` and `alineacion_texto` read back the exact number you wrote.
- **Breaking change (3.0.0):** `Tabla` shows logical values as `VERDAD` and `FALSO`, like `escribir`. It used to show `Verdadero` and `Falso`.
- Values GTK cannot store are now errors instead of being lost: margins and grid spacing above 32767, `longitud_maxima` above 65535, and texts with a null character.
- An array position without a value is `NULO` in GUI functions too, so a table row can have empty cells. GUI functions that return nothing give `NULO`.
- Choosing a folder with a `DialogoArchivo` that has filters no longer prints GTK warnings on Windows.
- Preparing the GUI library waits for Windows to release the new files, and no longer gives up on slow disks or connections.
- Fixed the complexity analyzer stating a wrong order when a function changes one of its parameters. `m = n` followed by a loop that halves `n` and runs to `m` inside was Θ(n) and is now Θ(n log n). A value the analyzer cannot follow after a branch, a loop or `leer` is no longer confused with another one of the same variable.
- Fixed wrong best and worst cases of recursive functions. The best case of a recursive insertion sort is now Θ(n), not Θ(n²). A recursion that passes something else to the next level, such as `F(n - 1, FALSO)`, no longer gets the cost of its first level at every level. When a second parameter takes part in the work, the order includes it correctly: halving `n` and running to `m` at each level is Θ(m log n), not Θ(log n + m).
- Fixed best and worst cases taken from another function that the caller cannot cause. After `A[0] = x`, searching `x` in `A` is O(n), not Θ(n), in the worst case. Calls with a constant or negative argument, such as `G(5 - n)`, or with an array that grew before the call, no longer assume that the argument is large or unchanged.
- Fixed the complexity of loops whose limit is an absolute value or a quotient of a subtraction, and of programs with a variable named `c`.
- The complexity analyzer finds more tight bounds: the best case of most recursive functions, recursive selection sort, recursions with several loops and `i = i * i`. When only an upper bound is known, the report also shows the cost every run has.
- Complexity results no longer show conditions about internal loop indexes.
- The complexity analyzer is 3 to 4 times faster, and 5 times faster on the slowest programs. Merge sort takes 0.3 s instead of 1.1 s.
- Fixed wrong complexity orders when part of the work is done only for small values. A base case that runs to `m` is counted once for each leaf of the recursion: with two calls that halve `n` it is Θ(n·m), not Θ(n + m). A loop from `i` to 5 that runs to `m` inside a loop over `i` is O(n·m), not Θ(n). Work done at a single level, as in `si k == 1`, is no longer charged to every level.
- The complexity analyzer no longer assumes that a value it does not know is large, such as an element of an array, `i % 7` or a variable that decreases in every turn. The order used to leave out loops that do run.
- Fixed the complexity analyzer depending on names. A variable named like a JavaScript property, such as `constructor`, made it fail or state a wrong order: three nested loops were Θ(n) instead of Θ(n³). The value of a function named `TAREA` was confused with the cost of another one named `AREA`, and your own `max`, `floor`, `ceil`, `salida` or `celdas` with an operation of the analyzer.
- The complexity analyzer recognizes a function that returns the larger or the smaller of two values by what it does, whatever its name.
- Fixed formulas in the complexity report and its PDF that said something else. `Θ(2^(n - 1))` raised only the parenthesis, `min(n, m)` was drawn as a product of letters, and `columnas_max` as `columnas` with a subscript. Inline costs wrote `base * altura` as `alturabase`; they now write `altura·base`.
- Fixed the growth chart of the complexity report drawing the wrong curve for many orders. `Θ(n m)` was a straight line and `Θ(n (log n)^2)` a logarithm. With several measures, all of them grow at once.
- The formulas and explanations of the complexity analyzer no longer show its internal names, such as `salida(i@14:5, 0, n)`, `#i:iteration` or `floor`. They use `⟨i⟩` for the value a variable has after a loop, `i'` for the turns of a loop, and `⌊ ⌋`, and explain them. Two different moments of the same variable are no longer added together.
- Fixed the complexity report not opening for programs with a long chain of calls or many functions that call each other. The chain of calls shows each call once, where quicksort used to show the same one twelve times, and says in which report the rest is. The call graph shows every direct relation instead of eight functions at most.
- When an order cannot be determined, the complexity report now gives the specific cause and its line, as the editor already did. A result that is not determined no longer names a rule.
- Fixed the inline cost of `si`, `mientras` and `para` outside functions, which left out everything inside them. Two nested loops cost the same as one. They now show their order, and the lines inside them show their cost.
- Inline costs no longer add conditions that always hold for large inputs, such as `[n > 1]`, and a line with a known order no longer lists pending reasons.
- When the best case is Θ(f) and the worst case is known to be O(f), the worst case is now Θ(f) in every case. Some used to say "between Ω(n) and O(n)".
- The complexity report and the inline costs now update when an included file changes. Hiding inline costs clears every visible editor, not only the active one, and costs are recalculated when you stop typing instead of on every key.
- The complexity report, the flow diagram and the requirements window open about 0.3 s sooner, and the loading screen no longer flashes. Screen readers can read the formulas of the report.
- Editing a figure of the flow diagram writes only the fields you change. It used to delete the comments of the line, join an array written on several lines and turn `1e3` into `1000`, even when you accepted without changing anything.
- Fixed deleting a `sino si` that is inside a `sino` from the flow diagram, which deleted the whole `sino`. An instruction written on several lines, and the last one of a `sino` with a comment, can now be deleted.
- What you insert from the flow diagram goes right after the previous instruction, and no longer between a comment and the instruction it describes. A new function always goes before `Principal` and its comments.
- A `si` or a `mientras` inserted from the flow diagram starts with `escribir "Pendiente"`. It used to start with `escribir resultado`, a variable that did not exist.
- The flow diagram draws a function declared inside another one in its own frame, where you can edit it. One of its arrows used to cross into the function that contains it, and it could not be edited.
- Fixed the flow diagram of a part of a function, which did not open when you selected complete lines or a condition with a `sino`. The selection can also start at the first letter. You can edit the code from that diagram, and an edit that would leave errors in the rest of the file is not applied.
- The flow diagram keeps working after you close the tab of its file. Using it opens the file again, and shows what the file has now if it changed. Its buttons used to do nothing, and an edit never finished. Saving a new file for the first time keeps the same panel.
- When an edit cannot be applied, the form of the flow diagram names the field, says why and returns to it. **Enter** accepts from every field, and text pasted in several lines becomes a single one.
- Debugging is much faster. A loop of 20,000 turns took more than 25 seconds under the debugger, and now takes half a second.
- A `para` stops once per turn in the debugger, when it checks its limit. It used to stop twice, so stepping seemed to do nothing, a breakpoint on it stopped twice and its hit count doubled. A condition such as `i == 3` now works on that line.
- A breakpoint on a line without an instruction, such as a comment, a `sino`, the header of a function or a line inside an array, moves to the instruction where the program will stop. It used to look active and never stop.
- Fixed the debugger losing an order that came right after another one, such as **Pause** after **Continue**, or a breakpoint changed right after a step. The session was left waiting forever.
- Fixed logpoints and hit counts ignoring a line where the program had already stopped for another reason, such as the first one.
- Stopping in the debugger no longer selects the instruction in the editor. A flow diagram opened after a stop showed only that instruction, or an error, instead of the whole program.
- **Run Without Debugging** runs the program without stopping. It used to debug it. In a test file it runs the tests.
- A breakpoint condition that calls a function of your program with the name of a library function is now rejected. It used to call the one of the library.
- `launch.json` accepts a relative path, and variables such as `${input:program}`, in `program`. A new `launch.json` uses `${file}`, not the path of the open file.
- In the debugger, an array with more than 100 elements shows how many are missing at its beginning, not in a second group.
- When a file has no tests, the message says how a test must be named. `Probarla` or `Probar_0` used to get a message saying that no function starts with **Probar**.
- The requirements window keeps the requirement you were reading when you clear the search or the filters. It used to go back to the start of the document.
- Requirement warnings and the requirements window no longer read every file of the project again each time you stop typing. In a project of 1,500 files, that blocked the extension for more than half a second.
- **Generate JavaScript code** waits when another program is using the folder of the exported project for a moment, such as an antivirus. It used to fail. If a terminal is open in that folder, the message now says so.
- The copy of the previous export no longer includes `node_modules`, which `npm ci` creates again.
- A test file can no longer be exported as a JavaScript project. The project did not run any test, and finished without errors.
- Fixed exporting a program whose name contains `node-gtk`.
- Fixed a link with `!` before it becoming an image, without its text, when requirements are exported to Markdown.
- Fixed running or debugging a new program that is not saved yet, the first step of the guided start. VS Code asked for a name and saved it, but its editor closed and CLRS tried to run a file named `Untitled-1`. The saved file now stays open and is the one that runs.
- Commands always act on the program you are using. With the cursor in the **Output** panel, where the export leaves its instructions, the buttons of the program answered that there was no open project. From the guided start, the complexity report did not open and creating tests ignored your program.
- With two programs side by side, each button acts on the program of its own editor, not on the active one.
- **Generate JavaScript code** no longer needs an open folder. It asks you to save a new program first, because the project is created next to it.
- Fixed the colors of `y`, `o` and `no`, which looked like variables, or like functions before a parenthesis. Numbers such as `1e5` are colored too, and a text that ends with a backslash no longer changes the color of what follows.
- The guided start shows its illustrations without a connection, and always those of the installed version. They used to be downloaded from GitHub.
- Messages about exporting say what happened instead of starting with `Error interno`. Without Node.js they say which versions work, and no longer mention the GUI library in a console program. Canceling an export is no longer shown as an error.
- Removed two internal commands that did nothing, `CLRS.generateCodeDiagram` and `CLRS.copyCostExpression`.
- In the Marketplace, the extension is now listed under **Programming Languages**, **Debuggers**, **Testing** and **Education**. It was in **Language Packs**, the category for translations of the interface.
- **New memory library (3.0.0):** `incluir "clrs.lib.mem"` lets a program reserve, use and release memory as in C, with eleven sized types such as `Entero32`. `Reservar`, `ReservarEnCero`, `ReservarAlineado`, `Redimensionar` and `Liberar` manage blocks, which are used like arrays. Using a released block, releasing it twice, going out of bounds, reading an element without a value or storing one that does not fit stops the program with an explanation and the lines involved. A program that ends with unreleased blocks says where each one was reserved, also when exported. Normal variables and arrays do not change.
- Pointers in `clrs.lib.mem`: `*p` reads or changes the element a pointer refers to, `Direccion(datos[2])` gives a pointer to an element, and pointers can be moved, subtracted and compared inside their block, also in a `para`. `CopiarMemoria`, `MoverMemoria`, `RellenarMemoria`, `CompararMemoria` and `BuscarEnMemoria` work on several elements at once. `*` in front of a name only exists with this library; `2 ** 3` explains that a power is written with `^`.
- Structures in `clrs.lib.mem`, for linked lists, trees and graphs: a name alone on its line with typed fields below, such as `clave: Entero32`. `Reservar(Nodo)` gives a pointer to one, `x.clave` reads or changes a field, and accesses can be chained as in `x.siguiente.clave`, `nodos[2].clave`, `pila.datos[0]` or `(*p).clave`. Fields are laid out as in C; `Tamano(Nodo)` and `Desplazamiento(Nodo.siguiente)` show it. Structures can be used before they are declared and from the files that include theirs. The editor colors, formats and explains structures and fields, suggests them after the dot, lists them in the outline and points out fields that no structure has. `A.longitud` explains that the length is `Longitud(A)`.
- Ownership in `clrs.lib.mem`, as in Rust: a block from `ReservarConPropiedad` has a single owner, which is the variable that stores it, or a field or position of another block with ownership, and is released with it. That happens at the end of the block of code, also after `retornar` or an error, and when the owner gets another value. Releasing a node releases what it owns, so dropping the first one releases a whole list. `Transferir(a)` passes the ownership and `Clonar(a)` copies the block and everything it owns. `b = a` and `F(a)` stop the program and explain how to choose between them. Programs without ownership generate the same JavaScript as before.
- Loans in `clrs.lib.mem`, as in Rust: `Prestar(a)` lets several variables or functions read an owned block, `PrestarMutable(a)` lets a single one change it, and `FinalizarPrestamo(p)` ends a loan early. A loan covers what the block owns, so a list can be traversed with `actual = Prestar(actual.siguiente)`. Changing a block while it is lent, or its owner ending before the loan, stops the program and says where the loan started.
- Shared ownership in `clrs.lib.mem`, as with `Rc`, `RefCell` and `Weak` in Rust: a block from `ReservarCompartido` can have several owners and is released with the last one. `Compartir(a)` adds an owner and `ContarReferencias(a)` counts them. `ReferenciaDebil(a)` points to the block without owning it, so a child can refer to its parent, and `EstaVigente(d)` tells whether the block still exists. Blocks that own each other are never released: when the program ends, the notice of unreleased memory lists them separately and suggests a weak reference.
- Methods for structures in `clrs.lib.mem`, as in Go: `Persona.CumplirAnios()` declares one next to its structure, `p.CumplirAnios()` calls it, and `este` is the structure it was called with. Two structures can have a method with the same name; the one of the structure the pointer refers to is used. Calling a method does not give away an owned block, and nobody can release or transfer it until the method ends. The editor suggests methods after the dot, shows their help and parameters, and points out methods that no structure has. Diagrams draw them with their full name. A method can only be called: it cannot be stored or passed to another function.
- The editor follows the memory of each variable. It warns about what will always fail when the program gets there: using a block after `Liberar` or `Transferir`, copying an owned block with `b = a`, a field or method the structure of that variable does not have, a fixed index out of a fixed-size block, a constant that does not fit, changing a block through a read loan, returning a loan of a local variable, and a reservation nobody stores. These are warnings, so the program can still run and show what happens. Quick fixes write `Transferir(a)`, `Prestar(a)`, `Clonar(a)` or `Compartir(a)`, store the result of `Redimensionar`, and correct a misspelled field, method or structure. After the dot it suggests only the members of the structure that variable refers to. Fields and methods can be renamed, and found with Go to Definition and Find References. New snippets: `estructura`, `metodo`, `listaenlazada`, `listapropiedad`, `recorrerlista` and `recorrerprestada`.
- The debugger shows the memory of a program. Each pointer says what it points to, such as `0x1010 → Nodo`, and can be expanded to see its elements or fields and to walk a linked list node by node, even a circular one. A pointer that is no longer valid says why, such as `0x1010 (liberado en la línea 7)`. Owners, shared owners, loans and weak references are labeled. A new **Memoria** scope shows the bytes in use, the peak and every block with the line that reserved it. Breakpoint conditions and logpoints accept `*p`, `p.clave`, `este.clave`, pointer comparisons and the memory functions that only read, such as `MemoriaEnUso()`.
- In tests, `AfirmarIgual`, `AfirmarDistinto` and `AfirmarContiene` compare pointers by the place they point to, as `==` does, and the message tells the two apart. When `AfirmarError` catches an error in the middle of a statement, as in `F(Crear(1), A[i])`, the blocks nobody had stored yet are released and their loans end, so the rest of the test measures the right memory.
- The flowchart draws structures, with their name, fields and methods, where they are declared, and the step-by-step playback goes through them. A new toolbar button creates one when the file can use `clrs.lib.mem`, and its form edits the name and the fields without touching the lines that stay the same. The form also links functions as methods: `CumplirAnios(persona)` becomes `Persona.CumplirAnios()`, `persona` becomes `este` inside it, and `CumplirAnios(p)` becomes `p.CumplirAnios()` everywhere in the file. Unlinking a method, or deleting its structure, does the opposite. Before accepting, the form shows the new signature of each function, how many calls will change, which ones have to be changed by hand and why a function cannot be linked. Everything is a single edit that can be undone at once.
- Cost and complexity analysis understands `clrs.lib.mem`. Reading or writing through a pointer costs the same as in an array, and each function costs what it works with: `ReservarEnCero`, `CopiarMemoria`, `MoverMemoria` and `RellenarMemoria` are Θ(cantidad), `CompararMemoria` and `Redimensionar` are O(cantidad), `BuscarEnMemoria` is Θ(1) │ Θ(cantidad), `Clonar` costs the size of the block and of the blocks it owns, and the rest are constant. A field that nobody else can change is a measure, like a parameter, so a method that walks `este.datos` up to `este.cantidad` is Θ(este.cantidad), and the product of two matrices, Θ(a.filas a.columnas b.columnas). If several methods have the same name, the ones the call can reach all count.
- A cost that depends on what is in memory is left undetermined, and the report says why in the words of the program: `El ciclo pasa de un nodo a otro con «x.siguiente», y el programa no dice cuántos hay`, or the field, such as `v.cantidad`, that another pointer or function can change. Blocks a function reserves itself add nothing when they are released. Releasing a list it received does not count as a single step.
- Managing memory with `clrs.lib.mem` now shows in the memory the program really takes. A 16-byte block costs 26 bytes besides its own, instead of about 600, so a list of a million nodes takes 96 MB at most, where the same list made of arrays takes 172 MB. An array of five million `Natural8` takes 57 MB instead of 261 MB. `Liberar`, or an owner that ends, gives the memory back to the system right away, and a huge block takes nothing until it is used. Programs are also faster: a binary search tree with 200 000 keys is built, searched and released in 0.9 s instead of 14 s. Results, addresses and errors are the same.
- `Contiene` and `IndiceDe` find a pointer in an array when it refers to the same place, as `==` does. They used to need the very same pointer, so `Contiene([d + 1], d + 1)` was `FALSO`.
- `CopiarMemoria`, `MoverMemoria`, `RellenarMemoria`, `CompararMemoria` and `BuscarEnMemoria` reject a pointer that a descending `para` left before its block. They used to read or change the previous block. Assigning to a field whose block had already been released no longer stops the program with an internal error while something shared is lent.
- Mistakes that come from other languages now say how the same thing is written in CLRS: a variable with its type, as in `Entero32 x = 5` or `Entero32 *p = …`, a structure with a word before its name, a field written with `=` or after `->`, and `&datos[1]`, whose message suggested the logical operator `y`. Calling a method as a function, `Ver(x)`, shows how it is called, `x.Ver()`, and passing a block to `Longitud`, `Ordenar` or another array function explains that a block is not an array.
- The guide explains how the memory library works inside. It is a dynamic memory allocator with run-time checks.
- The guide has a complete example for the memory library and a table to choose between manual, owned and shared memory. The instructions for Copilot cover how to build, walk and release structures, how to lend them in recursive functions, and the smallest fix for each common memory error; their programs and the messages they quote are checked by the test suite.
- Fixed false bounds of the complexity analyzer that did not need pointers to appear. Two calls such as `Suma(A)` or `Aleatorio(1, n)` are no longer taken as the same value. Writing through another name of an array, as after `q = A` or `fila = M[0]`, also changes what is read with the first, even if the matrix was declared with fewer brackets than it uses. A call inside an assigned index, as in `B[Crecer(A)] = 0`, keeps its effects. These programs now get a looser bound, or none, where the best case used to be wrong. When a formula shows two values of the same function, each one carries its line, such as `⟨Aleatorio⟩_4`.
- In a program with several files, hovering over an inline cost that could not be determined now lists the reasons. It used to announce them and show none.

## [2.2.0] - 2026-12-19

- Expanded best- and worst-case analysis for CLRS programs. The analyzer now tracks aliases and mutations, short-circuit evaluation, library costs, loop invariants, termination, independent input sizes and effects across function calls.
- Improved bounds for sums, variable partitions, recurrences, amortized traversals, graphs, dynamic programming, multidimensional arrays and exhaustive enumeration. Unsupported cases retain their partial bounds or remain undetermined.
- The report and editor now explain what each bound proves, which input reaches it when known, and what remains to prove. The report identifies inherited conditions, distinguishes unresolved recurrences and links pending reasons to source lines when available. An undetermined scenario no longer draws a linear growth curve.
- Reduced redundant symbolic work and repeated formula rendering. Added a reproducible performance report and separate mathematical, empirical, transfer and metamorphic checks. On the 83 reference algorithms, 77 have tight bounds in both scenarios (159 of 166 individual scenarios). These figures describe this catalog, not arbitrary programs.

## [2.1.2] - 2026-12-07

- Fixed the complexity report not scrolling when a file has many functions. The report's grid row grew with the function list, so the analysis panel was as tall as its content and could not scroll. The row now fits the window, and the analysis and the function list scroll independently.

## [2.1.1] - 2026-12-07

- Fixed graphical programs failing on Windows with Node.js 22 ("No se pudo resolver la dependencia de la biblioteca gráfica"). The private node-gtk installer passed `--prefix` to npm, and npm 10 then added the private project to its own `package.json` as a `file:` dependency, which the dependency validation rejected. npm now runs inside the private folder without `--prefix`, as the project exporter already did.
- The validation error now carries its cause, so `CLRS_DEBUG=1` shows what npm changed.

## [2.1.0] - 2026-12-07

This release reworks the complexity analyzer so that most CLRS algorithms get correct best- and worst-case bounds, and the editor shows them line by line. On a reference catalog of 83 algorithms, tight Θ bounds in both cases rose from 19 to 72, with no false claims; the other 11 get the best bound the analyzer can prove.

- Best and worst cases are now analyzed separately. Concrete witness inputs (constant arrays, arrays in ascending or descending order, a searched value that is or is not in the array) bound each case, and a data-dependent loop gets its own number of iterations per case, as CLRS's `t_j`. Linear search is now Θ(1)/Θ(n), insertion sort Θ(n)/Θ(n²) and binary search Θ(1)/Θ(log n).
- A Θ is reported only when both bounds are proven: branches of the same order, loops with an exact count, a best case that encloses the worst, or a witness that reaches the bound. Otherwise the report shows the best true bound, such as quicksort's best case between Ω(n log n) and O(n²).
- Loops: compound guards (`mientras i < n y A[i] != x`), ranking functions for loops with several paths (staircase search, binary searches, two pointers, iterative sift-down), exit values reused by later loops (merging two sorted arrays is Θ(n + m)), segment measures such as `r - p`, and a counting argument for queues whose tail only grows when a vertex is marked as visited (breadth-first search is Θ(n)/O(n²)).
- Rounded updates with `PISO` and `REDONDEA` are decided with exact integer arithmetic, so counting digits or fast exponentiation now terminate in a logarithmic number of steps. Non-termination is claimed only with a witness.
- Summations: exact closed forms for nested polynomial sums (ordered triples are Θ(n³)), reflected indices, clipped terms and bounds of the form `n^α` (the sieve of Eratosthenes is O(n log n)).
- Between functions: inferred return ranges with preconditions (PARTICION returns a value in [p, r] when p ≤ r), functions that preserve array lengths, the index bounds a caller must guarantee so an element write stays inside the array, and callers that inherit a callee's bound when that bound is not exact.
- Recursion: best cases from early exits that a witness takes, exclusive recursive returns combined with a maximum, worst cases proven by a witness recurrence, free pivots (quicksort is Ω(n log n)/O(n²)), Euclid's algorithm bounded by Lamé's theorem, and new measures: what remains of an array (`LONG(A) - i`), intervals with their ends in either order, and an index that at least doubles toward a bound (recursive heap sift-down is Θ(1)/O(log n)).
- Asymptotic algebra: domain conditions on input sizes such as `n > 1` hold at scale; iterated logarithms compare and divide like any other exponent; a value minus its rounding is decided within a one-unit range; the minimum of incomparable sizes is reported under an explicit assumption.
- Control structures and function declarations now show their growth orders inline, such as `Θ(n) │ Θ(n^2)`. Calls keep their cost expression, simple statements keep `c`, and unknown costs show `?` with a short code. Hovering explains each cost: the full cost function, the witness inputs, a data-dependent loop's cost with `t_j`, the deciding rule, the called functions' orders, the conditions, and, in a recursion, which measure the `n` of the order stands for.
- The complexity report shows, for each case, its witness input, the rule that decided its bound and the best available range when there is no tight bound. The report and the inline costs come from the same source, so they always agree.
- Fixed false or overly strong claims: non-termination for loops that divide down to 0 with `PISO`; unknown values such as `A[i] == A[j]` treated as equal; loops bounded by `LONG(A)` whose body can lengthen the array; orders on local variables with no known value; scalar parameters assumed to grow; tight bounds for `log(n/t)`, `n - i²` and `n/i - i`; a loop counted in full when a witness never enters it; a comparison assumed false being stored with its operands swapped instead of negated; constraints about a variable's previous value carried over after branches merge; facts after `si`/`sino` ignoring the `sino` branch; and callers reporting an exact case when the callee's was only a bound.
- Added tools to measure the analyzer: a reference catalog of 83 algorithms with an empirical oracle that runs each one and counts its steps, a held-out corpus of 30 rewritten algorithms, and a differential tester that generates random programs with loops and recursion and checks the claims against their execution (`npm run report:complexity-reference`, `report:complexity-variants`, `report:complexity-differential`).

## [2.0.6] - 2026-11-30

- Resized the extension icon to 1024 × 1024 pixels to meet the Visual Studio Marketplace upload limit.
- Preserved the behavior and public contracts of 2.0.5.

## [2.0.5] - 2026-11-29

- Reorganized the extension, language analysis, and execution, debugging, and testing services into modules with explicit boundaries and isolated lifecycles. Existing CLRS syntax, commands, and project formats are preserved.
- Hardened Workspace Trust, Host–Webview messages, SVG handling, and transactional export and persistence. Kept CLI and GUI export layouts and existing BROKER.95 snapshots compatible.
- Separated flowchart editing and playback from rendering and split cost and complexity analysis into focused modules. Added regression checks for source revisions, concurrent sessions, and incomplete analysis evidence.
- Isolated CIPHER transport and provider credentials, connected LM Studio model discovery, and reduced the Learning request size for 8K local contexts while retaining the full curriculum in the Host.
- Added release checks against the public-contract baseline and verified the VSIX from a clean VS Code profile.

## [2.0.4] - 2026-09-17

- Preserved the canonical CLRS literals `VERDAD` and `FALSO` in flowchart labels and editable node values. Accepting an unchanged assignment, condition, loop or return no longer reintroduces the invalid presentation-only words `Verdadero` or `Falso` into source code.
- Added regressions for diagram rendering, normalized execution playback and the complete edit-and-accept round trip of both logical literals.
- Synchronized release metadata and generated the publicable 2.0.4 VSIX.

## [2.0.3] - 2026-09-16

- Added an explicit semantic CLI export profile for programs without GUI usage. **Generate JavaScript** now publishes a canonical three-file npm project under `app/<program>/`, while GUI exports retain their specialized five-file contract.
- Added a canonical CLI manifest for direct `npm start` and host-native `@yao-pkg/pkg` builds, plus strict npm v3 lock validation that rejects missing, orphaned, local, weak-integrity or GUI-only dependencies.
- Routed CLI and GUI exports through the shared transactional staging, locking, backup, cancellation and atomic-publication infrastructure without introducing GUI helpers, `node-gtk`, bootstrap or packable assets into CLI projects.
- Differentiated the native Output-channel guidance by profile while preserving the common `npm ci`, `npm start`, `build:win` and `build:unix` workflow and the warning about external resources.
- Added a deterministic CLI export corpus and opt-in native installation/build checks. The preserved Windows x64 / Node 24 evidence validates relocation, `npm ci`, normal execution and an isolated executable with stdin, stdout, stderr, arguments and exit codes intact.
- Updated the technical and user documentation with the final CLI/GUI project structures, manifests, lockfiles, platform requirements, build outputs and verified portability limits.
- Split project creation into explicit CLI and GUI commands. Both create only `programa.clrs` and `programa.clrs-tests.json`; the CLI and standalone program templates now start from a single `¡Hola mundo!` instruction with an exact-text test, while the GUI project uses the canonical introductory interface and its own suite.
- Synchronized release metadata and generated the publicable 2.0.3 VSIX.

## [2.0.2] - 2026-09-15

- Moved permanent JavaScript exports from `dist/<program>/` to `app/<program>/` through one immutable project identity shared by console and GUI exports, while preserving temporary and legacy compilation paths.
- Added a versioned canonical `node-gtk` loading region and a deterministic `pkg` adaptation that uses the bootstrap loader first while retaining the normal Node resolution, probe and import as fallback.
- Added a canonical generator for the self-contained `prepare-packable.cjs`, with dynamic project names, platform and path validation, source-preservation checks, deterministic regeneration and explicit failure codes.
- Added a canonical generator for the self-contained `bootstrap.cjs`, including dynamic ABI/platform binding discovery, validated runtime extraction beside the executable, GTK environment setup, narrow `node_gtk.node` redirection and ordered packable startup.
- Added a centralized portable npm contract for `@yao-pkg/pkg`, deterministic host build scripts, native binding assets, full runtime/development lock validation, and metadata-only lock generation with development dependencies included.
- Integrated the portable GUI project as one transactional five-file export, validating both generated helpers, the complete manifest and npm lock before atomically replacing any previous project.
- Added the versioned deterministic portable-export corpus, covering canonical identities, GUI/non-GUI boundaries, the five-file transaction, normal startup, idempotent packable preparation, cross-project isolation and failure atomicity without requiring network or native GTK.
- Strengthened the opt-in portable installation check to run a real `npm ci`, reject blocked `node-gtk` install scripts, verify the native binding and `@yao-pkg/pkg` CLI, preserve the lock and generated sources, and prove that `npm start` still runs only the normal entry without creating packable or build artifacts.
- Added opt-in host-native portable builds for Windows, Linux and macOS, fixed the `pkg` VM boundary with a marker-driven CommonJS packable header and asynchronous bootstrap evaluator, and validated first-run GTK extraction plus byte-identical second-run reuse on Windows x64.
- Consolidated the portable-export documentation around the final `app` source contract, five-file GUI project, normal and packaged execution paths, host-only platform matrix, native evidence and verified limitations.
- Synchronized release metadata and generated the publicable 2.0.2 VSIX.

## [2.0.1] - 2026-09-15

- Moved **Instalar soporte para Copilot CLI** from the Create menu to a separate group in the Start menu and documented the command in the public command table.
- Unified permanent JavaScript exports under `dist/<program>/` for console and GUI programs. Public folder and entry-file names are now portable, readable, and omit the internal program-key suffix; console exports still contain only JavaScript, while GUI exports retain their exact npm project contract.
- Added regressions for the new menu placement, separator, clean GUI names, common output layout, and unchanged private temporary-artifact behavior.
- Synchronized package metadata and release documentation and generated the publicable 2.0.1 VSIX.

## [2.0.0] - 2026-09-15

- Defined a single deterministic visual-execution contract for flowcharts. The Webview now derives an immutable normalized visual sequence from the real runtime trace and existing diagram model; the runtime, DAP, coverage, GUI callbacks, and CLRS semantics remain unchanged.
- Made global `Inicio`, every function entry, every reached loop control, natural function/global `Fin`, and explicit `Retornar` first-class playback steps. `para` distinguishes preparation from condition evaluation on every iteration, while `mientras` records each condition evaluation and follows only the taken entry, back-edge, or exit path.
- Resolved function completion by execution context and call frame. Nested, repeated, recursive, conditional, expression, and loop calls return directly to their caller continuation without replaying the call site or function declaration.
- Unified the counter, navigation, automatic playback, active node, visited nodes, and traversed edges over the same normalized sequence. Rewinding now reconstructs state from a sequence prefix, and animations consume resolved transitions without choosing control flow.
- Synchronized the pan-and-zoom viewport before centering the active node, so resized VS Code panels no longer require using **Fit visible flow** first.
- Corrected synthetic-terminal and branch convergence generation so `Fin` closes only a real execution scope. Branches and false loop exits retain their exterior continuation, explicit returns terminate their frame immediately, and untaken branches or loop edges are never marked.
- Added the versioned A–Q visual-execution corpus plus focused regressions for exact node and edge order, ascending and descending loops, zero iterations, natural and explicit returns, nested and repeated calls, recursion, truncation, cancellation, errors, manual/automatic playback, and deterministic rewind.
- Updated technical and release documentation for the 2.0.0 execution-visualization contract and synchronized package metadata, lockfile, and the README version.

## [1.9.9] - 2026-09-14

- Fixed flowchart branch analysis so a nested conditional whose paths all return no longer creates a disconnected merge point. Empty or genuinely continuing branches retain their normal convergence nodes.
- Added function-entry and function-return events to regular terminal execution traces, allowing implicit function completion after branches or loops to mark the existing edge into `Fin` and the terminal itself without inventing a CLRS return statement.
- Added regressions for the calculator-style nested `sino si` chain, valid edge endpoints, bounded runtime flow events, and implicit `PRINCIPAL` completion after a loop.

## [1.9.8] - 2026-09-14

- Renamed the Copilot CLI action to **Instalar soporte para Copilot CLI** in the Command Palette and Create menu.
- Removed the explicit secondary cancellation action from the native modal so VS Code renders only its single built-in Cancel button.
- Added a native visual separator between **Depurar código CLRS** and **Generar código JavaScript** in the Execute menu.

## [1.9.7] - 2026-09-14

- Added a canonical CLRS specification for AI assistants, derived from the language implementation, public libraries, examples, and tests. It covers valid syntax, minimal diagnostic correction, standard functions, GUI API, and prevents unrelated pseudocode constructs from being suggested as CLRS.
- Registered that specification through VS Code `contributes.chatInstructions`, scoped to the actual `clrs-es` language identifier so Copilot Chat receives it only while a CLRS editor is active.
- Added the optional **CLRS: Instalar soporte para Copilot CLI** command to the Command Palette and Create menu. It uses native VS Code confirmation and idempotently copies the same specification to the Copilot personal instructions directory, respecting `COPILOT_HOME` and preserving a differing user file unless an update is accepted.
- Restricted Copilot CLI instructions with `applyTo: "**/*.clrs"`; no Copilot installation, authentication, package download, or configuration of other instruction files is performed.
- Added deterministic coverage for canonical instructions, VS Code registration, VSIX inclusion, Windows/POSIX path resolution, fresh/current/different CLI installation states, cancellation, accepted update, and write failure.

## [1.9.6] - 2026-09-14

- Centralized the integrated CLI terminal presentation: consistent symbols, discreet ANSI colors, clean redirected output, and `NO_COLOR` support. Student output and interactive input retain their existing channels.
- Added monotonic elapsed time for the generated JavaScript process, from successful process spawn to closure, excluding compilation, GUI provisioning, and temporary-file cleanup. Startup and compilation failures do not report a fictitious execution time.
- Added lazy GUI preparation milestones and a delayed, single-line spinner with cleanup on completion, failure, and cancellation. Existing valid runtimes remain silent. The byte-based progress bar is tested as an internal primitive; npm exposes no reliable download total and uses indeterminate progress.
- Added integrated terminal regressions to the release gate for execution, input, diagnostics, cancellation, timing, TTY/color policy, GUI preparation, and animation cleanup.
- Corrected presentation of readline Ctrl+C cancellation while preserving exit codes, kept fatal signals classified as errors, released spinner resources on disposal, and deferred the node-gtk success milestone until the native probe succeeds.

## [1.9.5] - 2026-09-14

- Added the structural global `Inicio` as the first diagram playback step without modifying the runtime trace: the counter, active focus, playback order, and executed projection now agree before the first CLRS instruction.
- Restored explicit return labels to the single-line form `Retornar expresión` in the editable diagram and standalone SVG export.

## [1.9.4] - 2026-09-14

- Centró las etiquetas de retorno del diagramador en líneas independientes, manteniendo `Retornar` y la expresión devuelta alineados dentro de la figura y en la exportación SVG.
- Ajustó la secuencia visual de reproducción a 250 ms para la velocidad `2×`, conservando la misma política para el avance automático y manual.

## [1.9.3] - 2026-09-14

- Replaced the diagram export glyph with `⤒` while preserving the existing SVG export action.
- Adapted the playback pulse and arrival flash to the selected speed: 650 ms at 0.5×, 450 ms at 1×, and 350 ms at 2×. Manual stepping and automatic playback share the same timing policy without affecting program execution.
- Completed implicit function and global `Fin` nodes from real return and successful trace completion. Their existing terminal borders and incoming structural edges now receive the normal executed state without adding artificial trace steps or marking untaken paths.
- Added regressions for linear completion, implicit and explicit function returns, caller resumption, branches, loops, all playback speeds, cancellation, and the export glyph.

## [1.9.2] - 2026-09-13

- Reordered the editor actions to Run, Analysis, Diagram, BROKER.95, Create, and Start. Added an export button after Save in the diagram toolbar, followed by a separator, using the existing SVG export pipeline.
- Made node and arrow glows fade in and out from the first frame, including errors and source navigation. Arrow hover preserves the themed or executed color and widens visited connections as well. Selected figures retain their glow, and selected connections use marching ants while their editor is open.
- Highlighted the implicit global `PRINCIPAL()` call during execution without changing source navigation. Playback now projects observed connections onto existing paths and adds a 650 ms traveling pulse with a brief arrival flash; live execution timing and trace data remain unchanged. Transient effects respect reduced motion and are excluded from the minimap and exported SVG.
- Added regression coverage for execution projection, branch/context separation, animation duration, cancellation, reduced motion, selection styles, and action order.

## [1.9.1] - 2026-09-12

- Fixed GUI JavaScript exports so their generated `package.json` explicitly authorizes only `node-gtk@4.1.1` through npm's pinned `allowScripts` policy. The manifest is written before lockfile generation, allowing a clean `npm ci` to run the native install script without manual approvals or global npm configuration.
- Added export regressions for the exact approval, the real lockfile dependency pin, and the unchanged no-GUI single-file path. Documented the npm policy and the deterministic `npm ci` → `npm start` workflow.

## [1.9.0] - 2026-09-11

- Added the CLRS GUI standard library: 24 components and 61 functions for windows, controls, images, lists, tables, containment, themes, events, and asynchronous alert/file dialogs. Components use session-local string IDs, validated properties and callbacks, and the canonical `NULO` literal.
- Added private, transactional provisioning of `node-gtk@4.1.1`, isolated Node/GTK/GSettings validation, one bounded repair, cancellation and rollback. GUI requires GTK 4.10 or newer; CLRS does not install native system packages, load the addon in the Extension Host, or introduce multimedia requirements.
- Integrated GUI semantics, JavaScript generation, completion, signatures, hover, highlighting, snippets, formatting, DAP callbacks and waits, and flowchart trace playback while preserving the original program structure.
- Added GUI cost models with explicit limits for native state, external resources and human waits. Functional tests and BROKER.95 share the execution pipeline, retain observed coverage, and distinguish infrastructure failures from incorrect student solutions.
- Made **Generate JavaScript** export either one JavaScript file for console programs or a standalone three-file npm project for GUI programs, with a real lockfile, transactional replacement, local binding resolution and no dependency on VS Code.
- Added the integral GUI acceptance corpus, reproducible native checks, and a Windows/Linux/macOS CI matrix for Node 22/24/26. Native evidence identifies its exact platform and versions; other native combinations remain unverified until those checks run there.
- Modularized technical documentation under `docs/`, incorporated the four normative GUI sources into the repository, added the public GUI reference, and excluded technical documentation and private/native test artifacts from the VSIX.

## [1.8.1] - 2026-09-09

- Made BROKER.95 learning-route statistics respond to their own card width. Progress counts, earned amounts, and bars now reorganize into additional rows when space is constrained instead of crossing the card boundary.
- Made the **PROBAR SEÑAL** audio action move to a full-width row in narrow settings panels, with the remaining audio controls reorganizing again at smaller widths to preserve spacing and readability.
- Added Webview regressions for both responsive layouts and updated the package metadata and only the version reference in the public README for 1.8.1.

## [1.8.0] - 2026-09-09

- Made the BROKER.95 lesson detail respond to the actual learning-panel width. Constrained split views now stack the lesson body before the auxiliary cards, arrange the sidebar as two columns when possible, and collapse it to one column at narrower widths without overlap or horizontal displacement.
- Replaced Groq's catalog-only connection check with a minimal Chat Completions request that verifies the configured credential, namespaced model identifier, and account access together. Added precise authentication, quota, and unavailable-model classification, including a bounded Qwen 3 probe that does not spend its response budget on reasoning.
- Hardened remote-provider checks where their official protocols required it: Together AI now proves chat capability through inference, Gemini validates `generateContent` support and HTTP 400 invalid-key details, OpenRouter rejects errors embedded in partial choices, and Z.AI recognizes its business codes and abnormal finish reasons. OpenAI, DeepSeek, xAI, and Hugging Face retained their existing request paths after verification.
- Updated package metadata, technical documentation, and only the version reference in the public README for 1.8.0.

## [1.7.9] - 2026-09-08

- Fixed ambiguous function parsing so a declaration is identified from its header and following indentation without speculatively parsing its complete body. Syntax errors inside a function now retain their actual message, location, and parser rule path instead of being replaced by a misleading unexpected `<INDENT>` diagnostic.
- Added regressions for malformed function bodies and verified that valid declarations, nested calls, and ambiguous call syntax preserve their existing behavior.
- Updated package metadata and the README version for 1.7.9.

## [1.7.8] - 2026-09-05

- Fixed Groq connection checks for namespaced model IDs such as `qwen/qwen3.6-27b`. BROKER.95 now validates the configured model against Groq's active model catalog rather than constructing an individual model URL whose path handling can reject IDs containing `/`.
- Updated xAI connection checks to use its language-model catalog, which exposes model aliases, instead of the simplified OpenAI-compatible list that can omit them. Regression coverage now exercises real catalog shapes, unavailable or inactive Groq models, malformed catalogs, model IDs with namespaces, and all supported remote-provider transport paths.
- Reviewed OpenAI, Gemini, DeepSeek, Groq, xAI, and OpenRouter request formats, authentication boundaries, model verification, error classification, retries, streaming, cancellation, and timeouts. Updated package metadata and the README version for 1.7.8.

## [1.7.7] - 2026-09-05

- Hardened remote OpenAI-compatible connection checks by accepting Together AI's direct model catalog as well as the standard `data` envelope, and by giving bounded inference probes enough output budget for models that emit preliminary reasoning instead of reporting a false connection failure.
- Refined BROKER.95 at constrained panel widths so recent-contract payouts retain comfortable right and bottom spacing, while **CONFIGURAR CIPHER** now provides the same visible hover and keyboard-focus feedback as the settings actions.
- Applied the persisted audio level immediately when the Web Audio master gain is created, preventing the first interaction sound from briefly playing at the browser's default full gain while retaining smooth transitions for later volume changes.
- Updated package metadata, release documentation, and the README version for 1.7.7.

## [1.7.6] - 2026-09-04

- Made the CIPHER configuration steps respond to the actual width of the BROKER.95 settings panel instead of the outer window. The actions now use a consistent two-column layout in constrained panels, a one-column layout in very narrow spaces, and aligned status and label cells to avoid cramped or visually uneven wrapping.
- Replaced the "Aprender con CIPHER" guidance with the shorter educational explanation of CIPHER's role, the need to verify results through execution, testing, debugging, analysis and visualization, and the extension's authority over game rules and progress.
- Updated package metadata and the README version for 1.7.6.

## [1.7.5] - 2026-09-04

- Expanded CIPHER in BROKER.95 with local LM Studio and remote xAI, Together AI, Z.AI, Hugging Face, and OpenRouter, alongside Groq, Gemini, DeepSeek, Ollama, and OpenAI. Added a reusable OpenAI-compatible transport with fixed remote origins, provider-specific connection checks, structured JSON and text responses, bounded SSE streaming, and normalized usage and failures.
- Added versioned provider capabilities and isolated configuration profiles, including per-provider models, validated loopback URLs, optional LM Studio authentication, and local model discovery. Settings migrate safely from version 4 to 5; credentials remain isolated in secure system storage and are excluded from public snapshots, logs, and messages back to the Webview.
- Redesigned the provider setup experience with local/remote groups, guided setup steps, actionable connection errors, explicit configured-versus-verified states, privacy and resource-use guidance, and direct access to CIPHER configuration from tutoring and lessons. Connection checks can be retried after a failure without displaying stale results or retaining another provider's credential draft.
- Added a versioned integral provider corpus and cross-layer registry/transport regressions for all six new providers: all six neutral operations, transient recovery, bounded retries, terminal HTTP failures, fragmented UTF-8 streams, interrupted streams, cancellation, and response-body timeouts. The release gate verifies that every provider and security, persistence, educational, and domain-authority evidence is actually executed.
- Updated package metadata and technical documentation for release 1.7.5. The README changes are limited to the version and the requested AI-provider list and plain-language credential/privacy explanation.

## [1.7.4] - 2026-09-02

- Tightened array-literal syntax so adjacent bracketed expressions such as `A = [1, 2] [3]` and `A = [[1], [2]][0]` are rejected by the parser. Multidimensional literals must separate their nested arrays with commas, for example `A = [[1, 2], [3]]`; array indexing remains available only on array identifiers.
- Required the root parser to report residual tokens after a complete program, preventing malformed expressions from being mistaken for accepted syntax; added parser regressions and updated package metadata and technical documentation for release 1.7.4.

## [1.7.3] - 2026-09-02

- Added first-class CLRS array literals with empty, heterogeneous, nested, and multidimensional forms such as `datos = [1, "dos", VERDAD]` and `matriz = [[1, 2], [3, 4]]`. The versioned AST contract rejects missing elements and trailing commas while preserving complete source locations.
- Integrated array expressions throughout semantic binding and reference resolution, JavaScript generation, execution, runtime tracing, DAP evaluation and expandable state, diagnostics, completion, hover, signature help, semantic tokens, navigation, call hierarchy, and safe rename.
- Extended the document formatter and flowchart editor with recursive array rendering, stable multidimensional indentation, idempotent formatting, and complete multiline-assignment replacement without residual source lines.
- Preserved conservative cost analysis for fixed literals while retaining the cost and provenance of nested function calls. BROKER.95 static evidence and contract execution now accept array literals, and its existing array lessons teach direct, empty, nested, incremental, and indexed construction without adding new lessons.
- Added a versioned integral array-literal corpus covering parser/AST, semantics, transpilation/execution, debugging/editor intelligence, formatter/diagram, complexity, and BROKER.95; updated release documentation and package metadata for version 1.7.3.

## [1.7.2] - 2026-09-01

- Normalized native CLRS test-result output so input, expected output, actual output, failure details, and stderr use exactly one empty line between sections. The presenter removes only the evidence's final line terminator, preserving meaningful internal blank lines and retaining CRLF output expected by VS Code.
- Added presentation regressions for passed, failed, errored, run, and debug paths with LF and CRLF evidence; updated package metadata and developer documentation and packaged release 1.7.2.

## [1.7.1] - 2026-09-01

- Reorganized the CLRS editor-title actions into consistent Execute, Start, Create, Analyze, and Diagram groups, retained BROKER.95 as a direct action, and added an explicit **Stop CLRS Code Execution** command. Normal execution and the linked diagram can now stop the active process and remove its temporary generated artifacts through the same controlled lifecycle used by debugging.
- Hardened the native walkthrough workflow so run, debug, and diagram actions resolve the CLRS document created or selected from the walkthrough after it is saved under its final name. Walkthrough illustrations now load from the repository-hosted SVG assets, while the BROKER.95 cover remains PNG, keeping those media files outside the VSIX.
- Refined the complexity report layout and added adaptive asymptotic-growth charts for best and worst cases. Charts use complexity-aware green-to-orange lines, start at the origin, label their axes **Tamaño de entrada** and **Tiempo de ejecución**, and preserve an empty plot when the growth order is undetermined.
- Added bounded runtime performance metrics for activation, document analysis, cost analysis, and Webview readiness without retaining user code, paths, or document contents. Document snapshots now use a 16-entry least-recently-used limit so inactive documents cannot grow the Extension Host cache indefinitely.
- Added deferred Webview loading for the diagram, complexity report, BROKER.95, Mermaid, KaTeX, and Kaplay paths, and delayed native Testing API construction until declarative CLRS tests or public BROKER.95 cases exist.
- Bundled the Extension Host and production CLI with esbuild, excluded source JavaScript and development dependencies from publication, and retained only the two runtime bundles plus the split frontend build and declarative extension resources in the VSIX.
- Added a versioned integral-corpus matrix covering parser and semantics, execution, testing, comparison, debugging, coverage, quick actions, call hierarchy, BROKER.95, the diagrammer, and multiplatform regressions. Release checks now run this corpus, and CI declares Windows, Linux, and macOS jobs before packaging release 1.7.1.

## [1.7.0] - 2026-08-31

- Renamed the user-facing starter actions to the generic **Create CLRS Program**, **Create CLRS Test Suite**, and **Create CLRS Project** commands while preserving their established internal command identifiers.
- Added a native six-step VS Code walkthrough for creating, running, diagramming, debugging, testing, and continuing with BROKER.95 or Learning. Starter commands create unsaved CLRS and declarative-test documents so the user retains control over their location.
- Added a safe example-project generator with a valid CLRS program, three deterministic test cases, and a local guide. It requires an explicitly selected empty folder, never overwrites existing content, and can open either the program or the complete project.
- Added a contextual native start command that distinguishes empty workspaces, available or active programs, active suites, and tested projects, then offers only relevant actions through a Quick Pick without automatic prompts or background mutations.
- Expanded the native testing guide with suite and case fields, input/output mapping, a from-scratch workflow, case-design guidance, all thirteen comparison modes, execution, debugging, coverage, results, and troubleshooting. Added stable README index anchors and updated technical onboarding architecture.
- Added walkthrough, example-project, contextual-start, manifest, composition, deterministic execution, and Extension Host regressions; updated package metadata and developer documentation for release 1.7.0.

## [1.6.9] - 2026-08-31

- Added structured CLRS test comparisons with exact, line, numeric, tolerance, JSON, array, boolean, containment, and safe-regex modes, together with a deterministic first-divergence model for scalar and nested values.
- Added native visual failure presentation and deterministic pedagogical explanations. Failed cases now separate technical evidence from a concise learning-oriented cause while preserving input, expected output, actual output, duration, source navigation, and VS Code differences.
- Added conservative native quick fixes for unequivocal source transformations and explanatory Code Actions for ambiguous errors, all backed by the existing diagnostic and semantic model instead of a parallel parser.
- Added versioned execution instrumentation and per-case or accumulated test coverage for statements, declarations, and branch outcomes. Coverage is available through VS Code's native Testing API and projects the same immutable evidence onto linked flowcharts.
- Added a shared semantic call graph and native Call Hierarchy for resolved incoming and outgoing calls. The same graph now derives non-blocking hints for functions unreachable from the global flow or `PRINCIPAL`, plus informational diagnostics for direct and indirect recursion.
- Added comparison, divergence, explanation, correction, coverage, call-graph, provider, composition, flowchart, and Extension Host regressions; updated user and developer documentation and packaged release 1.6.9.

## [1.6.8] - 2026-08-30

- Added a native **CLRS Test Explorer** based on the VS Code Testing API. Versioned `*.clrs-tests.json` suites now discover individual cases automatically and support per-case, per-suite, and workspace execution from the standard Testing view.
- Added an immutable testing domain and a shared deterministic executor for CLRS source analysis, JavaScript generation, seeded runtime input, cancellation, per-case timeouts, bounded output, and normalized syntax, semantic, runtime, infrastructure, and assertion results.
- Added native result presentation with duration, input, expected output, actual output, stderr, source-linked diagnostics, and VS Code output differences. A public JSON Schema validates declarative suites while they are edited.
- Added the native **Depurar** test profile. A selected case launches the existing CLRS DAP with its deterministic input and seed, preserves breakpoints and stepping, returns the final result to the Test Explorer, and cancels only its own debug session.
- Integrated the active BROKER.95 contract into the same Test Explorer. Its declared public cases appear and disappear with the authoritative contract state, execute through the shared runner, retain every validated BROKER.95 comparison mode, and can be debugged without creating a parallel test file or exposing mutation authority to a Webview.
- Added discovery, execution, result, DAP, BROKER.95 integration, composition, runtime-trace, and Extension Host regressions; packaged release 1.6.8.

## [1.6.7] - 2026-08-25

- Exposed **Formatear documento CLRS** explicitly in the editor context menu and Command Palette for `clrs-es` documents. The public command delegates to VS Code's native format action, so contextual formatting, `Shift+Alt+F`, and format-on-save all use the same AST-backed provider.
- Added manifest, composition, and Extension Host coverage for formatter discovery; packaged release 1.6.7.

## [1.6.6] - 2026-08-25

- Added a native VS Code document formatter for CLRS and selected `j-hernandez-dev.clrs-kit-esp` as the default formatter for `clrs-es` documents. Format Document and format-on-save share the same extension-owned pipeline.
- Implemented AST-backed structural indentation and token-aware whitespace normalization. Formatting respects editor indentation options while preserving strings, escape sequences, comments, blank lines, terminal newlines, and the source document's `LF` or `CRLF` convention; syntactically incomplete documents are left untouched instead of receiving unsafe edits.
- Added **Curvo**, **Lineal**, and **Ortogonal** connection styles to the flowchart toolbar. Orthogonal routing now selects the directional Mermaid step curve appropriate to vertical or horizontal layouts, and standalone SVG export preserves the selected connection geometry.
- Added formatter unit, composition, and VS Code Extension Host coverage; rebuilt the shared frontend and packaged release 1.6.6.

## [1.6.5] - 2026-08-23

- Renamed the flowchart function-creation confirmation to **Crear subproceso**, aligning the action with the diagram terminology already used by the editor.
- Protected only the structurally final terminal of each subprogram against destructive deletion. Earlier explicit `retornar` terminals can now be removed like ordinary statements, while the last `Retornar` or synthetic `Fin` always remains as the function closure; clearing the final return expression still replaces the complete statement with an editable `Fin`.
- Kept synthetic `Fin` terminals interactive even though they have no source location yet, while preserving source navigation for nodes that originate in the AST.
- Simplified function-start terminals to display only their signature (`IDENTIFICADOR(parámetros)`) instead of stacking it beneath `Inicio`. Return expressions remain optional in the editor: accepting an empty synthetic `Fin` preserves the function without validation noise or an invalid source edit.
- Normalized the remaining multiline return labels against their widest line and reinforced descendant centering after Mermaid rendering, keeping return expressions and `Fin` visually aligned across themes.
- Added direct CLRS execution to the flowchart playback toolbar. An outlined execution icon beside the live status asks the Extension Host to save and run the exact document linked to the panel, even when the Webview has focus or lives in another VS Code window; the existing runtime terminal and execution-trace pipeline remain authoritative.
- Replaced the square backgrounds of Mermaid connection labels with compact, fully opaque capsules. SVG and HTML label variants receive the same theme-derived solid fill and maximum corner radius, and standalone SVG export serializes native rounded backgrounds instead of reverting to rectangles.
- Preserved CLRS logical operators in lowercase throughout the diagram projection and condition editor. Expressions now display `no`, `y`, and `o` instead of introducing the presentation-only variants `No`, `Y`, and `O`; the AST and source remain unchanged.
- Made the generated global `PRINCIPAL` figure open **Subproceso · llamada** as an explicit read-only projection. Its identifier and arguments remain visible and copyable, while the fields and confirmation action are locked; the frontend model and authoritative Host both reject forged edits so this implicit runtime call can never rename or alter the real declaration.
- Extended hover, selection, execution, runtime-error, and diagnostic styling to the nested geometry Mermaid uses for terminal figures. Function starts, explicit returns, and synthetic `Fin` nodes now receive the same exterior state glow as the other flowchart shapes.
- Added regressions for return-to-`Fin` transitions, final-terminal protection, intermediate-return deletion, the read-only derived `PRINCIPAL` call, nested terminal highlights, no-location editing, subprogram wording, terminal labels, direct execution bridging, linked-document execution, lowercase logical expressions, rounded connection labels, and theme-safe SVG styling; rebuilt the shared frontend and packaged release 1.6.5.

## [1.6.4] - 2026-08-22

- Made explicit return nodes safely deletable while keeping `retornar` syntactically strict. Removing a return now deletes the complete statement and exposes a non-deletable, editable `Fin` terminal; an internal non-executable marker preserves a function whose body becomes empty, and editing `Fin` materializes a new return expression.
- Made newly created functions start with the valid neutral statement `retornar 0`, while keeping the creation form focused on identifier and parameters. Function-start and return terminals now center their heading and detail lines independently.
- Made final `No`-branch cleanup structural: deleting the branch's last direct node removes its `sino` header and complete remaining subtree, while branches with sibling statements retain `sino` and delete only the selected instruction.
- Made every function-start terminal an AST-backed declaration editor for identifier and parameters. Its destructive action now removes the complete declaration and body atomically; deleting `PRINCIPAL` also removes its synthetic global-flow call on the next diagram projection.
- Added source-diagnostic projection to the flowchart. Syntactic and semantic errors with a safe AST location now mark every corresponding Mermaid figure with the same red outline and exterior glow used for runtime failures; semantic diagnostics remain non-blocking, stale highlights clear immediately after correction, and unrepresentable syntax errors stay available in the textual report without inventing a node.
- Extended the authoritative deletion-impact protocol with complete-function operations, strengthened exact function-envelope validation, expanded the flowchart regression coverage, rebuilt the shared frontend, and packaged release 1.6.4.

## [1.6.3] - 2026-08-21

- Added subtle enter and exit transitions to the floating node, insertion, and function editors. The presence layer retains the closing form just long enough to finish a short opacity, translation, and scale animation, while reduced-motion environments dismiss it immediately without animation.
- Made editable arrowheads follow their connection's hover, keyboard focus, and selected states. Each editable edge receives an isolated Mermaid marker clone so its tip can adopt the focus color and grow subtly without changing unrelated arrows that share the original marker; disposal restores the original reference cleanly.
- Added regressions for editor presence, reduced motion, marker isolation, pointer activation, selection, and cleanup; rebuilt the shared frontend and packaged release 1.6.3.

## [1.6.2] - 2026-08-21

- Unified Webview reopening for the algorithmic-complexity report and BROKER.95: running either command again now reveals the existing panel in its current editor group instead of creating or repositioning a duplicate. The complexity report also retains its linked document while the Webview itself owns focus.
- Added the initially active CLRS filename to the BROKER.95 tab title (`BROKER.95 - archivo.clrs`) without changing submission semantics: review, ask, and push still use the active document or an explicit terminal selector.
- Reworked flowchart SVG export to preserve the exact post-layout geometry shown in the editor instead of asking Mermaid to recalculate the diagram with its structurally different native-label renderer. Terminals, processes, input/output figures, decision diamonds, merge points, connectors, and branch labels now retain the editor's proportions and placement.
- Converted the preserved Webview labels to native SVG text and concrete theme colors during export. The resulting document remains transparent, standalone, compatible with ordinary image viewers, and free of `foreignObject`, XHTML, pan/zoom transforms, minimap elements, selection effects, and editor-only CSS variables. Native labels explicitly suppress the node stroke inherited from Mermaid classes and retain the preferred editor font while adding portable monospaced fallbacks, preventing outlined or malformed lettering in external viewers.
- Fixed the export command stopping before VS Code could open the save dialog when Mermaid omitted the live `viewBox`: the exporter now captures the real pre-zoom bounding box, adds a stable margin, and serializes a valid autonomous coordinate system.
- Added export regressions for geometry preservation, theme-aware branch-label backgrounds, multiline labels, native-text conversion, portable font fallbacks, missing live `viewBox`, and native-render fallback; updated package and developer documentation for release 1.6.2.

## [1.6.1] - 2026-08-21

- Standardized process, subprocess, input, output, preparation, start, and return figures on the same 36-pixel minimum height by compensating for Mermaid's shape-specific padding before layout. Decision diamonds now use a smaller internal padding without being forced into the rectangular height, merge points retain their own geometry, connectors remain correctly anchored, and the synthetic `Fin` terminal keeps a clean pill silhouette instead of collapsing into an almost circular shape with a small flat protrusion.
- Made DAP startup deterministic by launching the CLRS interpreter as the integrated terminal's root process instead of sending a command to a shell that might not be ready. Interactive input/output is preserved while entry stops, breakpoints, stepping, logpoints, and termination now receive runtime trace events reliably.
- Isolated each DAP adapter's breakpoint state to its configured source file, preventing VS Code's persisted breakpoints from unrelated documents from clearing the active program's breakpoints.
- Hardened Extension Host DAP regressions with exact launch/termination correlation and richer timeout evidence; the complete 19-test integration suite now passes consistently across repeated clean VS Code sessions.
- Integrated the shared document-analysis session with the flowchart Webview. Semantic diagnostics are now reported in Spanish without blocking a syntactically valid diagram, while partial-document diagrams avoid context-free semantic false positives.
- Made the implicit `No` connection of an `if` without `sino` editable. Inserting a figure on that edge securely creates the missing `sino` branch, preserves native indentation and line endings, reparses the candidate, and rejects stale or forged insertion contexts.
- Reduced Mermaid flowchart padding from 28 to 8 pixels so terminals, processes, input/output nodes, preparations, and decisions use a more compact and consistent visual proportion while retaining native label growth and connector geometry.
- Made the initial `Inicio → Fin` connection of an empty CLRS document editable, allowing the first statement to be inserted through the existing versioned AST-backed editing pipeline.
- Added regressions for semantic diagnostic transport, missing-`sino` insertion, and first-figure insertion in an empty document; rebuilt the shared frontend and packaged release 1.6.1.

## [1.6.0] - 2026-08-21

- Replaced the native rectangular SVG focus outline and soft selection glow with a shape-bound Mermaid stroke, preserving keyboard focus, hover feedback, and accessibility without drawing an unrelated white box around editable figures.
- Made the synthetic `PRINCIPAL()` node in the global flow an update-only proxy for its real function declaration, allowing its identifier and parameters to be edited safely while preventing deletion of a non-existent call statement.
- Added a save action to the flowchart toolbar. The Webview requests the operation through the typed bridge, while the Extension Host validates the active panel and saves the exact linked CLRS `TextDocument`, independently of editor focus or window placement.
- Fixed insertion into an entirely empty global flow by recognizing its canonical end connection and anchoring new statements before the first function declaration. Function calls such as `prueba(10)` can now be inserted even when the document initially contains only declarations.
- Refined the flowchart toolbar icons to `ƒ` for creating a subprogram/function and `⭳` for saving the linked document, with a clearer creation tooltip.
- Removed the extra bold weight from the function and save toolbar glyphs, made the minimap background fully opaque, and sanitized its snapshots so underlying diagram content, reduced Mermaid labels, and interaction hit targets cannot appear as detached visual artifacts.
- Restored the exact `svg-pan-zoom` view box in every minimap snapshot so the reduced diagram and its visible-area indicator share one coordinate system and remain positionally aligned after panning, zooming, fitting, and centering.
- Removed the residual inline CSS transform that `svg-pan-zoom` leaves on its viewport group when producing the minimap snapshot. The reduced graph is no longer scaled or translated a second time, so its contents, viewport indicator, and click-to-pan navigation now coincide visually.
- Expanded the versioned flowchart corpus to 27 traceable requirements, updated the developer documentation and package metadata, rebuilt the shared frontend, and packaged release 1.6.0.

## [1.5.9] - 2026-08-21

- Expanded every editable flowchart connection with a transparent 18-pixel pointer target, increased to 24 pixels for coarse pointers, while preserving Mermaid's visible geometry, arrowheads, keyboard interaction, hover feedback, and SVG output.
- Verified and protected function-call insertion at both the beginning and end of the top-level global flow through an executable source-editing regression and the versioned diagram corpus.
- Standardized BROKER.95 user-facing Spanish on the ISO-aligned term **requisito** across contracts, test explanations, validation feedback, learning content, Webview labels, terminal output, documentation, and tests, while retaining the stable internal `requirements` schema.
- Updated the developer documentation, package manifests, built Webview, and release metadata for version 1.5.9.

## [1.5.8] - 2026-08-21

- Added safe top-level function creation to the flowchart editor. A dedicated `ƒ+` toolbar action opens a responsive form for the identifier and optional parameters, previews the initial CLRS declaration, and uses snippet-aligned defaults. The Host accepts the operation only for a whole-document diagram, rejects duplicate declarations and malformed signatures, inserts the new function before `PRINCIPAL` with native indentation and line endings, supplies a valid starter return body, reparses the complete candidate, and applies it as one undoable document edit.
- Added two-stage safe deletion to the flowchart editor. `Eliminar` now presents the AST-derived impact as one instruction, one `sino si` branch, or an entire control block before enabling the destructive action; the confirmation remains keyboard accessible and explains native VS Code undo. The Host independently recomputes and validates that impact, rejects forged acknowledgements, removes complete `si`/`mientras`/`para` structures atomically, preserves unrelated branches and siblings, and refuses deletions that would leave a required function or nested body empty.
- Added structural flowchart insertion through safe control-flow arrows. Selecting an insertion connection now opens a responsive figure palette for return, assignment, input, output, condition, while, ascending/descending for, and function call nodes, populated with the same snippet-like defaults as node editing. The editor identifies whether the selected arrow targets the block sequence or a Sí/No branch and whether it inserts at the start, middle or end; pending edits lock that exact visual target until the correlated Host result arrives. The Host resolves the requested scope, container, branch and statement index against a fresh AST; inserts with native indentation and line endings; creates an immediately valid starter body for control structures; validates the candidate program; and rejects forged destinations, returns outside functions, stale documents, and unsafe partial-line scopes.
- Added the authoritative flowchart source-editing service. Node updates and deletions now cross a correlated typed Webview protocol, then the Extension Host re-parses the exact document version, reconstructs the deterministic AST identity, validates the figure, structural context and bounded single-line fields, verifies the untouched source text at the application boundary, parses the candidate result, and applies one atomic `WorkspaceEdit`. Control-node deletion removes its complete AST block while ordinary edits preserve bodies and indentation; stale or malformed intentions return structured Spanish errors without mutating the document.
- Added the floating node editor shell for all nine editable CLRS flowchart figures. Selecting a node now opens a theme-aware, responsive and keyboard-accessible form with AST-derived values, explicit `Ir`, `Eliminar`, `Cancelar` and `Aceptar` actions, required-field feedback, initial focus and Escape dismissal. Update/delete payloads are represented as immutable typed intentions so the subsequent document-transformation layer can consume them without parsing Mermaid labels.
- Added the visual interaction layer for the upcoming flowchart editor. Editable CLRS figures and safe insertion arrows now expose pointer and keyboard affordances, accessible labels, hover emphasis, persistent selection, Escape/background dismissal, and pan-safe pointer handling. Clicking an editable figure selects it instead of immediately navigating; structural nodes retain the existing source-navigation behavior until the editor supplies its explicit `Ir` action.
- Added deterministic in-memory identities for every generated flowchart node and edge. Editable nodes now preserve their CLRS figure kind, source range, scope, containing block, branch, and statement index; editable arrows preserve a classified control-flow relation and an exact insertion point. Mermaid receives explicit edge IDs for the upcoming visual editing interactions, while the historical serializable diagram shape remains unchanged.
- Kept flowchart panels bound to their originating CLRS `TextDocument` and source scope when hidden, moved between editor groups or windows, or reconstructed by VS Code. Reopening the command now reveals and refreshes the existing linked panel instead of replacing it, and navigation follows whichever visible editor currently owns the document.
- Refined learning callout arrows in both Programación and Algoritmia: standalone flow separators render downward while inline actions and relationships retain their right-facing arrows, without mutating curricular source data.
- Added a versioned flowchart-editing regression corpus with 22 traceable requirements across identity, interaction, update, deletion, insertion, function creation, safety, Host integration, and end-to-end regression. Its executable journey updates a node, inserts from an edge, deletes a control block, creates a function, and verifies the resulting CLRS program, while the release suite now runs the corpus automatically.
- Updated the user and developer documentation, package manifests, built Webview, and release metadata for version 1.5.8.

## [1.5.7] - 2026-08-20

- Added semantic, scope-aware lowering for every user-defined CLRS binding. JavaScript reserved words such as `var`, `function`, `class`, and `await`, as well as runtime-facing names such as `console`, can now be used safely as CLRS identifiers without producing invalid JavaScript or shadowing compiler internals.
- Preserved original CLRS names across the AST, diagnostics, navigation, diagrams, algorithmic analysis, runtime frames, breakpoint evaluation, and DAP variables. Only emitted JavaScript receives deterministic collision-free internal names; standard-library and external symbols retain their runtime bindings.
- Reused the shared `SemanticModel` during compilation and BROKER.95 test execution, added executable regressions for reserved identifiers, standard-library calls, runtime visibility, scope isolation, and `console` collisions, and updated the technical developer documentation.

## [1.5.6] - 2026-08-16

- Lesson correction

## [1.5.5] - 2026-08-15

- README.md correction

## [1.5.4] - 2026-08-15

- CHANGELOG.md correction

## [1.5.3] - 2026-08-15

- New README.md file

## [1.5.2] - 2026-08-14

- Added `ai -ask [pregunta]` as a lightweight contextual CIPHER tutor between review and push. The Host supplies the active contract, exact CLRS source, compact observed test evidence, static evidence, and route-aware pedagogy without exposing private test oracles; the operation returns natural Spanish text instead of strict review/evaluation JSON and never mutates score, payout, alert, contract, or progress. Invoking it without a question produces a warm, non-judgmental offer of help tied to the current contract.
- Extended the provider-neutral LLM protocol and Groq, Gemini, DeepSeek, OpenAI, and Ollama adapters with explicit plain-text responses for contextual tutoring, while preserving structured JSON and repair behavior for contract generation, review, and push.
- Split terminal onboarding from live state: `ai -info` now reports only the current run, while the new `ai -gameinfo` welcomes the player, introduces BROKER.95, CIPHER, clients, alert/game-over rules, risk weights, the complete criteria catalog, and two guided starting paths. `ai -?` now explains command syntax and points first-time players to the guide.
- Polished narrow learning maps with an on-demand horizontal viewport, a minimum readable route width, and a shortened terminal axis that ends beneath the FIN node instead of continuing toward empty space.
- Refined the BROKER.95 responsive presentation without changing curricular content: the Learning route selector now keeps safe edge spacing, multiroute tab counters remain contained at narrow widths, technical-profile samples use a compact non-overflowing layout, and every in-game scrollbar shares the terminal's green visual treatment.
- Completed the two-route BROKER.95 learning experience with the authoritative 50-lesson Programación curriculum and 57-lesson Algoritmia curriculum, a shared vertical route selector, deterministic inter-route unlocking, route-specific lesson views, and immediate synchronized notifications.
- Materialized the complete Algoritmia catalog as 57 explicit `lesson({...})` definitions. Every generated problem statement, concept, explanation, example, formula, knowledge item, optional tool, category, contract, ID, section relation, and reward was preserved while removing the former definition and fallback generators.
- Aligned both curricula on the same structured editorial model: explanations accept only paragraphs, lists, and callouts; examples accept only text or CLRS blocks; formulas retain unique stable identifiers and render through the existing KaTeX-capable lesson view.
- Added and updated the executable multiroute learning corpus covering the complete catalogs, sequential locking, route transition, CIPHER context, contracts, review, push, settlement, statistics, persistence, reset, Webview synchronization, accessibility, and normal client-contract regressions.

- Completed multiroute learning synchronization and notifications. A generated-contract event now carries and validates its canonical route title, lesson order, lesson title, section, attempt, link, and committed public state; both the in-game notice and hacker-style terminal output identify the exact route and lesson before showing the normal `ai -set`/`ai -read` workflow.
- Hardened the Webview against out-of-order state delivery with monotonic revision selection. Contract creation, `ai -push`, delete, purge, and progress reset immediately refresh the route selector, active map, lesson detail, linked-contract action, and notice without allowing a delayed event to restore stale progress.
- Integrated Algoritmia with the existing cumulative statistics, balance, technical profile, risk buckets, FND family/category history, and evaluated Functionality samples; no parallel educational economy or statistics store was introduced.
- Added per-route learning summaries to the general statistics projection, including completed lessons, total progress, and cumulative route payout for Programación and Algoritmia.
- Made every authoritative game-session transition receive the configured route catalogs. Explicit progress reset now clears both educational routes atomically, restores Programación as the only available route, locks Algoritmia again, and retains the independently managed adaptive category history.
- Preserved completed Algoritmia lessons, attempts, cumulative statistics, and technical profile across game over and a subsequent run, while releasing open educational contract links. Economy, delete, and purge transitions now retain the same multiroute context.
- Generalized definitive `ai -push` evaluation and settlement across learning routes. The Host now resolves the active route catalog for CIPHER context, payout improvement, atomic lesson resolution, next-lesson projection, and route totals instead of assuming Programación.
- Added complete Algoritmia settlement regressions: first approval pays by score and unlocks only the next algorithm lesson; rejection releases the lesson without payout or progress; repetition pays only a positive best-score improvement; and the final approval closes Algoritmia without inventing a third route.
- Kept every learning contract at the authoritative low-risk/Functionality-only policy even when an advanced curricular category has a higher client-facing base difficulty. Category risk compatibility remains enforced for normal client contracts.
- Hardened definitive evaluation around optional CLRS tools. CIPHER may suggest only tools declared by the lesson and only inside optional recommendations; using a tool, or its absence, as evidence, rationale, problem, summary, score, approval, or payout input triggers the bounded repair attempt.
- Generalized the pedagogical `ai -review` boundary by learning route. Algorithms reviews now receive the canonical algorithmic objective, prior-route prerequisites, accumulated route knowledge, relevant preconditions and postconditions, studied paradigms, and explicitly blocked future concepts; Programming continues through the same review pipeline without invented algorithmic context.
- Limited review-time CLRS tool suggestions to the exact recommendations declared by the current lesson. CIPHER must phrase them as optional formative support and cannot require, test, score, or penalize their use; mandatory or unlisted tool advice triggers the existing single bounded repair attempt.
- Generalized learning-contract acquisition across route catalogs. The Host now resolves `learningRouteId` before the lesson, checks inter-route availability before calling CIPHER, preserves the route through bounded repair and idempotency, and atomically creates and links the resulting contract only inside its source route.
- Extended the typed Webview request with the exact route-and-lesson identity. Programación remains the backward-compatible frontend default, while Algoritmia requests can target their own catalog without introducing a second repository, command, contract cycle, or generation service.
- Added Host-side curricular validation for educational contracts. Accepted drafts must describe an observable CLRS programming task aligned with the canonical lesson, stay within the lesson-stage requirement/test budget, avoid theoretical-only questionnaires and out-of-scope formal proofs, and preserve the exact route/category context.
- Tool references are now recognized semantically: only tools recommended by the lesson may appear, only as optional guidance in the description, and never in requirements or test explanations. Invalid curricular drafts remain eligible for the existing single bounded repair attempt.
- Replaced permanent bans on recursion, sorting, files, complexity, and advanced data structures with knowledge-gated checks. They remain unavailable in early Programación lessons but become valid when an authoritative route catalog has introduced the exact concept, allowing Algoritmia to reuse the same validator safely.
- Generalized the provider-neutral curricular request used by CIPHER across both learning routes. The Host now derives the route, lesson objective, expected practical exercise, prior-route knowledge, accumulated current-route knowledge, explicitly forbidden future concepts, full category context, pedagogical position, and optional CLRS tools without exposing progress, rewards, or exercise history.
- Added a typed catalog of CLRS learning-tool recommendations covering the flowchart, execution trace, debugger, call stack, algorithmic cost, complexity report, and code/diagram navigation. Tool context is explicitly recommendation-only and cannot become a contract requirement, test condition, evaluation signal, score, or payment input.
- Extended the shared lesson model with optional `expectedContract` and `recommendedTools` data. The current Programación source defines no per-lesson tool recommendation, so it uses the same route-neutral boundary with an empty optional-tool list rather than inventing curricular guidance.
- Partitioned the authoritative learning state by stable route identifiers: `programming` now owns the existing 50-lesson progress, while `algorithms` has an independent dormant progress record ready for its complete curriculum. Each route has its own current lesson, attempts, contract links, best scores, completion markers, and deterministically derived cumulative payout.
- Added the deterministic inter-route prerequisite: `algorithms` is available if and only if every lesson in the authoritative ProgramaciÃ³n catalog is completed. The final passing settlement exposes the route immediately in the same game transition without starting Algoritmia, creating a contract, or changing Webview navigation; all completed ProgramaciÃ³n lessons remain open for review.
- Route availability is recalculated from canonical ProgramaciÃ³n completion during every normalization and load. Persisted availability flags cannot unlock Algoritmia early or keep it locked after the prerequisite has been satisfied.
- Added a route-aware atomic transition boundary for educational attempts. Link, release, batch release, approval, rejection, repetition, delete, purge, game over, and settlement now validate the complete `routeId + sectionId + lessonId + contractId` identity before replacing any route progress.
- Batch operations validate every affected route and contract before producing a new immutable state, preventing partial cross-route releases.
- Extended every educational contract with an immutable `learningRouteId`. Creation, lifecycle updates, reconciliation, review/push pedagogy, settlement projections, public state, and the Host/Webview result protocol now retain the exact route together with section, lesson, attempt, and contract identity.
- Educational contracts without `learningRouteId`, unknown routes, client contracts carrying educational route fields, and contracts targeting a route without a canonical catalog are rejected. No compatibility fallback or contract migration was introduced.
- Added multiroute transition regressions for section/lesson mismatches, locked Algoritmia, resolution isolation, and all-or-nothing operations spanning two route catalogs.
- Added an immutable route-progress root with explicit availability, monotonic revisions, per-route access/replacement/reset operations, strict dormant-route validation, and load-time reconciliation scoped to ProgramaciÃ³n. Current educational contracts, review, push, delete, purge, game over, reset, terminal, and Webview projections now select ProgramaciÃ³n explicitly instead of assuming a flat global route.
- Advanced the game, snapshot, public-state, and Host/Webview protocol schemas to version 4 for route-bound contracts. Obsolete contracts and snapshots are intentionally rejected under the current no-migration persistence policy.
- Added route-domain regressions proving isolation between ProgramaciÃ³n and Algoritmia, current availability, cumulative payout derivation, invalid route rejection, immutable state, and joint reset behavior.
- Removed the BROKER.95 game, settings, conversation, and legacy credential migration layers. Persistence now accepts only the current schema, quarantines obsolete or invalid local data before creating a clean state, and preserves future-version snapshots without overwriting them.
- Kept current-state learning reconciliation and bounded conversation retention as explicit invariants rather than version migrations, and removed migration metadata from session load results.
- Removed acceptance of the obsolete half-reward learning-contract representation; current educational contracts must persist their authoritative full potential reward.
- Added regressions proving that obsolete snapshots and the former global Groq secret are never silently transformed, while corrupt recovery, future-version safety, reconciliation, and provider credential isolation remain intact.
- Replaced the BROKER.95 category catalog with the representative algorithmic taxonomy: 39 families and 151 stable categories, including 38 client families with 139 categories and 12 learning-only FND categories.
- Bound each category to its canonical technical scope, representative examples, and base difficulty; normal contract generation now sends this precise context to CIPHER and retains cumulative risk compatibility for persisted contracts.
- Reserved family FND exclusively for learning. The normal `ai -new` selector cannot choose any FND category, while statistics still report educational outcomes in the same unified family view.
- Updated category selection, statistics, acceptance corpus, contract fixtures, and learning taxonomy regressions to the new identifiers and counts. Legacy category IDs are intentionally not aliased; old test progress may be reset through BROKER.95.
- Removed the unpublished Algoritmia section definitions from the active curriculum while preserving their learning-only categories for a later complete route.

## [1.5.1] - 2026-08-12

- Restored the Programación learning map to one permanently vertical, top-to-bottom route at every Webview width and orientation; the landscape-only horizontal projection and its independent horizontal scrolling were removed.
- Made the route responsive to the actual width of the Aprendizaje panel: it retains alternating left/right lesson cards when space permits and safely folds into a left-axis, single-column composition when the panel narrows.
- Adapted section checkpoints, progress controls, lesson cards, typography, margins, and long labels without changing curriculum order, keyboard navigation, current-lesson centering, or reduced-motion behavior.
- Updated the README, package manifests, built Webview, and release metadata for version 1.5.1.

## [1.5.0] - 2026-08-12

- Added native VS Code parameter-name Inlay Hints for user-defined functions and the standard library. Hints are projected without modifying CLRS source, remain available in nested, multiline, and incomplete calls, and ignore declarations, comments, and string contents.
- Reused the shared document-analysis session and canonical signature catalogs for the new provider, with a tolerant call scanner and range-bounded results so editor viewport requests do not create a second semantic subsystem.
- Made the 48-lesson map genuinely responsive in both dimensions. Tall and portrait Webviews retain the established vertical path, while wide landscape Webviews project the same accessible sequence onto a horizontally scrollable axis with lessons alternating above and below it.
- Kept one canonical curriculum DOM and keyboard order across both orientations, added per-section intrinsic sizing and isolated horizontal overflow, and preserved current-lesson centering, reduced motion, locked/completed states, and mobile single-column behavior.

## [1.4.9] - 2026-08-12

- Updated the README, package manifests, built Webview, and release metadata for version 1.4.9.
- Completed the accessibility and performance pass for Aprendizaje. The vertical route now uses one roving tab stop across open lessons, supports Arrow keys, Home, and End, announces lesson/section position and status, focuses lesson content on entry, and restores focus to the originating route node on return.
- Added explicit progress text, named scrollable code examples and practice controls, high-contrast/forced-colors/coarse-pointer adaptations, and complete reduced-motion behavior without changing the normal BROKER.95 visual identity.
- Memoized the 48-lesson route and immutable curricular content, and enabled safe off-screen rendering containment for its eight sections so unrelated Webview state changes and distant nodes no longer incur unnecessary rendering work.
- Advanced the typed Host/Webview boundary to protocol version 3 so a successful learning-contract response carries the exact public game projection committed by the same transaction. Contract, lesson link, route action, badges, and notification now synchronize atomically without a reload or reliance on event timing.
- Learning notifications are now correlated with their originating request, dismissible, preserved only while their exact educational contract remains linked, and automatically removed after delete, purge, settlement, reset, or reconciliation. Delayed notifications cannot roll the Webview back to an older game revision.
- Added protocol invariants that reject a created-contract event when its embedded state does not contain the matching learning contract, lesson, section, attempt, and repetition link.
- Completed the in-Webview lesson view with structured conceptual explanations, CLRS examples, comparative notes, newly introduced concepts, derived accumulated knowledge, section and lesson identity, and potential reward without rendering raw Markdown or creating another editor.
- Lesson practice now uses the existing typed Host boundary to request a contract by canonical `lessonId` only. The action distinguishes first attempts, repetitions, linked contracts, and generation in progress; successful generation shows the contract ID and normal `ai -read`/`ai -set` workflow with direct navigation to Terminal.
- Completed lessons now display their best score and cumulative payout derived from the shared deterministic payout rule. Repetitions remain available without inventing stars, XP, or a second reward system, while stale contract notices disappear when their lesson link no longer exists.
- Completed the vertical Aprendizaje route with its canonical 8 section checkpoints and 48 sequential lesson nodes, from **INICIO** to **FIN**, alternating sides around one continuous progression axis.
- The route now renders authoritative `locked`, `available`, and `completed` states, highlights the single current lesson, keeps completed lessons available for review, and shows per-section as well as global progress without duplicating curriculum data in the Webview.
- **Ir a mi lección** now centers the current node with smooth scrolling, respects reduced-motion preferences, and targets the completed-route marker once all lessons have been passed.
- Added the **Aprendizaje** tab immediately after Contracts, including keyboard tab traversal, an accessible `completed/total` badge, responsive layout, and the existing BROKER.95 visual language.
- Added Webview-local learning navigation between the 8-section route and an accessible lesson shell with `← Atrás` and **Go to current lesson** actions. Locked lessons cannot be opened, and no navigation action mutates or sends curriculum/progress authority to the Host.
- Learning navigation now reconciles against every authoritative state update: it remains stable while switching panels, resets for a new Webview session, and safely returns to the route if the selected lesson becomes locked or disappears after reset or migration.
- Formalized the learning/game integration policy: every educational contract is low risk, adds zero alert, and evaluates only Functionality. A runtime invariant now prevents future changes to the general low-risk table from silently adding alert or academic dimensions to learning.
- Completed general-statistics integration for learning outcomes and repetitions. Approved attempts increment completed contracts, low-risk and FND totals, earned money, and Functionality samples; failed attempts increment the corresponding failure totals while Robustness and Design remain untouched.
- Hardened educational lifecycle boundaries around game over and explicit reset. Game over discards only open lesson-contract links while preserving completed lessons, attempts, statistics, and technical profile for the next run; **Delete game progress** resets the full 48-lesson route to `lesson-001` while continuing to preserve the independently managed adaptive category history and CIPHER configuration.
- Completed the learning-aware definitive `ai -push` flow over the existing evaluation and settlement pipeline. CIPHER receives the canonical lesson objective and accumulated knowledge, may score only `F-CUM`, `F-COR`, and `F-LIM`, and is explicitly forbidden from penalizing Robustness, Design, style, architecture, optimization, or future techniques.
- Learning evaluation recommendations now share the curricular concept gate and bounded repair behavior. The Host remains the sole authority for aggregate scores, the 60-point passing threshold, payout, balance, statistics, technical profile, lesson completion, and sequential unlocking.
- Extended the immutable push result and hacker-style terminal report with the educational attempt outcome, first-completion/repetition distinction, route progress, previous and current best scores, accumulated lesson reward, improvement-only payout, and next lesson. Failed attempts release the lesson without payment or progress; repetitions never unlock twice and only pay a positive best-score improvement.
- Added lesson-aware pedagogical reviews to the existing `ai -review` pipeline. Learning contracts now bind CIPHER to the canonical lesson objective, accumulated knowledge, beginner-level Spanish, short diagnostic hints, Functionality-only criteria, and the current CLRS `=`/`==` syntax without creating a second review command.
- Learning-review recommendations and next steps now reuse the local curricular concept gate: explicit future concepts trigger the existing single bounded repair attempt, while normal client reviews retain their previous request and validation behavior.
- Integrated learning contracts with the existing simulated terminal without adding educational commands or a parallel contract cycle. `ai -get`, `ai -read`, `ai -set`, `ai -delete`, `ai -purge`, and `ai -info` now have explicit regression coverage for educational contracts, including Functionality-only active rubric, zero low-risk alert, normal presentation, and atomic release of lesson links.
- Obtaining a lesson contract now appends a persistent CIPHER notice in the established hacker-style terminal format with its normal `ai -read` and `ai -set` next steps, in addition to the correlated Webview event.
- Added version 2 of the typed Host/Webview learning boundary. The handshake now publishes one immutable, revalidated 8-section/48-lesson curriculum while live progress remains in the public game snapshot; the Webview can request a contract only by canonical `lessonId`, and cannot submit curriculum, rewards, attempts, completion, or unlock state.
- Composed learning-contract acquisition into the existing BROKER.95 controller and provider-neutral Extension Host. Requests are correlated, serialized with the existing operation queue, and answered with a validated `learning/contract-created` event; the frontend bridge and store consume only public projections and never mutate authoritative learning state.
- Added the Host-side **Obtain learning contract** service over the existing game session, neutral LLM port, availability gate, and operation coordinator. It derives the unlocked lesson, requests and validates CIPHER content, performs one bounded repair, and persists the contract plus lesson link in one authoritative transaction.
- Learning-contract acquisition is single-flight and idempotent by request ID, serializes its mutation lane, derives category and full potential reward again at commit time, and leaves the lesson immediately retryable after provider, validation, or repair failure. Repetitions retain their canonical potential reward and advance their learning-attempt number without altering completed progress.
- Added a dedicated learning-contract validator layered over the existing narrative and declarative-test validators. It binds every response to the canonical lesson objective, FND category, easy difficulty, very-high simplicity, and Functionality-only policy, while assigning CIPHER as the Host-owned client identity.
- Learning drafts now reject provider-supplied identity, category, difficulty, evaluation, payment, state, or contract-type fields. A conservative curricular gate also detects explicit requirements for locked concepts such as input, arithmetic, conditionals, loops, functions, arrays, and matrices, as well as out-of-route classes, recursion, files, advanced structures, sorting, and efficiency constraints.
- Added a compact, provider-neutral CIPHER request for learning contracts. The Host now derives the lesson objective, canonical FND category, and accumulated knowledge directly from the unlocked route; fixes difficulty to easy, simplicity to very high, and evaluation to Functionality; explicitly forbids future concepts; and omits rewards, attempts, game state, and previous-exercise history.
- Added shared learning-specific generation instructions and structured-output coverage across the existing LLM port. Equivalent exercises are intentionally allowed, current CLRS `=`/`==` syntax is enforced, locked or already-linked lessons are rejected before transport, and the regular client-contract prompt remains unchanged.
- Added atomic learning transitions across the authoritative game state. Creating a learning contract now derives and links its lesson, category, attempt, and potential reward in the same revision; delete, purge, game over, and settlement release links without intermediate states. Learning submissions use the same score-based payout table as low-risk client contracts, and scores below 60 neither pay nor unlock progression.
- Integrated learning settlement with the existing balance, contract history, general statistics, FND specialty, Functionality-only technical profile, sequential unlocking, repetitions, and `ai -push` result projection. Retries retain the full potential reward; after the first approval, repetitions pay only the positive difference over the previous best score, so each lesson has a lifetime payout ceiling equal to its curricular reward. New regression coverage verifies approval, rejection, retry, zero-pay repetition, improvement payout, forged-context rejection, and client compatibility.
- Embedded learning progress in the existing profile-global BROKER.95 game snapshot, advanced the persisted game and snapshot schemas to version 2, and added a tolerant `1->2` migration that preserves legacy economy, contracts, history, statistics, and technical profile while initializing the educational route.
- Added canonical load-time reconciliation between learning progress and open `learning` contracts. Missing links are rebuilt, orphaned or closed links are removed, derived route fields are recalculated from the 48-lesson catalog, reconciled snapshots are immediately rewritten, and completed learning remains independent from normal game over.
- Extended the existing game-progress reset and public Host projection to include the educational route without touching provider settings, credentials, or adaptive category history.
- Extended the canonical BROKER.95 contract model into an immutable `client`/`learning` discriminated union. Legacy contracts default safely to `client`, while learning contracts carry validated lesson, section, attempt, base reward, and effective reward identities in the existing game-state collection.
- Added origin-aware category and reward validation: client contracts cannot consume learning-only categories or educational fields, while learning contracts are restricted to low risk, the lesson's canonical FND category, Functionality-only weights, and deterministic curricular rewards below the normal client pay range.
- Added the authoritative BROKER.95 learning curriculum as immutable structured data with all 8 sections and 48 complete lessons, current `=`/`==` CLRS examples, comparative notes, explicit rewards, and dynamically derived accumulated knowledge.
- Extended the canonical FND taxonomy with six learning-only beginner categories for input/output, data, text, control flow, functions, and basic collections; arithmetic is explicitly shared, while the normal contract selector remains restricted to the original 115 client categories.
- Added typed category audiences, stable learning-category IDs, validation that every lesson category supports low-risk learning contracts, and corpus coverage for all 48 lesson mappings without weakening existing client-category selection.
- Added the immutable, deterministic learning-progress domain: sequential lesson and section unlocking, derived route state, attempt and score history, active contract links, first completion, reduced-reward repetition context, delete/purge release, full-route completion, and isolated reset behavior.
- Added strict progress invariants and characterization for initial state, rejected and approved submissions, 48-lesson completion, repetitions, stale visual-state recalculation, structured errors, and deeply immutable Host projections.
- Migrated the CLRS language syntax to the current textbook convention throughout the lexer, parser, AST consumers, semantic and complexity analyses, debugger, flowchart, BROKER.95 integration, TextMate grammar, snippets, documentation, fixtures, and tests: assignments now use `=` and equality comparisons use `==`.
- Added characterization coverage that distinguishes both operators and rejects the legacy assignment arrow and a single equals sign used as a comparison.

## [1.4.8] - 2026-08-11

- Replaced BROKER.95's update-only Kaplay pause with a safe low-power render lifecycle: when its Webview loses focus, leaves the viewport, becomes hidden, or remains inactive for one minute, the existing canvas freezes its last valid frame and lowers its effective WebGL render rate without destroying Kaplay. Focus or interaction resumes the same scene immediately, avoiding both continuous compositor work and the invalid WebGL context caused by rebuilding Kaplay's global singleton. The active scene cap was also reduced from 30 to 20 FPS.

## [1.4.7] - 2026-08-11

- Added the active contract's acceptance cases directly below its requirements in the BROKER.95 Contracts panel, including purpose, input, expected output, comparator, covered requirements, timeout, responsive layout, and bounded code-value scrolling.
- Limited the new Webview projection to the active contract: pending and historical contracts continue to omit their test data, while metadata and detailed evaluations remain Host-only.
- Improved flowchart edge-label readability by giving Sí, No, and other connection labels the active subgraph background in both SVG and HTML Mermaid renderings, without applying fill to connector paths.
- Updated the README, package manifests, built Webview, and release metadata for version 1.4.7.

## [1.4.6] - 2026-08-11

- Restored a readable initial flowchart scale for large multi-function diagrams: automatic framing no longer shrinks nodes and labels into thumbnails, while the explicit full-diagram fit action and minimap remain available for panoramic navigation.
- Restored the established flowchart appearance by making VS Code subgraphs share the canvas background, explicitly retaining Mermaid's classic look, and applying the resolved theme color directly to connector lines and arrowheads.
- Fixed theme changes leaving every Mermaid subgraph black: initialization now occurs at the actual render boundary, and preview SVG clusters receive their selected theme fill, border, and label colors directly instead of relying on stale singleton state.
- Prevented curved flowchart connectors from falling back to SVG's black fill and appearing as large closed ribbons; every rendered edge now receives an explicit `fill: none` alongside its theme stroke.

## [1.4.5] - 2026-08-11

- Made the CIPHER thumbnail fluid at compact Webview widths and prevented its mobile panel from shrinking below the scene, so the animated monitor no longer overlaps the navigation tabs while preserving the enlarged view and Kaplay animation.

## [1.4.4] - 2026-08-11

- Added a concise, Host-validated Spanish explanation to every newly generated contract test case and persisted it with the declarative input, expected output, comparator, timeout, and covered requirements while retaining compatibility with existing saved contracts.
- Expanded `ai -read <id>` into a structured acceptance dossier that reveals every required test and its purpose, and expanded `ai -info` with the deterministic risk-weight matrix and the complete active evaluation rubric down to its subcriteria.
- Restyled the BROKER.95 output as a delimited retro Linux-like terminal with role-specific prompts, clearer response blocks, and accessible wrapping without changing the typed Host/Webview boundary.
- Added DeepSeek as an independent selectable CIPHER provider through its official Chat Completions API, with provider-scoped API keys, JSON Object responses, bounded SSE streaming, model-list connection checks, normalized usage and response provenance, and safe classification of authentication, balance, capacity, model, network, timeout, HTTP, and malformed-response failures.
- Added DeepSeek adapter, provider-catalog, credential-isolation, composition, JSON, streaming, model-validation, secret-redaction, and failure regressions to the mandatory test suite without adding an SDK dependency.
- Replaced BROKER.95's data-directory reveal action with a confirmed **Delete game progress** action. It resets contracts, active contract, money, alert, statistics, and technical profile while preserving the independently managed adaptive category history and CIPHER configuration.

## [1.4.3] - 2026-08-10

- Fixed BROKER.95 automated reviews and deliveries with more than one `leer`: test input is now consumed from one deterministic line queue instead of recreating and closing a readline interface for every read. This prevents Node's unfinished top-level await exit code 13 from being reported as a runtime error for every contract case.

## [1.4.2] - 2026-08-09

- Rebalanced BROKER.95's 115-category catalog around the exercise's actual reasoning and implementation burden: 3 base categories are easy, 21 intermediate, 34 hard, and 57 extreme.
- Restricted new contract selection to the requested base difficulty while preserving upward risk compatibility for contracts already persisted by earlier versions.
- Added deterministic, immutable pedagogical profiles for every risk. Easy contracts now explicitly exclude collections, search, sorting, recursion, dynamic structures, trees, graphs, numerical methods, and optimization.
- Sent the authoritative difficulty boundary to every contract-generation and repair request, instructing CIPHER to treat representative category examples as a family rather than permission to select a harder algorithm.
- Clarified the progression from scalar formulas and simple control flow, through elementary collection algorithms, to divide-and-conquer, dynamic structures, graphs, dynamic programming, and specialized optimization.
- Made the window rain visibly animated at thumbnail size with deterministic falling streaks confined to both panes, while retaining ambient texture movement, hidden-Webview pausing, and reduced-motion behavior.
- Added catalog distribution, pedagogical-boundary, prompt-context, rain-motion, pause, acceptance-corpus, and production-rendering regressions for the 1.4.2 release.

## [1.4.1] - 2026-08-09

- Title bar corrected.

## [1.4.0] - 2026-08-09

- Completed the provider-resilience block with one provider-neutral retry for recoverable network, timeout, invalid-response, and selected 5xx failures, including abort-aware backoff and safe metadata-only developer logs.
- Explicitly excluded authentication, quota/rate-limit, unavailable-model, cancelled, and already-streaming requests from automatic retries so recovery cannot multiply token usage or duplicate visible output.
- Added an accessible **Test connection** action to BROKER.95 Settings. The typed Webview/Host boundary now verifies the selected provider and model without exposing credentials, reports the confirmed model inline, and cancels the check when the panel closes.
- Expanded the deterministic acceptance corpus to 102 traceable cases and added resilience, protocol, controller, Webview-store, cancellation, secret-redaction, and connection-result regressions to the mandatory release suite.
- Added OpenAI as a selectable CIPHER provider through the Responses API, with provider-scoped API keys, user-selected model identifiers, strict Structured Outputs, disabled remote response storage, and model availability checks.
- Added bounded OpenAI Responses SSE handling for typed text deltas and terminal events, normalized response IDs and token usage, explicit refusal and incomplete-response handling, and safe cancellation/timeout behavior.
- Added OpenAI-specific failure classification for authentication, quota, unavailable models, HTTP, network, timeout, malformed payloads, and invalid streams without exposing API keys or provider response bodies to the Webview.
- Added focused OpenAI adapter and provider-catalog regressions and integrated them into the mandatory unit and release suites without adding an SDK dependency.
- Added Ollama (local) as a selectable CIPHER provider. It requires no credential, communicates only with the loopback API at `127.0.0.1:11434`, validates the configured model through `/api/tags`, sends structured requests to `/api/chat`, and consumes its bounded NDJSON streaming responses.
- Added a reusable bounded NDJSON reader for local provider streams, with fragment handling, cancellation, oversize-line protection, and safe reader cleanup.
- Restricted the Ollama adapter to HTTP(S) loopback endpoints (`127.0.0.1`, `localhost`, or `::1`) so the local-provider setting cannot route CIPHER traffic to a remote host.
- Added local-provider regressions for credential-free configuration, model presence, normalized token usage, streamed deltas, endpoint restrictions, missing models, malformed NDJSON, and provider descriptors.
- Added Gemini as a selectable CIPHER provider through Google AI Studio API keys, per-provider model selection, `generateContent`, `streamGenerateContent`, model connection checks, SSE deltas, normalized Gemini usage metadata, and safe provider-specific error classification for authentication, quota, model availability, network, timeout, and malformed responses.
- Extracted CIPHER's logical instructions, JSON-shape guidance, examples, and operation token budgets into one provider-independent prompt module now used by Groq and Gemini, so provider adapters only translate the same domain request to their remote protocol.
- Added Gemini adapter and composition regressions for private credential use, endpoint construction, safe model identifiers, text extraction, streaming, model checks, normalized result provenance, and secret redaction.
- Added a shared provider-normalization layer for CIPHER adapters: finish reasons, model identity, response IDs, token usage, canonical transport results, JSON decoding, and provider failures now converge before reaching the neutral LLM port.
- Normalized token accounting from canonical, OpenAI-compatible, Gemini, and Ollama response shapes, deriving totals only when the provider omits them and discarding inconsistent usage instead of publishing false metrics.
- Added provider-neutral failure kinds for network, timeout, HTTP, authentication, quota, unavailable model, invalid response, and streaming failures. Availability classification now consumes these kinds while retaining Groq's established public codes and behavior.
- Migrated the Groq adapter to the shared result normalizers without changing its request schemas, streaming order, validation, timeout handling, public messages, or backward-compatible error class.
- Added focused regressions for cross-provider finish aliases, usage shapes, safe transport construction, response identifiers, JSON failures, neutral availability mapping, and unchanged Groq behavior.
- Replaced BROKER.95's single global CIPHER secret with provider-scoped API-key slots in VS Code `SecretStorage`, using stable keys that keep Groq, Gemini, and future remote-provider credentials isolated.
- Added separate private credential objects and public credential states; the Webview receives only credential kind, requirement, and configured presence, while credential values remain inside the Extension Host.
- Migrated the legacy global API key lazily and losslessly into Groq's provider slot, preferring an existing provider-specific value and removing obsolete secret entries on successful migration or deletion.
- Updated the Groq adapter to request its own provider credential explicitly and reject mismatched credential/provider pairs before performing network work.
- Added focused regressions for secret isolation, legacy migration, precedence, deletion, public redaction, malformed credentials, and protocol consistency without adding dependencies.
- Added a provider-neutral CIPHER model with stable provider identities, immutable capability descriptors, credential and endpoint kinds, and provider provenance on every normalized LLM result.
- Added an Extension Host provider registry that exposes only operational adapters, routes every CIPHER operation through the currently selected adapter, and rejects duplicate, mismatched, or unavailable registrations before network work.
- Added the provider selector to BROKER.95 Settings through the typed Host/Webview protocol. Groq remains the sole selectable production provider until each additional adapter is implemented and registered.
- Upgraded BROKER.95 settings and snapshots to schema v4: the selected provider is explicit and each provider retains its own model identifier while existing v1, v2, and v3 profiles migrate automatically without exposing or moving API keys.
- Extended the public settings projection with safe provider descriptors and credential requirements only; adapter objects, endpoints, secrets, and provider-private configuration remain inside the Extension Host.
- Added focused regressions for provider registration and routing, selection persistence, provider-specific models and credentials, unavailable selections, public protocol safety, result provenance, and settings migrations through v4.
- Decoupled the window rain from CIPHER availability so its tiled Kaplay layers keep falling while CIPHER is offline or connecting, while still pausing for reduced-motion preferences and hidden Webviews.
- Added a local procedural-audio system for BROKER.95 with eight bounded retro signals: CRT click, mechanical key, digital confirmation, alert, error, contract reception, payment, and CIPHER feedback. The Webview synthesizes them through Web Audio without packaged or downloaded audio files.
- Added accessible mute, global volume, and signal-preview controls to the BROKER.95 Settings panel, with typed Host/Webview updates, profile-global persistence, safe settings-v1 migration, cooldowns, source limits, and failure isolation so audio can never interrupt game state.

- Hardened `ai -review` and `ai -push` with exact response schemas, concise valid examples, larger operation-specific completion budgets, non-streaming review JSON, and one bounded repair attempt when CIPHER returns an invalid review or criterion score payload.
- Prevented transient CIPHER failures—invalid output, timeout, exhausted quota, provider errors, or network loss—from poisoning the configured model for every later command; only persistent credential and unavailable-model failures remain latched until configuration changes.
- Added an accessible two-state CIPHER display: clicking its monitor opens a centered enlarged scene, clicking it again returns to the thumbnail, and Escape closes the enlarged view.
- Renamed the root Webview project from `flow` to `frontend`, updating Extension Host asset resolution, build scripts, package metadata, publish boundaries, and tests without renaming flowchart-domain concepts.
- Removed free-form `ai <message>` conversation from the public BROKER.95 terminal so arbitrary text is rejected before availability checks, operation queues, streaming, or provider calls and cannot consume CIPHER quota accidentally.
- Allowed `ai -review` and `ai -push` to use either the active CLRS editor or an optional workspace-relative `.clrs` selector, including paths with spaces and explicit root-folder prefixes in multi-root workspaces.
- Preserved the last active CLRS document while focus moves into the BROKER.95 Webview, validated explicit selectors within the open workspace, and recaptured the same document identity before a definitive settlement.
- Corrected CIPHER's sprite-atlas coordinates so its eyes, mouth, expressions, and idle blink render inside the monitor again.
- Fixed narrow BROKER.95 layouts so panel tabs wrap without horizontal jumps and the terminal content remains before the footer instead of being covered by it.
- Added terminal and acceptance-corpus regressions for disabled free messages, zero accidental conversation calls, optional document selectors, quoted and unquoted paths, malformed quotes, empty selectors, and bounded selector length.
- Strengthened BROKER.95 contract generation with one shared, closed contract schema, an exact Spanish-content shape, a valid example, explicit client anonymity rules, declarative test-case fields, allowed comparison modes, and a prohibition on Host-authoritative fields.
- Enabled Groq strict Structured Outputs for compatible GPT-OSS 20B and 120B models; other models retain JSON Object Mode with the same detailed schema guidance and Host-side validation.
- Added one bounded automatic repair attempt after a domain validation failure. CIPHER receives the failed validation code and bounded previous draft, while the Host persists nothing until a fully valid contract is returned.
- Recorded generation attempt/recovery metadata and added regressions for named versus anonymous contracts, strict and fallback provider modes, successful repair, exhausted repair, immutability, and atomic persistence.

- Added the versioned BROKER.95 acceptance corpus with 96 uniquely identified scenarios and explicit coverage mapping for academic policy, the 115-category catalog, terminal commands, economy, output comparison, Host/Webview protocol, game lifecycle, local CLRS execution, and concurrency.
- Made the corpus executable through ten cross-module regressions that validate every documented terminal command and negative form, all risk weights and payout thresholds, both outcomes of every deterministic comparator, every Webview request type, six complete game transitions, persistence round trips, and idempotency behavior.
- Added real local CLRS programs to the corpus, including normal and boundary input cases, unordered output, and invalid-source handling; these cases use the production parser, document session, transpiler, process runner, and private test evaluator.
- Integrated the corpus as an isolated mandatory stage of `test:all`, exposed `test:broker95:corpus` for focused verification, and kept test fixtures out of the published VSIX through the existing package boundary. Its real CLRS child processes run separately from the parallel unit suite to avoid resource-contention flakes.
- Released BROKER.95 as an integrated CLRS Kit Español Webview with deterministic game state, its 115-category catalog, simulated `ai` terminal, persistent global profile, provider-neutral CIPHER integration with an initial Groq adapter, contract generation and lifecycle, local CLRS review/evaluation/push, economy, alert, statistics, accessibility, Kaplay presentation, hardened messaging, and idempotent concurrency.
- Preserved the current academic model exactly: Functionality, Robustness, and Design only; BROKER.95 neither evaluates Efficiency nor uses Big O as a scoring dimension, and it never embeds a second source-code editor.

- Completed the BROKER.95 concurrency and idempotency block with a reusable operation coordinator that deduplicates equivalent in-flight work, replays bounded successful results, removes failed attempts so they can be retried, and rejects reuse of one idempotency key with a different intent.
- Added independent exclusive lanes for contract selection/cycle commands, economy mutations, conversation, review, evaluation, and definitive push; operations sharing a resource now execute in invocation order while unrelated resources remain concurrent.
- Propagated the typed Webview request ID through the controller into contract and economy services, and extended contract generation, free conversation, review, evaluation, and push to coordinate the complete expensive operation before LLM calls, deterministic tests, or persistence rather than only serializing the final write.
- Made repeated successful intents state-idempotent: one contract is generated, one countermeasure is charged, one conversation turn is stored, one review/evaluation is computed, and one push is settled and paid even when equivalent calls arrive simultaneously or retry after completion during the Extension Host lifetime.
- Added canonical SHA-256 request fingerprints so collision checks retain no raw conversation or intent content, plus bounded result retention and structured Spanish conflict errors; persistent game and conversation revisions remain the final atomicity barrier.
- Added focused single-flight, lane isolation, retry, eviction, fingerprint privacy, key-collision, controller-correlation, contract, economy, conversation, review, evaluation, and no-double-payment regressions without adding dependencies.

- Completed the BROKER.95 Webview hardening block with a mode-specific deny-by-default CSP that disables Webview network connections, base URLs, frames, workers, objects, media, manifests, form navigation, and inline script attributes while preserving only packaged scripts, fonts, styles, images, and the narrowly required dynamic style attributes.
- Explicitly disabled command URIs and port mappings for the BROKER.95 panel, retained a single packaged-assets resource root, and added a no-referrer policy without moving LLM, persistence, filesystem, execution, or game authority out of the Extension Host.
- Added a Host-side request firewall after strict protocol decoding: request IDs are replay-protected with bounded memory, concurrent work is capped before it can grow the serialized operation queue, request frequency is limited in a sliding window, and every guard is reset with its panel lifecycle.
- Gave each Webview runtime a cryptographically generated client namespace for correlated request IDs, preventing valid identifiers from colliding across reloads while keeping every payload subject to the existing typed codec.
- Added focused CSP, Webview-capability, replay, backpressure, rate-limit, bounded-memory, lifecycle-reset, and client-correlation regressions; all rejections remain structured, recoverable, user-facing in Spanish, and developer-logged without exposing credentials.

- Completed the BROKER.95 accessibility and performance block with a keyboard-visible skip link, semantic tab/panel relationships, polite operation announcements, assertive failure/game-over announcements, an accessible alert progress value, and text alternatives independent from Kaplay or color.
- Added semantic progress values to risk distribution, technical profile, and specialty coverage; clarified repeated countermeasure controls with unique names and descriptions; disabled every submission path while its Host operation is busy; and added high-contrast, forced-colors, coarse-pointer, and comprehensive reduced-motion styles.
- Made the terminal preserve a reader's manual scroll position during streamed responses, exposed an explicit jump-to-latest control, kept its command and output busy states synchronized, and memoized immutable historical entries rather than rendering the entire bounded log for every CIPHER delta.
- Preserved frozen terminal-entry and CIPHER-signal identities across unrelated view updates and suppressed no-op panel selections, reducing React work without weakening the Webview store's immutability or making it authoritative.
- Paused the Kaplay loop when its scene leaves the viewport as well as when the Webview is hidden, removed repeated visual writes while reduced motion is active, added an accessible lazy-loading fallback, and removed the blocked Google Fonts request so all Webview typography uses local VS Code/system fonts.
- Added focused accessibility, visibility-lifecycle, immutable-identity, reduced-motion, and production-build regressions without adding dependencies.

- Completed the BROKER.95 panels block with an accessible tab model, visible selection state, contextual badges, and cyclic Arrow Left/Right plus Home/End keyboard navigation while keeping every panel as a projection of Host-owned state.
- Expanded the Contracts panel into an operational dossier that separates the active contract, pending inbox, and bounded recent outcomes, including risk, category, client, requirements, potential payment, and actual payout without exposing private test cases or evaluation details.
- Completed the local-data section in Settings with a deliberate two-step category-history cleanup and an Extension Host action that reveals the profile-level BROKER.95 data directory; the Webview still has no direct filesystem or persistence access.
- Added a deterministic category-history cleanup transition that preserves money, alert, contracts, statistics, and technical profile while retaining only the minimum lifecycle anchors required by pending and active contracts.
- Added focused domain, controller, bridge, panel-navigation, and production-build regressions for panel actions, protocol correlation, keyboard order, configuration indicators, and safe contract continuation after history cleanup.

- Completed the BROKER.95 CIPHER scene block with reactive expressions for offline, idle, attentive, working, successful, warning, and critical states, derived exclusively from the non-authoritative Webview projection.
- Added bounded transient CIPHER signals for accepted contracts, completed responses, successful deliveries, failed deliveries, Host errors, and game over; signals expire inside the visual adapter and never mutate contracts, alert, money, persistence, or LLM state.
- Expanded the local Kaplay composition with state-aware monitor color, discrete expression cycles, a CRT sweep, a status LED, alert-sensitive rain, and stable visual priority so urgent or critical states cannot be hidden by a positive cue.
- Preserved reduced-motion behavior, hidden-Webview pausing, late-load cancellation, structured asset failures, idempotent teardown, local-only assets, and accessible status outside the decorative canvas; added focused scene and Webview-signal regressions.
- Made the versioned public game-state projection idempotently decodable, so completed and failed contracts can cross the typed Host/Webview boundary repeatedly without exposing their private evaluation or being rejected during the Webview's defensive validation pass.

- Completed the BROKER.95 free-conversation block: `ai <message>` now reaches CIPHER through the neutral LLM port, streams its Spanish diegetic response, and remains independent from review and push of the active CLRS document.
- Added a compact, immutable Host-built conversation context with current game progress, alert, active contract, latest outcome, adaptive CIPHER tone, and explicit Host authority boundaries; source code, private test cases, metadata, credentials, and mutation capabilities never cross into the chat request.
- Connected the existing bounded profile history to free conversation transactionally: only validated user/CIPHER pairs are persisted, provider failures leave no orphan messages, and old turns continue to be evicted as complete pairs.
- Added a JSON-aware stream decoder so the terminal displays only CIPHER's `message` text instead of provider protocol fragments, including escaped quotes, newlines, and split Unicode escapes.
- Closing the BROKER.95 Webview now aborts an active free-conversation request, while request IDs, stream IDs, and busy/idle status remain correlated through the typed Host/Webview protocol.

- Completed the BROKER.95 statistics block with a versioned, deeply immutable Host-derived view for accumulated outcomes, success rate, earnings, current balance, alert, risk distribution, specialties, and technical profile.
- Added all 12 canonical algorithmic families to the statistics view from the beginning, including zero-valued specialties and a verifiable coverage percentage based on categories completed at least once rather than an arbitrary contract multiplier.
- Expanded the independent Statistics panel with six summary metrics, completed/failed risk bars, the three unweighted academic profile dimensions with sample counts, and a responsive specialty dashboard; Efficiency remains absent from the model and interface.
- Added final-statistics behavior for game over: entering or restoring a terminated run now opens the accumulated dossier automatically while preserving historical statistics and showing the lost current balance separately from total earnings.

- Completed the deterministic BROKER.95 economy and alert flow with the four specified countermeasures: trace scrubbing, infrastructure change, identity burn, and investigator bribery.
- Added an authoritative Host economy service that serializes and persists purchases, charges their full price immediately, clamps alert reduction at zero, and rejects insufficient funds, zero-alert purchases, invalid rules, and purchases after game over without mutating the game.
- Added a public derived economy snapshot with canonical prices, effects, affordability, availability, and safe blocking reasons; the Webview can submit only a countermeasure ID and cannot authoritatively set money, alert, discounts, or game status.
- Added a responsive Economy panel with balance and alert summaries, purchase controls, unavailable-state explanations, game-over presentation, correlated terminal receipts, and focused domain, protocol, controller, Webview, and composition regressions.

- Implemented `ai -push` as the definitive BROKER.95 submission flow over one fixed CLRS snapshot: deterministic tests, static evidence, validated CIPHER scoring, Host aggregation, and settlement now execute through the existing Extension Host boundaries.
- Added an atomic push service that rechecks the active document inside the settlement transaction and requires the exact game revision observed by the evaluation; changed documents, stale sessions, provider failures, and invalid results leave the contract, balance, profile, and statistics untouched.
- Reused the deterministic settlement rules to calculate payout, close the contract as `completed` or `failed`, update balance, technical profile, category history, and statistics exactly once, preventing a repeated push from paying twice.
- Added a definitive terminal report with test totals, active dimension weights, all scored subcriteria, final score, payout percentage, received payment, current balance, CIPHER summary, and bounded findings without exposing private inputs, expected outputs, local document identity, or source hashes.
- Added a capture-aware evaluation entry point so `ai -push` evaluates the document version already fixed by the Host without reading the editor a second time before analysis.
- Added regressions for successful and rejected settlements, exact payout bands, duplicate delivery, document changes, revision conflicts, provider failures, private-oracle isolation, command correlation, immutable failure paths, and Extension Host composition.

- Added the BROKER.95 scoring rubric for all 12 academic subcriteria with their official base points, internal dimension proportions, risk-selected dimensions, and Host-calculated aggregate/final scores.
- Added deterministic scoring anchors for requirement coverage plus normal, boundary, and invalid test outcomes, with explicit confidence; structural and control-flow metrics remain `signals-only` and cannot become automatic penalties.
- Added a strict CIPHER evaluation response containing only a summary, every active criterion exactly once, an integer score from 0 to 100 with evidence and rationale, and bounded actionable findings.
- Kept scoring authority split deliberately: CIPHER chooses justified subcriterion scores, while the Host rejects missing, duplicate, inactive, injected, or malformed scores and independently calculates dimension and final scores.
- Added a Host-only final-evaluation service over one exact CLRS snapshot, deterministic tests, static evidence, compact private-safe context, and the provider-neutral LLM port; this block does not calculate payout, settle the contract, or mutate persistent state.
- Added regressions for the official weighting arithmetic, anchor confidence, response completeness, inactive dimensions, aggregate-field injection, privacy, unavailable CIPHER, shared-snapshot integrity, immutable state, and Extension Host composition.

- Implemented `ai -review` as a repeatable, non-definitive BROKER.95 tutoring flow over the active CLRS document: one exact snapshot now feeds parser diagnostics, deterministic contract tests, static evidence, and CIPHER without editing the source or mutating the game.
- Added a strict versioned review response with readiness, bounded actionable findings, active risk criteria, and next steps; unknown fields, scores, inactive criteria, and malformed findings are rejected before presentation.
- Added compact LLM review context that omits local document identity, test inputs, expected answers, payment authority, alert authority, Efficiency, and Big O while preserving actual test outcomes and objective structural evidence needed for feedback.
- Presented validated reviews through the existing CIPHER terminal stream with Spanish tutor-oriented formatting, busy/idle serialization, exact request correlation, and no review data added to persistent game state or the public Webview snapshot.
- Added regressions for shared-snapshot integrity, privacy, unavailable CIPHER, missing active contracts, strict response validation, deterministic-state immutability, controller routing, and Extension Host composition.

- Added versioned, immutable BROKER.95 static evidence derived from the exact shared CLRS document snapshot, without re-parsing the same document version or exposing its URI, source code, AST, or semantic objects.
- Added per-function and global structural metrics for cyclomatic complexity, control nesting, statements, decisions, logical condition connectors, loops, assignments, calls, input/output, indexed accesses, divisions, symbols, and unused declarations.
- Added a deterministic user/builtin call graph with call-site counts, arity observations, entry-point reachability, unused-function detection, and direct or mutual recursive components.
- Added objective findings for unused variables, parameters, functions, and unreachable statements while keeping metric thresholds and criterion hints as contextual evidence rather than automatic penalties or scores.
- Added input-validation candidates plus division, bounds, and loop sites with explicit `candidate-only` or `not-analyzed` proof states, preventing absent proof from being misreported as a defect.
- Added static-evidence composition and regressions for snapshot reuse, malformed source, call reachability, recursion, privacy, immutability, and the complete separation from game state and scoring.

- Added a shared BROKER.95 comparison domain for exact and normalized text, ordered or unordered lines, finite numbers, absolute tolerances, structural JSON, ordered or multiset arrays, booleans, containment, and restricted safe regular expressions.
- Moved expected-output validation to contract ingestion, so incompatible numeric, tolerance, JSON, array, boolean, containment, or regex oracles from CIPHER are rejected before persistence or local execution.
- Added explicit expected-value formats to CIPHER's deterministic contract-generation schema while keeping the Host authoritative over accepted comparison modes and limits.
- Corrected structural edge cases including valid JSON `null`, object-key order, duplicate preservation in unordered collections, CRLF normalization, inclusive tolerance boundaries, and numeric equivalence between `-0` and `0`.
- Added positive, negative, malformed-oracle, regex-safety, and pre-persistence regression coverage for the complete comparison catalog.

- Added the deterministic BROKER.95 CLRS test executor: the Host runs each declarative contract case against one exact active-document capture in a temporary local Node process with bounded stdin, output, per-case timeout, and total execution budget.
- Added deterministic comparators for exact text, whitespace, lines, numbers, numeric tolerances, JSON, ordered/unordered arrays, booleans, containment, and restricted linear-safe regular expressions; result data remains Host-only and excludes test inputs and expected answers.
- Added a non-interactive CLRS runtime mode used only by the executor, so automated `leer` cases consume stdin without emitting the interactive prompt; normal editor/runtime execution is unchanged.
- Kept test execution independent from contract settlement, persistence, the Webview, and CIPHER: it neither mutates the game nor exposes source, private cases, expected outputs, or results through the public protocol.

- Added a Host-only immutable capture of the active CLRS document for future BROKER.95 reviews and final pushes, preserving the exact editor version, source hash, source, language diagnostics, and deterministic static facts through the shared document-analysis service.
- Added a CIPHER-safe document projection that deliberately omits the VS Code URI, local document identity, and Host capture timestamp; the Webview still receives no source code or Host-only capture data.
- Kept document capture independent from contracts and editor writes: it neither saves nor changes the source and allows incomplete CLRS syntax so a future review can explain how to correct it.
- Added capture regressions for active-language validation, source limits, shared analysis reuse, immutable snapshots, sanitized LLM context, and VS Code editor adaptation.

- Added the deterministic BROKER.95 contract cycle to the simulated `ai` terminal: request, list, inspect, accept, delete, purge, and status commands now operate through the persisted game session.
- Added serialized terminal operations, busy/idle feedback, bounded Host-generated terminal entries, and public Spanish responses for the contract lifecycle while preserving English implementation diagnostics.
- Kept proposed test cases, internal metadata, detailed evaluations, and provider data out of terminal output and the Webview; `ai -review`, `ai -push`, and free CIPHER chat remain explicitly reserved for later blocks.
- Added contract-cycle regressions for generation, risk acceptance, alert changes, deletion, purge, unsupported future operations, and Host-only test-case secrecy.

- Added declarative BROKER.95 test cases proposed by CIPHER, with a strict bounded schema for ID, kind, linked requirements, standard input, expected output, comparison, and timeout.
- Added Host validation for test-count and data-size limits, unique case and requirement IDs, known requirement references, whitelisted comparisons, bounded timeouts, and rejection of executable fields or an Efficiency dimension.
- Persisted validated test cases only in the Host contract model and added a public-game-state projection that removes test cases, internal metadata, and detailed evaluation data before a state reaches the BROKER.95 Webview.
- Added regressions for normal, boundary, and invalid-input cases; malformed fields; comparison and timeout limits; requirement references; immutable persistence; and protocol secrecy.

- Added deterministic BROKER.95 contract generation: the Host selects risk, category, family, client policy, final ID, and exact payment potential before asking CIPHER only for narrative content.
- Added strict contract-draft validation with bounded title, description, client, and requirement fields; LLM attempts to inject identity, risk, payment, state, evaluation, or an Efficiency dimension are rejected before persistence.
- Added a transactional contract-generation service that persists only a validated draft through the existing game session and leaves the game unchanged when CIPHER is unavailable or returns an invalid response.
- Added focused contract-generation regressions for Host authority, anonymous high-risk clients, prompt boundaries, deterministic payment selection, invalid proposals, and unavailable CIPHER.

- Began the modular BROKER.95 foundation with an immutable deterministic game state, contract lifecycle, risk, alert, payment, statistics, technical-profile, and category-history rules based exclusively on Functionality, Robustness, and Design.
- Added the canonical catalog of 115 algorithmic categories and 12 families, with deterministic difficulty filtering and history-aware category selection.
- Added a strict parser for the simulated `ai` terminal command set, including canonical risks and IDs, arity validation, source locations, and explicit LLM/document requirements.
- Added a versioned and direction-specific Host/Webview protocol whose strict envelopes prevent the Webview from authoritatively supplying game state or public configuration from carrying API credentials.
- Added one persistent BROKER.95 game per VS Code profile through `ExtensionContext.globalState`, with versioned snapshots, explicit legacy migration, optimistic revisions, serialized durable transactions, bounded corrupt-state quarantine, and non-destructive handling of future versions.
- Added regression coverage for persistence restoration, migration, recovery, storage failures, concurrent transitions, stale revisions, and Extension Host composition.
- Added versioned, profile-global BROKER.95 settings with an intentionally empty default model, explicit legacy migration, non-destructive future-version handling, and safe recovery metadata that never copies values from a corrupt snapshot.
- Stored the BROKER.95 API key exclusively through VS Code `SecretStorage`; public settings, protocol events, initialization results, logs, global storage, and the exported extension surface expose only `hasApiKey`.
- Added deterministic local CIPHER availability for missing-model, missing-key, and ready states, plus an internal-only resolver for the future LLM adapter.
- Added regression coverage for model persistence, secure credential creation/deletion, secret-storage failures, public event safety, corrupt legacy credentials, configuration migration, and Extension Host composition.
- Added a versioned, profile-global BROKER.95 conversation history bounded to 48 complete player/CIPHER turns, 131,072 total characters, and 65,536 characters per message.
- Made retention deterministic and pair-atomic: the oldest complete turns are removed first, failed answers never leave orphan player messages, and clearing history preserves monotonic turn IDs.
- Kept system/developer prompts outside persistent history and exposed only a content-free summary through the public extension surface; full turns remain private to the future Host/LLM coordinator.
- Added strict history serialization, legacy migration, bounded-retention rewrites, non-destructive future-version handling, metadata-only corrupt-state quarantine, serialized concurrent writes, and regression coverage for every persistence boundary.
- Added the contributed `Jugar BROKER.95` command and CLRS editor-title button with the VS Code `game` icon, opening one reusable global game panel beside the editor.
- Composed a dedicated BROKER.95 Host adapter, command controller, and lifecycle registration without coupling the panel to an active CLRS document or reusing the flow-diagram Webview.
- Added a minimal CSP-protected bootstrap shell that performs the canonical typed protocol handshake and receives only the persisted deterministic game snapshot, public settings, and local CIPHER availability after every Host service is ready.
- Added safe live forwarding for deterministic game/configuration changes, correlated recoverable protocol errors, idempotent panel disposal, and regression coverage for singleton reuse and Extension Host composition.
- Replaced the provisional BROKER.95 bootstrap with a dedicated React Webview mode in the shared Vite build, preserving the reusable singleton panel and the canonical typed Host/Webview protocol.
- Added a non-authoritative Webview bridge and immutable view store with strict message decoding, correlated requests, bounded terminal rendering, stream assembly, reconnection-safe snapshots, and no access to VS Code capabilities outside the Extension Host.
- Added the first responsive BROKER.95 interface: game header, money and alert indicators, CIPHER connection state, simulated `ai` terminal, active-contract view, deterministic statistics, and minimum model/API-key settings without an embedded source editor.
- Connected public model updates and secure API-key creation/deletion to the existing Host configuration service; credentials remain ephemeral in the form and are never echoed into protocol state, logs, persistence, or rendered settings.
- Hardened the shared Webview document with an explicit content-security policy and declarative mode metadata, and added keyboard, screen-reader, small-screen, and reduced-motion behavior to the BROKER.95 shell.
- Isolated the diagram composition behind its own lazy Webview root, so opening BROKER.95 does not initialize or eagerly load Mermaid and the flow-diagram services.
- Added focused bridge, store, terminal-retention, settings-secrecy, and Webview composition regressions.
- Added locally bundled Kaplay 3001.0.19 and the supplied BROKER.95 room, rain, and nine-expression CIPHER artwork; no visual resource is fetched from the network at runtime.
- Added an isolated Kaplay scene adapter that owns only visual state: room composition, cropped window rain, monitor glow, discrete CIPHER expressions, hidden-panel pausing, reduced-motion behavior, and idempotent teardown.
- Derived CIPHER expressions from the existing non-authoritative Webview state while keeping contracts, money, alert, commands, persistence, and all game decisions outside Kaplay.
- Added a React canvas boundary with an accessible adjacent status, a safe Spanish fallback when the visual engine fails, English implementation-only logging, and a CSP allowance limited to local Webview asset loading.
- Added Kaplay regressions for visual-state priority, local asset inclusion, nine-frame loading, animation control, late-mount cancellation, visibility pausing, and singleton cleanup.
- Added a provider-neutral, versioned BROKER.95 LLM port for contract generation, submission review, final evaluation, conversation, and connection testing without coupling the domain to Groq, HTTP, or SSE.
- Added immutable request/result models that keep API credentials outside the port boundary, carry only bounded JSON-safe context and conversation history, and normalize provider-independent response metadata and token usage.
- Added strict response validation for critical JSON, chat, and connection outputs, including size/depth limits, exact chat and connection schemas, unsafe-key rejection, and structured Spanish-facing/English-technical errors.
- Added shared cancellation and ordered streaming deltas for review and chat while preserving a single validated final result, plus focused regressions for all five operations and malformed or aborted exchanges.
- Added the initial Groq adapter inside the Extension Host, using the configured model and API key only through the existing private configuration service; neither the Webview nor persistent game state receives provider credentials.
- Added JSON-object chat completions for contracts, reviews, evaluations, and CIPHER conversation, a lightweight model retrieval connection check, bounded request timeouts, external cancellation, sanitized English technical logging, and Spanish public error surfaces.
- Added a standalone SSE reader that safely handles fragmented and multiline events, bounded payloads, `[DONE]`, and cancellation; review and conversation can now stream ordered deltas while the final structured result remains validated by the neutral port.
- Added canonical CIPHER availability states for missing model/API key, offline connection, exhausted quota, authentication failure, unavailable model, timeout, provider failure, and invalid provider responses.
- Added a non-persistent availability service that resets after a configuration change, publishes only safe status data to the Webview, and turns provider failures into distinct Spanish recovery messages while retaining their technical cause for Host diagnostics.
- Blocked `ai -new`, `ai -review`, `ai -push`, and free CIPHER chat before any future LLM/game action when CIPHER is unavailable; in particular, a blocked push cannot mutate the active contract or persistent game state.

## [1.3.9] - 2026-08-08

- Added a soundness firewall for complexity results: dead code after `retornar` no longer contributes recursive calls, recurrence solutions require a reachable base case and a well-founded guarded measure, and fixed-size best-case analysis no longer confuses the base case with an asymptotic scenario.
- Added a shared control-flow graph, SSA states, phi alternatives, path constraints, relational contexts, and loop back-edges for complexity, iteration, and recurrence analysis.
- Added normalized affine algebra and a shared complexity domain that preserve cancellation, eventual sign, multivariate differences, conservative bound kinds, and the correct growth hierarchy between iterated logarithms, logarithms, and polynomials.
- Added trajectory-based loop transitions, symbolic poststates, and symbolic summation of per-iteration work, allowing later phases to consume the real final state of additive and geometric progressions.
- Added scenario-aware recurrence termination proofs, fixed-size best/worst recurrence solving, reachable-boundary validation, and size-change reasoning for mutually recursive SCCs whose composed cycle decreases even when an individual edge is neutral.
- Added parametric interprocedural summaries that classify a user function once over its formal measures and instantiate only the free variables used by the resulting asymptotic order.
- Prevented missing, extra, or unclassifiable arguments from poisoning a caller when the corresponding parameter is irrelevant to the propagated order; relevant missing arguments still produce `CLRS_ASYMPTOTIC_CALL_ARGUMENT_MISSING`.
- Added semantic summary caching independent from ephemeral caller IDs while retaining independent formal-to-actual bindings and source provenance for every call site.
- Extended asymptotic composition through direct recursion and mutual SCC results, including nested iterated logarithms such as `O(log log n)` applied to `LOG2(m)`, which now becomes `O(log log log m)`.
- Preserved upper/lower-bound metadata, asymptotic conditions, and proof evidence across interprocedural composition instead of accidentally strengthening a conservative result into a tight one.
- Extended interprocedural provenance with required parameters, ignored parameters, irrelevant missing arguments, free order variables, and the concrete asymptotic replacements used by each transfer.
- Added executable complexity coverage per selected function and per best/worst scenario. `PRINCIPAL` is selected by default when present, while every function remains independently queryable.
- Replaced metadata-only coverage accounting with verified observations from the CLRS corpus. Expected causes, unexpected causes, declared resolutions, notation, and outcomes are checked for every executable case.
- Corrected the catalog metrics so a cause declared resolved remains pending when it is still observed in another scenario; the current matrix contains 26 executable cases, 17 characterized catalog causes, 4 verified resolutions, 13 unresolved characterized causes, and 30 pending causes.
- Added explicit lower-bound coverage results and prevented unknown or unqualified proof scopes from being presented as exact complexity.
- Added a proof-verification section to the complexity webview with confidence, bound scope, conditions, and supporting evidence for each best/worst conclusion.
- Improved interprocedural report rendering so irrelevant missing parameters are informational rather than errors and propagated order replacements are visible in the nested trace.
- Fixed KaTeX generation for iterated logarithms: `log log n` is now emitted as correctly nested logarithms instead of `log(log) n`.
- Expanded regression coverage for dead recursion, recurrence soundness, CFG/SSA propagation, relational loops, trajectory summation, parameter-selective interprocedural calls, semantic-cache reuse, nested logarithm composition, executable coverage verification, and honest result presentation.
- Updated the README, package manifests, built webview, and release metadata for version 1.3.9.

## [1.3.8] - 2026-08-07

- Added immutable interprocedural provenance for user-function cost resolution, preserving each caller/callee link, formal-to-actual parameter binding, instantiated cost expression, reuse from cache, and the resulting asymptotic order or structured cause.
- Exposed queryable provenance traces without changing the historical serialized cost-report contract, including unresolved calls with their missing arguments and recursive resolution strategy.
- Added a collapsible complexity-report section that visualizes nested user-function propagation, symbolic substitutions, and source navigation only when a function actually delegates cost to another user function.
- Added generalized power-reduction recurrences for direct parameter measures of the form `T(n^r)`, with `0 < r < 1`, including standard roots and explicit constant powers.
- Solved verified constant-branch power recurrences through the `m = log n` transformation: `T(√n)` now produces `O(log log n)`, while repeated `T(√n)` branches produce the corresponding logarithmic power.
- Preserved immutable power-reduction characteristics and proof evidence, and made iterated-logarithmic orders compose safely through user-function arguments such as `RAIZ_RECURSIVA(m)`.
- Marked the executable square-root recurrence as resolved while retaining unsupported interval measures, variable coefficients, mixed reductions, and non-equivalent arguments as structured unknowns.
- Added conservative asymptotic summation families for unit-step, constant-lower-bound ranges with a linear upper measure. Harmonic, polynomial, logarithmic, and explicit geometric summands now retain a demonstrated order without expanding the visible symbolic sum.
- Resolved the executable harmonic corpus scenario as `O(n log n)` and made its bound index an internal asymptotic fact, so the report no longer exposes the local `i != 0` condition as a caller assumption.
- Kept singular zero-start sums, self-dependent bounds, non-unit steps, and unsupported special factors unresolved rather than extrapolating an asymptotic closure.
- Added a conservative nonlinear-loop recognizer for monotonic polynomial guards such as `i ^ k < n` and `i * i < n`. With a known non-negative initial value and a direct positive additive update, it derives the corresponding root bound.
- Added a verified power-progression recognizer for `i = i ^ k` with exponent `k > 1`, an initial value greater than one, and a fixed upper guard. These loops now retain their iterated-logarithmic `O(log log n)` order.
- Preserved nonlinear assumptions, transition evidence, progression metadata, and loop invariants in the existing non-enumerable iteration model; unproven starts, altered control variables, or unsupported nonlinear forms remain deliberately unresolved.
- Updated the executable coverage corpus and regressions for square-root guards, repeated multiplication spelling, and power updates, without widening unsupported `O(?)` results.
- Added a bounded relational loop domain for interval-halving loops. It recognizes the canonical binary-search shape `p <= r`, `q = PISO((p + r) / 2)`, and opposite endpoint updates that discard the midpoint.
- Preserved the relational measure, midpoint, branch offsets, invariant proof, assumptions, and termination evidence on the iteration model; valid binary-search intervals now produce `O(log n)`.
- Kept the recognition deliberately conservative: a branch that can retain its midpoint or an unsupported control-flow shape remains unresolved instead of being classified as logarithmic.
- Marked the binary-search corpus case as resolved; the coverage matrix now reports 3 resolved causes and 9 characterized-but-unresolved causes.
- Preserved the lexical binding of non-zero loop indices when a dependent nested cost cannot yet be closed algebraically, preventing an unsafe global substitution from understating the complexity.
- Extended degree-two symbolic summations to constant lower bounds by translating their bound index, while retaining unclosed expressions as explicit bound summations.
- Expanded the executable complexity corpus from 15 to 22 scenarios, adding harmonic sums, nonlinear guards and updates, binary-search intervals, Euclidean reduction, nonlinear recurrences, and mixed variable recurrences with their current structured causes and intended resolution blocks.
- Updated the README, package manifests, built webview, and release metadata for version 1.3.8.

## [1.3.7] - 2026-08-07

- Added an immutable result-presentation model that preserves the historical Big O fields while communicating tight orders as `Θ`, upper bounds as `O`, lower bounds as `Ω`, and unsupported results as `No determinado`.
- Replaced ambiguous confidence text in the complexity webview with explicit conclusion cards for tight, conditional, conservative structural, upper-bound, lower-bound, unqualified, and unknown results.
- Kept every conditioned conclusion visibly qualified and retained its required assumptions, while unknown results continue to expose their structured causes instead of presenting `O(?)` as a valid formula.
- Added an advanced recurrence solver for variable branching over constant decrements, including generalized factorial products such as `n T(n - 2) = O(n^0.25 (n!)^0.5)`.
- Added quasi-polynomial recurrence orders for divisive variable branching such as `n T(n / 2) = O(n^(0.5 log_2 n + 0.5))`, including safe composition through polynomial arguments of user-function calls and KaTeX report formatting.
- Added conservative upper bounds for mixed additive and divisive reductions; `T(n) = T(n - 1) + T(n / 2)` is now reported as a demonstrated `O(2^n)` upper bound instead of `O(?)`.
- Preserved recurrence method, characteristic, tightness, and proof evidence in the analysis model and complexity report; the webview now distinguishes tight solutions from conservative recurrence bounds.
- Updated the executable complexity matrix to mark mixed recurrence reduction as resolved and added regression coverage that rejects unsound factorial closure when the branching factor depends on a different input measure.
- Added conditional asymptotic algebra: logarithms, quotients, inverse powers, roots, and factorials now retain a demonstrated order together with the eventual domain conditions it needs, instead of collapsing a supported result into `O(?)`.
- Added immutable, canonical asymptotic-condition models with explicit discharge through constants, standard-library structural facts, symbolic substitutions, and caller-provided assumptions.
- Extended the complexity report and its webview with a distinct conditional status and an in-place list of asymptotic conditions, while keeping unresolved causes exclusive to genuinely unknown analyses.
- Added support for inverse polynomial and logarithmic powers when no special factor must be inverted, preserving their non-zero-base condition in the result.
- Added characterization coverage for conditional orders, explicit condition discharge, quotient and inverse-power algebra, and report presentation.
- Added symbolic summations to the cost algebra, including immutable bounds, a bound index, formatting, KaTeX rendering, canonical substitution without index capture, and safe polynomial closures up to degree two.
- Applied symbolic summation to tight, unit-step ascending loops beginning at zero; triangular nested loops now retain a closed polynomial cost instead of multiplying an outer count by a free inner index.
- Preserved the former product-based loop cost whenever a summation cannot be safely closed, preventing a loss of existing asymptotic results.
- Added immutable loop-transition and invariant models that preserve the control variable, guard, initial value, bound, update, path coverage, and proof evidence used by termination analysis.
- Attached loop transitions and invariant proofs to iteration and termination models without changing the historical serialized cost report.
- Proved terminating equality loops such as `mientras i != LONG(A)` when a unit integral transition advances toward the target; non-integral or potentially overshooting cases remain conservative.
- Added conservative semantic summaries for user functions: complete, side-effect-free return paths now instantiate with real abstract arguments across direct and nested calls.
- Propagated safe user-function return summaries into iteration and recurrence extraction, resolving supported updates such as `i = MITAD(i)` to their symbolic form without treating recursive, mutable, incomplete, or effectful functions as transparent.
- Extended the complexity coverage matrix to distinguish a catalog cause that has been resolved from causes still reproduced by unresolved scenarios.
- Added regression coverage for direct and nested summaries, parameter mutation, and dependencies whose observable effects keep an outer summary opaque.
- Added a shared abstract domain for complexity analysis: immutable symbolic values now carry safe intervals, sign, integrality, structural-size facts, and path constraints.
- Propagated abstract path facts through conditional branches, loop bodies, and recurrence-input extraction; impossible branches are skipped without changing the historical cost-report contract.
- Recognized standard-library symbolic effects such as `LONG`, rounding, absolute value, extrema, roots, logarithms, exponentials, and bounded functions in the shared domain.
- Added characterization tests for structural measures, branch refinement, conservative range joins, impossible loops, and unreachable recursive calls.
- Added a verified complexity-coverage matrix that distinguishes exact results, conservative upper bounds, conditional termination, proven non-termination, semantic errors, and unresolved analyses.
- Added a baseline of 15 executable CLRS scenarios and catalog metrics that now report 10 characterized causes, 2 resolved causes, and 29 pending `O(?)` causes, so future analyzer blocks can demonstrate measurable coverage gains.
- Updated the README, package manifests, built webview, and release metadata for version 1.3.7.

## [1.3.6] - 2026-08-07

- Rejected duplicate user-function declarations through the semantic analyzer, with a Spanish diagnostic and the precise location of the repeated identifier.
- Replaced the flowchart webview's timing-dependent initial source delivery with a readiness handshake, so the first opening renders the current document without requiring an edit or save.
- Restored inline local-cost decorations for `si`, `sino si`, `sino`, `mientras`, and ascending or descending `para` blocks, while keeping function-level Big O decorations disabled.
- Updated the README and package manifests for version 1.3.6.

## [1.3.5] - 2026-08-04

- Made the `Ver análisis de complejidad` CodeLens follow the same show/hide state as the algorithmic-cost decorations.
- Added a version-aware algorithmic-complexity report webview backed by the shared document-analysis snapshot, without duplicating frontend, semantic, or cost analysis.
- Added per-function selection, source navigation, collapsible best/worst-case sections, known/partial/unknown status, confidence, assumptions, evidence, and structured unresolved causes.
- Added a dedicated cost-expression LaTeX formatter and KaTeX rendering for original, algebraically simplified, and asymptotic formulas.
- Added an explanatory three-stage simplification trail and a compact, source-navigable local call graph when direct calls provide useful context.
- Added an editor-title action for the complexity report immediately after the local-cost toggle.
- Replaced expression-bearing CodeLens entries with `Ver análisis de complejidad` links on function declarations.
- Removed inline Big O decorations from functions and control blocks while preserving optional per-instruction local costs.
- Added structured loop-termination analysis with guaranteed, possible, non-terminating, and unknown states, including source-linked evidence and ranking functions.
- Added immutable path summaries for continuing, returning, and unknown paths, exposed through the existing non-enumerable iteration-analysis model.
- Evaluated constant Boolean, logical, and numeric comparison conditions to remove infeasible branches before composing loop updates.
- Recognized initially false loops as zero iterations, always-true loops without exits as non-terminating, and loops whose every path returns as constant upper bounds.
- Combined early-return paths with continuing paths that decrease a ranking function, preserving a finite worst-case bound when termination remains guaranteed.
- Applied early-exit analysis to both `mientras` and `para` loops and added a structured cause for conditionally terminating infinite loops.
- Added a canonical symbolic environment with immutable bindings, transitive dependency metadata, branch joins, and queryable snapshots captured before every analyzed loop.
- Preserved bindings after conditionals when every path produces an algebraically equivalent value, while invalidating genuinely ambiguous branch state.
- Added path-sensitive symbolic execution for loop bodies, including sequential assignments, recalculated temporaries, and correlated conditional alternatives.
- Composed multiple additive, multiplicative, and affine updates within one iteration, classifying affine growth as logarithmic when its fixed-point domain is safe.
- Analyzed loops whose two condition endpoints move by reducing their combined updates to a relative-distance progression.
- Added explicit upper-bound metadata when branch-dependent progress rates differ, plus structured causes for incomplete, conflicting, or excessively numerous update paths.
- Added an executable catalog for every current `O(?)` cause, classified by analysis phase, limitation category, and recovery strategy.
- Added a characterization corpus for unresolved iteration, symbolic-value, call-graph, and recurrence cases, including the analysis block expected to resolve each case later.
- Added non-enumerable unknown-complexity models with source locations, affected scenario, and causal links between primary analysis failures and derived `O(?)` results.
- Added immutable `ScenarioCost` values carrying best- and worst-case expressions, simplified forms, assumptions, evidence, and confidence levels.
- Added minimum expressions to the cost algebra, conservative simplification, formatting, and asymptotic classification, including an explicit result for incomparable size measures.
- Propagated scenario costs through instructions, sequences, functions, conditional branches, implicit fallthrough paths, and analyzed loops.
- Added queryable best/worst asymptotic models and non-enumerable `bestBigO` and `worstBigO` node metadata while preserving the historical `bigO` field as worst-case output.
- Added immutable, queryable cost summaries for user functions, with formal parameters and independent best- and worst-case expressions.
- Added simultaneous parameter substitution that prevents binding capture, preserves recurrence metadata, accepts JavaScript-style extra arguments, and reports missing or invalid parameters as structured `O(?)` causes.
- Propagated actual cost arguments through nested user-function calls, including structural measures such as `LONG(A)` and algebraic inputs such as `m^2`.
- Composed solved recursive orders with their actual call measures, including polynomial, logarithmic, exponential, factorial, and interval-based recurrence results.
- Enabled best-case propagation through user functions without reusing worst-case summaries.
- Added conservative fallbacks for unsupported special-order composition and unresolved recursive summaries while retaining the detailed recurrence cause.
- Added an immutable user-function call graph with source-linked edges, Tarjan strongly connected components, dependency-first evaluation order, and query APIs for incoming and outgoing calls.
- Added non-enumerable SCC metadata to function cost nodes and a queryable call-graph model without changing historical JSON reports.
- Added compatible-measure inference across mutually recursive functions, including different parameter names and interval candidates.
- Resolved uniform mutual recursion over additive and divisive reductions, including cycles of more than two functions and propagation through actual caller arguments.
- Added explicit base-case evidence checks based on best-case scenario expressions before accepting a mutually recursive component as terminating.
- Added an immutable normalized recurrence-system model that preserves equations, tolls, coefficients, reductions, branch envelopes, and the SCC source component.
- Added spectral matrix solving for additive systems, including characteristic exponential roots for mutually recursive branching.
- Added spectral exponent solving for divide-and-conquer systems and polynomial-toll comparison across mutually recursive functions.
- Solved mutually exclusive recurrence branches as independent system variants before computing their asymptotic envelope, avoiding false coefficient inflation; oversized variant spaces retain an explicit conservative upper bound.
- Added exact reduction composition for deterministic mixed cycles and explicitly labeled conservative upper bounds for general mixed systems.
- Exposed the recurrence system, characteristic value, bound kind, and tightness through the non-enumerable recurrence and call-graph analysis models.
- Added structured `O(?)` causes for missing SCC measures, variable system coefficients, absent base cases, numeric limits, and unresolved recurrence systems.
- Added a deterministic canonical cost-expression layer that flattens associative operations, orders commutative operands, combines coefficients and powers, and deduplicates nested minima and maxima.
- Added canonical expression keys and equivalence checks as the stable symbolic identity required by future parametrized user-function summaries.
- Attached canonical expressions and keys as non-enumerable node metadata and added canonical best/worst forms to `ScenarioCost` without changing historical cost strings or JSON output.
- Used canonical identity when comparing symbolic loop bounds and structural size measures, so reordered but equivalent expressions no longer create false conflicts or duplicate size variables.
- Kept canonicalization structural and non-distributive to prevent exponential term expansion; the existing simplified expression and visible Big O ordering remain unchanged.
- Updated the README and package manifests for version 1.3.5.

## [1.3.4] - 2026-08-02

- Added distinct Step Into, Step Over, and Step Out semantics based on the active CLRS call-frame depth.
- Added conditional breakpoints with safe, scope-aware CLRS expression evaluation and side-effect-free standard-library calls.
- Added hit-count breakpoints supporting exact, relational, and modulo filters while preserving counters across triggered-breakpoint activation.
- Added logpoints with CLRS expression interpolation, escaped literal braces, source-linked Debug Console output, and no execution pause.
- Added stable breakpoint identifiers and reported `hitBreakpointIds` so VS Code triggered breakpoints activate through the standard client workflow.
- Added validation in Spanish for unsupported or malformed breakpoint expressions while retaining English internal adapter logs.
- Enabled editor-gutter breakpoints for CLRS documents and made debugger sessions stop on the first executable location by default.
- Made DAP disconnect and terminate requests cancel the real runtime, with a short cooperative grace period followed by a terminal-process interruption when required.
- Fixed active-node and search-result centering for Mermaid nodes positioned through nested SVG transforms.
- Separated normal execution traces from private DAP traces so debugging no longer replaces or invalidates flowchart playback state.
- Removed automatic flowchart opening, paused-node state, variable summaries, and DAP controls from debugger sessions.
- Made flowchart opening, regeneration, editing, and disposal independent from the active debugger lifecycle.
- Updated the README and package manifests for version 1.3.4.

## [1.3.3] - 2026-08-02

- Added CLRS string escape semantics for `\n`, `\t`, `\"`, `\r`, and `\b` while preserving unsupported escape sequences as literal text.
- Restricted string escape highlighting to the escape sequences supported by the CLRS language.
- Added automatic `// ` continuation when pressing Enter inside line comments.
- Made standalone flowchart SVG exports transparent while preserving subgraph and node backgrounds.
- Added a shared, versioned document-analysis session for diagnostics, CodeLens, and cost decorators.
- Cached frontend and semantic snapshots per document and computed cost analysis lazily, with invalidation when documents close.
- Added hierarchical document symbols for functions, parameters, and implicitly declared variables in Outline and Breadcrumbs.
- Added same-document Go to Definition and Find All References using a shared semantic navigation index.
- Classified later implicit assignments as navigable writes while preserving the first effective assignment as the source definition.
- Added scope-aware completion for local bindings, document functions, standard-library calls, and CLRS language words.
- Added Spanish hover information for variables, parameters, local functions, and all standard-library functions.
- Added parameter hints for local and standard functions, including nested and syntactically incomplete calls.
- Added a shared standard-library help catalog with signatures, parameter names, return types, documentation, and declared costs.
- Added semantic highlighting for functions, parameters, variables, declarations, later writes, and standard-library symbols.
- Added tolerant semantic-token recovery for incomplete documents while excluding identifiers inside strings and comments.
- Cached semantic-token results per shared document snapshot and enabled semantic highlighting by default for CLRS files.
- Added safe same-document renaming for functions, parameters, implicit declarations, later writes, and references.
- Rejected reserved words, invalid identifiers, standard-library symbols, JavaScript globals, and binding collisions before producing a WorkspaceEdit.
- Added scope-aware capture detection so renaming a global cannot silently redirect one of its references to an existing local binding.
- Added Spanish user-facing rename validation while preserving English technical logging for internal failures.
- Added AST-based runtime location tracking for assignments, calls, input/output, returns, branches, and loops.
- Reported the original CLRS line and column for dynamic runtime errors, including failures propagated through function calls and standard-library operations.
- Refreshed loop condition and increment locations on every evaluation so repeated execution cannot retain a stale statement location.
- Preserved native JavaScript stacks in debug mode while adding an English `CLRS location` entry for implementation logs.
- Attached recovered source locations to structured `RuntimeExecutionError` instances.
- Added bidirectional synchronization between CLRS editor selections and flowchart nodes.
- Added mouse and keyboard navigation from interactive diagram nodes to their original source locations.
- Highlighted the most specific diagram node for the active editor line using VS Code theme colors.
- Preserved selected-fragment diagrams as a fixed panel scope and remapped their local AST coordinates to the complete document.
- Added non-enumerable source metadata to diagram nodes so navigation does not alter Mermaid output, SVG exports, or the existing serialized model contract.
- Added focused flowchart views for the complete diagram, main flow, global flow, and individual functions.
- Added accent-insensitive node search with highlighted matches, wrapped previous/next navigation, and automatic result centering.
- Added explicit controls to fit the visible flow or focus the active search/editor node.
- Added an interactive minimap synchronized with pan and zoom, including click-to-center navigation and a visibility toggle.
- Centralized Mermaid pan/zoom lifecycle behind a disposable viewport controller shared by preview navigation and minimap rendering.
- Exported the currently focused flow when a large diagram is isolated, while preserving full-diagram export as the default.
- Added real runtime execution traces linked to CLRS source locations without replacing the interactive integrated terminal.
- Streamed execution events to open flowcharts through a bounded temporary JSONL side channel that is removed automatically.
- Batched high-frequency runtime steps before crossing the webview boundary and deduplicated them by sequence index.
- Added live current-node and visited-node highlighting, automatic viewport following, and error-state emphasis.
- Added execution playback controls for first, previous, play or pause, next, latest, and three playback speeds.
- Invalidated traces after document edits and limited each trace to 10,000 steps without interrupting the running program.
- Closed trace sessions for frontend, semantic, unexpected runtime, and successful execution outcomes.
- Added a minimal in-memory Debug Adapter Protocol session registered as the `clrs` debugger type.
- Added a final editor-title bug action that saves and debugs the active CLRS document without requiring `launch.json`.
- Added automatic CLRS launch configurations for the Run and Debug view and optional `launch.json` completion.
- Linked DAP session lifetime to the real terminal execution trace and reported session outcomes in Spanish while retaining English internal logs.
- Added a bidirectional runtime control channel independent from the existing execution trace.
- Added verified source-line breakpoints, cooperative pause and continue, next-location stepping, and controlled termination.
- Added optional `stopOnEntry` support to generated and manual CLRS launch configurations.
- Added DAP stopped and continued events with a minimal CLRS source stack frame so VS Code reveals the active line.
- Preserved interactive terminal input and output while a synchronously paused runtime waits for debugger commands.
- Reported debugger termination as `Estado: Cancelado` instead of a runtime error or successful completion.
- Added end-to-end runtime and Extension Host coverage for breakpoints, stepping, continuation, pause, and termination.
- Added lexical runtime-state providers for global bindings and each active function invocation without using `eval`.
- Added real call-stack reconstruction with independent parameter and local-variable values for recursive activations.
- Added DAP scopes for parameters, local variables, and global variables at every stopped frame.
- Added expandable array and object values with CLRS-oriented display names for booleans, undefined values, strings, and numbers.
- Bounded stopped-state snapshots to four levels and 100 children per value, with safe circular-reference and inaccessible-property presentation.
- Added Extension Host coverage proving that VS Code observes variables before and after a stepped assignment.
- Added automatic full-document flowchart opening when debugging from the CLRS editor action.
- Persisted paused debugger location, stop reason, and bounded runtime state in execution-trace snapshots so a newly opened flowchart can recover the current stop.
- Added a distinct paused-node highlight with automatic viewport centering and an active-frame summary for parameters and local variables.
- Added live pause, continue, next, and stop controls to the flowchart, routed through the active CLRS DAP session.
- Kept live debugging controls separate from historical trace playback and restored playback when the debug session ends.

## [1.3.2] - 2026-07-1

- A link to the manual was added in the form of a programming guide based on CLRS.

## [1.3.1] - 2026-07-31

- Read statement fixed

## [1.3.0] - 2026-07-31

- Added Spanish lexer and parser diagnostics with deduplicated expected-token alternatives.
- Added localized semantic, compilation, and runtime presentation.
- Added a minimal CLRS Runtime error layout with Spanish execution states.
- Separated user-facing diagnostics from English implementation details and development logs.
- Added `CLRS_DEBUG=1` support for native runtime stacks and causes.
- Added live lexer, indentation, parser, and semantic diagnostics for CLRS documents in VS Code.
- Added Spanish inline error messages, source ranges, stable error codes, and automatic cleanup after corrections.
- Added debounce and document-version guards so stale analyses cannot overwrite current diagnostics.
- Fixed indentation analysis so tabs use four-column tab stops and can align with spaces.
- Treated indentation inside parentheses and brackets as expression continuation instead of nested blocks.
- Improved inconsistent-indentation diagnostics with actual and expected indentation levels.
- Added an immutable algebraic model for cost expressions, including sums, products, powers, logarithms, calls, maxima, equations, recurrences, and unknown costs.
- Migrated cost analysis and standard-library substitutions to the structured model while preserving the existing editor output.
- Added a conservative algebraic simplifier and non-enumerable structured metadata to cost report nodes.
- Added characterization tests for conditionals, loops, library costs, formatting, simplification, and legacy JSON compatibility.
- Added ordered symbolic-value tracking for loop bounds and initial values.
- Added semantic iteration analysis for ascending and descending `para` loops.
- Added additive and multiplicative progression recognition for `mientras`, including logarithmic division and multiplication patterns.
- Added conservative unknown iteration results when control updates, bounds, steps, or termination cannot be demonstrated.
- Integrated inferred iteration expressions and non-enumerable iteration metadata into cost reports.
- Added a conservative asymptotic classifier for constants, logarithms, polynomials, exponentials, factorials, sums, products, quotients, and maxima.
- Added dominant-term reduction with support for incomparable multivariable growth terms.
- Added non-recursive inter-function cost resolution and explicit `O(?)` results for unresolved recurrences.
- Added non-enumerable Big O metadata to cost nodes and reports.
- Displayed cost expressions in CodeLens and Big O classifications in editor decorators.
- Added symbolic recursive-call argument tracking and exposed real parameters and arguments in cost expressions.
- Added recurrence size inference for single parameters and interval measures such as `r - p + 1`.
- Added recurrence solving by substitution, the Master theorem, Akra–Bazzi, characteristic roots, and factorial products.
- Added structured, non-enumerable recurrence results and conservative `O(?)` reasons for unsupported reductions and mutual recursion.
- Moved Big O from CodeLens to end-of-line decorators, reusing the `⟶ O(...)` style of individual costs.
- Preserved source parameter names in cost-function signatures, such as `TBURBUJA(A)`.
- Normalized structural measures such as `LONG(A)` to `n`, `m`, and subsequent aliases only in Big O output.
- Added a shared declarative standard-library catalog for costs, return types, and symbolic effects.
- Migrated semantic built-ins, library cost substitutions, recurrence rounding rules, size normalization, and asymptotic calls to the shared catalog.
- Recognized `PISO` and `REDONDEA` around additive or multiplicative loop updates, including `PISO(i / 2)` as logarithmic.
- Added domain-guarded symbolic handling for `ABS` and preserved `O(?)` for functions without a declared safe transformation.
- Fixed flowchart label sizing after web-font loading and preserved complete compound loop bounds such as `n - 1`.
- Replaced PNG flowchart export with standalone SVG export using native SVG text instead of browser-only HTML labels.
- Removed the theme-colored seam around the flowchart webview by applying the selected canvas background to every root layer.
- Made Mermaid measure long labels with the same wrapping constraints used by their symbols.
- Normalized double-encoded label entities in standalone SVG exports.
- Added a theme-independent dotted workspace grid to the flowchart preview.
- Added an adaptive flowchart theme that resolves the active VS Code palette and is selected by default.
- Added live light, dark, and high-contrast theme synchronization using portable hexadecimal colors.
- Integrated VS Code dropdown colors into the flowchart toolbar.
- Updated the extension metadata, README, package manifests, and license declaration for version 1.3.0.

## [1.2.9] - 2026-07-22

- Visual correction for conditional structure edge labels.

## [1.2.8] - 2026-07-22

- Fixed "Not" expression bug.
- Sentence !, &&, || denormalized from the AST, now they look Not, Y, O.
- Eliminated question marks from the decision symbol.
- The global flow is now generated as a subgraph when there is at least one function.

## [1.2.7] - 2026-07-21

## Added

- Mermaid-based flowchart generation directly from the compiler AST.
- Interactive flowchart preview integrated into the VS Code editor.
- Live diagram synchronization with active document and text selection changes.
- Automatic function grouping using Mermaid subgraphs.
- Support for custom Mermaid themes and node styling.
- Configurable flow direction (Top-to-Bottom / Left-to-Right).
- Interactive pan, zoom, automatic fit, and centering controls.
- High-resolution PNG export for generated flowcharts.

## [1.2.6] - 2026-07-16

### Added

- Mainly structural changes in the overall project architecture to improve overall cohesion.  
- The compiler pipelining now supports files with any extension, as long as the language grammar is maintained.  
- A global variable "ProgramKey" was added, which allows generating the user's program and runtime structures with a random identifier. This is to avoid runtime identifier collisions.  
- The terminal output was visually modified; it now shows the running file and the program's status with a single word.  
- Menu items were added to the top bar in VS Code. Cost expressions no longer overlap with previous buttons.  
- Standard file paths are now used with support for different file systems.  
- In the command to run code, it now clears the previous execution before running.

## [1.2.5] - 2026-07-09

- Remove directory screenshots.

## [1.2.4] - 2026-07-09

- Language configuration fix.
- Screenshots added to README.
- Improved TextMate scope configuration.
- Minor change to the main function definition.

### Added

- Fix in a standard library function.

## [1.2.3] - 2026-07-08

### Added

- Fix in a standard library function.

## [1.2.2] - 2026-07-08

### Added

- Fix in a standard library function.

## [1.2.1] - 2026-07-08

### Added

- Change in error message generation.
- Visual fix of cost expressions in line instructions.
- Expansion in the TextMate grammar scope (textMate now looks better in certain visual themes).
- Removal of two redundant functions and change of function names to shorter versions.
- Slight adjustment in the language configuration.

## [1.2.0] - 2026-07-07

### Added

- Lexer fix on numberLiterals. 

## [1.1.9] - 2026-07-07

### Added

- Fix error on library function.

## [1.1.8] - 2026-07-07

### Added

- Fix error on library function.
- 
## [1.1.7] - 2026-07-07

### Added

- Fix error on library function.

## [1.1.6] - 2026-07-07

### Added

- Errors throwing now have a snippet file.

## [1.1.5] - 2026-07-06

### Added

- Added validation for type values, type conversion and manual error throwing.

## [1.1.4] - 2026-07-06

### Added

- README updated with information on the cost functionality, its limitations, and the scope of the tool

## [1.1.3] - 2026-07-06

### Added

- The complete expressions for each block are shown.

## [1.1.2] - 2026-07-05

### Added

- Visual error in the 'else' block when displaying its block.

## [1.1.1] - 2026-07-05

### Added

- Visual error in the 'else' block when displaying its block.

## [1.1.0] - 2026-07-05

### Added

- Visual bug with the decorator prior to the fix. Working with the costs is still awkward, but it is now correctly visible.

## [1.0.9] - 2026-07-05

### Added

- Time complexity analysis for algorithms.
- CodeLens integration to display cost expressions above functions and control structures.
- Inline cost visualization using editor decorations.
- Toggle button to enable or disable complexity analysis directly from the editor.
- Command to copy generated cost expressions to the clipboard.

## [1.0.8] - 2026-07-02

### Added

- Added README documentation.
- Modified TextMate to highlight logical operations differently.

## [1.0.7] - 2026-07-02

### Added

- Array parameter bug fixed.
- README with complete documentation.

## [1.0.6] - 2026-07-02

### Added

- Bug fix when calling a function within another function.

## [1.0.5] - 2026-07-02

### Added

- Change in README

## [1.0.4] - 2026-07-02

### Added

- VS Code Window added for run code.

## [1.0.3] - 2026-07-02

### Added

- Correction in variable initialization for 'for' loops. It is no longer necessary to define it before.

## [1.0.2] - 2026-07-02

### Added

- Correction in the version.

## [1.0.1] - 2026-07-02

### Added

- Support for CodeLens in using button to run and build.
- Correction in the use of arrays, they are no longer emptied with each access.

## [1.0.0] - 2026-07-02

### Added

- Initial release of the CLRS Kit Español extension.
- Complete lexer implemented with Chevrotain.
- Complete recursive-descent parser built with Chevrotain grammar rules.
- Automatic generation of an Abstract Syntax Tree (AST).
- JavaScript transpiler based on the generated AST.
- Runtime capable of executing transpiled JavaScript code.
- Command to transpile CLRS source code into JavaScript without executing it.
- Command to execute CLRS programs directly from Visual Studio Code.
- Integrated runtime with standard library.
- Built-in support for dynamic arrays and multidimensional arrays.
- Automatic indentation handling through INDENT/DEDENT token generation.
- Full expression parser with operator precedence.
- Support for arithmetic, relational and logical expressions.
- Support for function declarations.
- Support for function calls.
- Support for implicit variable declarations through assignment.
- Support for one-dimensional and multidimensional array access.
- Support for conditional statements (`si`, `sino`, `sino si`).
- Support for `mientras` loops.
- Support for `para ... hasta`.
- Support for `para ... bajando`.
- Support for `retornar`.
- Support for input (`leer`).
- Support for output (`escribir`).
- Built-in standard library for:
  - File manipulation.
  - Mathematical functions.
  - String manipulation.
  - Array manipulation.
- Custom syntax highlighting using TextMate grammar.
- Custom language configuration for Visual Studio Code.
- Automatic indentation rules.
- Code folding support.
- Auto-closing bracket and quote support.
- Comment support.
- CLRS snippets for:
  - Control flow.
  - Functions.
  - Input/output.
  - Assignments.
  - Arrays.
  - Standard library.
- VS Code commands integrated through `extension.js`.
- Syntax error reporting.
- Language error reporting.
- Transpiler error reporting.
