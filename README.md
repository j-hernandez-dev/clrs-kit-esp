<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/j-hernandez-dev/clrs-kit-esp/main/docs/images/wordmark-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/j-hernandez-dev/clrs-kit-esp/main/docs/images/wordmark-light.png">
    <img src="docs/images/wordmark-panel.png" alt="CLRS" width="400">
  </picture>
</p>

---

# CLRS Kit

Escribe algoritmos en español, con la forma del pseudocódigo del libro *Introducción a los algoritmos* (CLRS), y ejecútalos, obsérvalos y analízalos sin salir de Visual Studio Code.

![Un ordenamiento por inserción en el editor y, al lado, su diagrama de flujo con el recorrido marcado paso a paso](docs/images/diagram.png)

## 📦 Requisito: instala CLRS SDK

La extensión necesita **CLRS SDK**, el programa que lee, ejecuta y depura tu código. Se instala una sola vez, aparte, y no hace falta nada más.

**[Descargar CLRS SDK](https://clrs-lang.org/descargar/)**

| Sistema | Versiones |
|---------|-----------|
| Windows | 10 u 11, de 64 bits |
| Linux | De 64 bits (x64), como Ubuntu 22.04, Debian 12 o posteriores |

La extensión lo encuentra sola al terminar de instalarlo. Si está en otra carpeta, ejecuta **CLRS: Indicar la carpeta de CLRS SDK** desde la paleta de comandos. Sin él sólo quedan los colores básicos, los fragmentos y los requisitos.

## 💻 Inicio rápido

1. Instala CLRS SDK y esta extensión.
2. Crea un archivo que termine en `.clrs` y escribe un programa:

   ```clrs-es
   incluir "clrs.lib.std"

   OrdenarPorInsercion(A)
       para i = 1 hasta Longitud(A) - 1
           clave = A[i]
           j = i - 1

           mientras j >= 0 y A[j] > clave
               A[j + 1] = A[j]
               j = j - 1

           A[j + 1] = clave

       retornar A

   Principal()
       escribir OrdenarPorInsercion([5, 2, 9, 1, 6])
   ```

3. Arriba a la derecha, en **Ejecutar**, elige **Ejecutar código fuente**. La terminal muestra `[1, 2, 5, 6, 9]`.
4. En **Herramientas**, elige **Editar diagrama de flujo** y recorre el programa paso a paso.

La guía que se abre al instalar la extensión hace este mismo recorrido. Para volver a ella, ejecuta **CLRS: Abrir inicio guiado** desde la paleta de comandos (`Ctrl` + `Mayús` + `P`).

## ✨ Herramientas

### Diagrama de flujo

Se dibuja solo a partir del código y cambia mientras escribes. Recorre una ejecución figura por figura, permite editar el programa desde el propio diagrama y se exporta a SVG.

### Complejidad algorítmica

El informe da el mejor y el peor caso de cada función, con su gráfica, y explica cómo se llega a ellos. También puedes ver el costo de cada línea junto al código.

<img src="docs/images/complexity.png" alt="Informe de complejidad del ordenamiento por inserción: mejor caso Θ(n), con su explicación y su gráfica" width="640">

### Depurador

Detén el programa donde quieras y mira cuánto vale cada variable. Admite puntos de interrupción con condición y expresiones escritas en CLRS.

![El depurador detenido en una línea del ciclo, con los valores del arreglo y de las variables](docs/images/debugger.png)

### Pruebas

Se escriben en CLRS, en un archivo `.prueba.clrs`, y aparecen en el explorador de pruebas de VS Code. Si una falla, dice qué esperaba, qué obtuvo y en qué se diferencian. También miden qué parte del código se probó.

![El explorador de pruebas con tres casos correctos, junto al archivo donde están escritos](docs/images/tests.png)

### Requisitos

Se escriben en los comentarios del programa, se enlazan con las funciones que los cumplen y se exportan a PDF y Markdown.

### Ayudas al escribir

Sugerencias, errores explicados en español, correcciones rápidas, navegación, cambio de nombres y formato. Si usas Copilot, recibe las reglas de CLRS.

## 🔘 Botones del editor

Con un archivo `.clrs` abierto aparecen arriba a la derecha, en este orden. Cada uno abre un menú:

| Botón | Qué hay dentro |
|-------|----------------|
| **Crear** | Un proyecto de consola o con ventanas, un programa o una prueba |
| **Ejecutar** | Ejecutar el programa o detenerlo |
| **Herramientas** | Depurar, probar, el diagrama de flujo, la complejidad y los requisitos |
| **Visualización** | Mostrar u ocultar el costo de cada línea y las indicaciones |
| **Generar** | El archivo compilado o el ejecutable, en la carpeta del programa |

## ⌨️ Comandos

Están todos en la paleta de comandos (`Ctrl` + `Mayús` + `P`), donde empiezan por **CLRS:**

| Comando | Qué hace |
|---------|----------|
| Crear proyecto CLI | Un programa de consola con sus pruebas, en una carpeta vacía |
| Crear proyecto GUI | Un programa con ventanas y sus pruebas, en una carpeta vacía |
| Crear programa | Abre una plantilla para empezar |
| Crear prueba | La crea junto al programa y abre el explorador de pruebas |
| Ejecutar código fuente | Ejecuta el programa en una terminal |
| Detener ejecución de código | Detiene el que se está ejecutando |
| Depurar algoritmo | Lo ejecuta paso a paso |
| Probar algoritmo | Abre el explorador de pruebas de VS Code |
| Editar diagrama de flujo | Abre el diagrama, para recorrerlo o cambiar el programa |
| Analizar complejidad algorítmica | Abre el informe de complejidad |
| Especificar requisitos | Abre los requisitos del proyecto |
| Mostrar/ocultar costo algorítmico | El costo de cada línea, junto al código |
| Mostrar/ocultar indicaciones (Inlay Hints) | Los nombres de los parámetros en cada llamada |
| Generar archivo compilado | Crea `programa.clrsb`, que se ejecuta con `clrs` sin el código |
| Generar archivo ejecutable | Crea un programa que funciona sin instalar nada |
| Descargar CLRS SDK | Abre su página de descarga |
| Indicar la carpeta de CLRS SDK | Si no se instaló en la de siempre |
| Instalar soporte para Copilot CLI | Le da las reglas de CLRS |
| Formatear documento | Ordena la sangría y los espacios. También con el clic derecho |
| Abrir inicio guiado | Vuelve a la guía de instalación y primeros pasos |
| Abrir inicio contextual | Propone qué hacer ahora, según lo que tengas abierto |

## 📚 Documentación

| Qué buscas | Dónde está |
|------------|------------|
| El lenguaje, sus cuatro bibliotecas y el comando `clrs` | [Documentación de CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/README.md) |
| Cómo está hecha la extensión y cómo se desarrolla | [Documentación de CLRS Kit](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/main/docs/README.md) |
| Qué cambió en cada versión | [Historial](CHANGELOG.md) |

## ⚙️ Estado actual

La versión 4.0.0-beta.1 es la primera beta de la 4.0. El lenguaje, sus bibliotecas y las herramientas que se describen aquí están terminados; falta usarlos más antes de la 4.0.0.

La beta no está en el Marketplace. Para instalarla:

1. Descarga el archivo `.vsix` de sus [publicaciones](https://github.com/j-hernandez-dev/clrs-kit-esp/releases).
2. En Visual Studio Code, abre **Extensiones** y, en el menú `⋯`, elige **Instalar desde VSIX...**

Si encuentras un error o tienes una idea, [cuéntalo aquí](https://github.com/j-hernandez-dev/clrs-kit-esp/issues).

## 📖 Filosofía

El proyecto está diseñado bajo los siguientes principios:

- Implementación de lenguaje tipo pseudocódigo (CLRS) en español.
- Baja fricción para principiantes y alto rigor para avanzados.
- Entorno de observación del código mediante diagramas y análisis.
- Entorno de diseño de algoritmos y prototipado algorítmico.
- Inteligencia artificial (LLM) como tutor de aprendizaje y enseñanza.
- Aprendizaje autodidacta orientado en la progresión y fundamentos.
- Construcción elemental del pensamiento y criterio computacional.

En una época donde la construcción de código se delega cada vez más a la inteligencia artificial, el trabajo del humano evoluciona hacia la orquestación estratégica de la toma de decisiones guiada por el criterio y el ingenio.

CLRS Kit busca hacer accesible, ejecutable y observable el razonamiento computacional, para que el estudiante no sólo escriba una solución, sino que pueda comprenderla, comprobarla, analizarla y justificarla.

## 📄 Licencia

CLRS Kit es de código abierto, con la [licencia MIT](LICENSE). Tus programas son tuyos.
