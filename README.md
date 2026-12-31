<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/j-hernandez-dev/clrs-kit-esp/main/docs/images/wordmark-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/j-hernandez-dev/clrs-kit-esp/main/docs/images/wordmark-light.png">
    <img src="docs/images/wordmark-panel.png" alt="CLRS" width="400">
  </picture>
</p>

---

# CLRS Kit Español

Escribe algoritmos en español, con la forma del pseudocódigo del libro *Introducción a los algoritmos* (CLRS), y ejecútalos, obsérvalos y analízalos sin salir de Visual Studio Code.

![Un ordenamiento por inserción en el editor y, al lado, su diagrama de flujo con el recorrido marcado paso a paso](docs/images/diagram.png)

## 📦 Requisito: instala CLRS SDK

La extensión necesita **CLRS SDK**, el programa que lee, ejecuta y depura tu código. Se instala una sola vez, aparte, y no hace falta nada más.

**[Descargar CLRS SDK](https://clrs-lang.org/descargar)**

| Sistema | Versiones |
|---------|-----------|
| Windows | 10 u 11, de 64 bits |
| Linux | De 64 bits (x64), como Ubuntu 22.04, Debian 12 o posteriores |

La extensión lo encuentra sola al terminar de instalarlo. Si está en otra carpeta, ejecuta **Indicar la carpeta de CLRS SDK** desde la paleta de comandos. Sin él sólo quedan los colores básicos, los fragmentos y los requisitos.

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

3. Pulsa **Ejecutar**, arriba a la derecha. La terminal muestra `[1, 2, 5, 6, 9]`.
4. Pulsa **Diagrama de flujo** y recorre el programa paso a paso.

La guía que se abre al instalar la extensión hace este mismo recorrido. Para volver a ella, ejecuta **Abrir inicio guiado CLRS** desde la paleta de comandos (`Ctrl` + `Mayús` + `P`).

## ✨ Qué puedes hacer

### Ver cómo crece el costo

El informe de complejidad da el mejor y el peor caso de cada función, con su gráfica, y explica cómo se llega a ellos. También puedes ver el costo de cada línea junto al código.

<img src="docs/images/complexity.png" alt="Informe de complejidad del ordenamiento por inserción: mejor caso Θ(n), con su explicación y su gráfica" width="640">

### Depurar paso a paso

Detén el programa donde quieras y mira cuánto vale cada variable. Admite puntos de interrupción con condición y expresiones escritas en CLRS.

![El depurador detenido en una línea del ciclo, con los valores del arreglo y de las variables](docs/images/debugger.png)

### Comprobar tus algoritmos

Las pruebas se escriben en CLRS, en un archivo `.prueba.clrs`, y aparecen en el panel **Pruebas**. Si una falla, dice qué esperaba, qué obtuvo y en qué se diferencian.

![El panel Pruebas con tres casos correctos, junto al archivo donde están escritos](docs/images/tests.png)

### Y además

- **Editor:** sugerencias, errores explicados en español, correcciones rápidas, navegación y cambio de nombres.
- **Diagrama:** se actualiza mientras escribes, permite editar el código desde sus figuras y se exporta a SVG.
- **Bibliotecas:** matemáticas, cadenas, arreglos y archivos; ventanas con 48 componentes; pruebas; y memoria, con punteros, propiedad y préstamos.
- **Requisitos:** se escriben en los comentarios, se enlazan con las funciones y se exportan a PDF y Markdown.
- **Ejecutables:** `clrs exportar programa.clrs` crea uno que funciona en un equipo sin nada instalado.
- **Copilot:** recibe las reglas de CLRS para ayudarte con el lenguaje.

## 🔘 Botones del editor

Con un archivo `.clrs` abierto aparecen arriba a la derecha, en este orden:

| Botón | Qué hace |
|-------|----------|
| **Crear** | Un programa, un archivo de pruebas o un proyecto, de consola o con ventanas |
| **Ejecutar** | Ejecuta el programa o lo detiene |
| **Depurar** | Lo ejecuta paso a paso |
| **Diagrama de flujo** | Abre el diagrama |
| **Complejidad algorítmica** | Abre el informe de complejidad |
| **Requisitos** | Abre los requisitos del proyecto |

## ⌨️ Comandos

Los más usados de la paleta de comandos:

| Comando | Qué hace |
|---------|----------|
| Ejecutar código CLRS | Ejecuta el programa en una terminal |
| Detener ejecución de código CLRS | Detiene el que se está ejecutando |
| Depurar código CLRS | Empieza a depurarlo |
| Mostrar diagrama de flujo | Abre el diagrama del código |
| Mostrar complejidad algorítmica | Abre el informe de complejidad |
| Mostrar/ocultar costo algorítmico | Muestra el costo de cada línea junto al código |
| Mostrar especificación de requisitos | Abre los requisitos del proyecto |
| Formatear documento CLRS | Ordena la sangría y los espacios |
| Crear programa CLRS | Abre una plantilla para empezar |
| Crear archivo de pruebas CLRS | Lo crea junto al programa |
| Abrir inicio guiado CLRS | Vuelve a la guía de instalación y primeros pasos |

## ⚙️ Estado actual

La versión 4.0 está en desarrollo y todavía no está publicada. El lenguaje, sus cuatro bibliotecas y las herramientas que se describen aquí ya están terminados; faltan la publicación y el sitio web, [clrs-lang.org](https://clrs-lang.org), que tendrá la documentación completa.

Los cambios se anotan en el [historial](CHANGELOG.md). Si encuentras un error o tienes una idea, [cuéntalo aquí](https://github.com/j-hernandez-dev/clrs-kit-esp/issues).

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

CLRS Kit Español busca hacer accesible, ejecutable y observable el razonamiento computacional, para que el estudiante no sólo escriba una solución, sino que pueda comprenderla, comprobarla, analizarla y justificarla.

## 📄 Licencia

CLRS Kit Español es de código abierto, con la [licencia MIT](LICENSE). Tus programas son tuyos: puedes distribuir los ejecutables que crees con la licencia que prefieras. Las partes de CLRS que llevan dentro conservan su aviso de licencia.

## 🎨 Recomendado

Recursos opcionales que pueden mejorar tu experiencia con la extensión.

[![Extension - One Dark Pro](https://img.shields.io/badge/extension-One_Dark_Pro-2979ff?style=flat-square&logo=react&logoColor=white)](https://marketplace.visualstudio.com/items?itemName=zhuangtongfa.Material-theme)
[![Font - JetBrains Mono](https://img.shields.io/badge/font-JetBrains_Mono-f42f7d?style=flat-square&logo=jetbrains&logoColor=white)](https://www.jetbrains.com/es-es/lp/mono/)
