# Depurar programas CLRS

Quien depura es [CLRS SDK](../extension/sdk.md), con [`clrs dap`](../sdk/depurador.md): ahí está qué ofrece, cómo se comunica con el
editor y cómo está hecho por dentro. Aquí, lo que se configura en VS Code y las reglas con las que se detiene un programa.

## En VS Code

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

| Dato | Qué es |
|---|---|
| `program` | El archivo. Admite las variables de VS Code y una ruta relativa a la carpeta abierta. Sin `launch.json`, se depura el archivo activo |
| `stopOnEntry` | Si se detiene al empezar. Sí, si no se dice |
| `cwd` | La carpeta de la que parten los archivos que usa el programa. Si falta, la abierta en VS Code o, sin ninguna, la del programa |

- **Ejecutar sin depurar** (`noDebug`) inicia el mismo programa sin detenerse en ningún sitio.
- **En un archivo de pruebas**, F5 y **Depurar código CLRS** depuran las suyas desde el [panel](../testing/library-3.0.md#panel-de-pruebas-de-vs-code).
- **Puede haber varias sesiones a la vez**, también del mismo archivo. Cada una tiene su terminal, y detener una no afecta a las demás.
- **Los pasos de un programa que se depura no llegan al diagrama.** Los de unas pruebas sí, al terminar cada una.

## Dónde se detiene

- Cada instrucción es una parada, antes de ejecutarla. Una decisión y un `mientras` se detienen al comprobar su condición.
- Un `para` se detiene una vez por vuelta, al comprobar su límite: la variable ya tiene el valor de esa vuelta, así que `i == 3` sirve como condición de un punto en su línea. Preparar y actualizar la variable no son otras paradas, como en el [diagrama](../visualization/flow-diagrams.md#contrato-de-recorrido-visual).
- Un punto puesto donde no hay ninguna instrucción (un comentario, un `sino`, un encabezado de función o el interior de un arreglo de varias líneas) pasa a la instrucción que ocupa esa línea o a la siguiente. VS Code lo muestra ya movido. Si después no hay ninguna, no se verifica y se dice.
- Los impactos y los mensajes de registro cuentan todas las veces que se llega a la línea, también si el programa se detiene en ella por otro motivo.
- Mientras el programa espera un dato con `leer`, una pausa se aplica al recibirlo.
- Cada marco dice dónde empieza su instrucción, no dónde termina: con el final, VS Code la deja seleccionada en el editor, y las órdenes que trabajan sobre la selección, como abrir el diagrama, sólo tomarían ese trozo.

## El depurador de la 3.0.0

El adaptador en JavaScript está en [`test/reference`](../../test/reference/README.md). Sirve para
[comparar](../sdk/programas-de-referencia.md#el-depurador) sus sesiones con las de `clrs dap`, y se retira en el
[bloque 20](../sdk/plan-4.0.md#etapa-4-la-extensión).
