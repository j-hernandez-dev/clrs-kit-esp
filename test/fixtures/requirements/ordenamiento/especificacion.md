# Ordenamiento de secuencias

## RF-001 · Ordenar una secuencia

El programa debe ordenar los enteros del arreglo de entrada de menor a mayor, conservando todas sus repeticiones.

### Gestión

| Atributo | Valor |
| --- | --- |
| Versión | 1.0 |
| Estado | Implementado |
| Responsable | Equipo de algoritmos |
| Prioridad | Alta |

### Especificación

| Atributo | Valor |
| --- | --- |
| Precondiciones | - El arreglo contiene únicamente enteros o está vacío. |
| Entradas | - Arreglo de enteros A. |
| Salidas | - El mismo arreglo, ordenado. |
| Postcondiciones | - Cada valor conserva su número de apariciones.<br>- Ningún elemento es mayor que el siguiente. |

### Trazabilidad

| Atributo | Valor |
| --- | --- |
| Fuente | Enunciado del ejercicio de ordenamiento |
| Dependencias | - RNF-001 por el uso de memoria |

### Verificación

| Criterio | Resultado esperado |
| --- | --- |
| Método de verificación | Prueba funcional |
| CA-01 | Para [3, 1, 3, 2] se obtiene [1, 2, 3, 3]. |
| CA-02 | Para [4] se obtiene [4]. |
| CA-03 | Para [] se obtiene []. |

### Material de apoyo

| Atributo | Valor |
| --- | --- |
| Ejercicios | - Ordenar una secuencia en orden inverso.<br>- Repetir la prueba con valores negativos. |

### Código relacionado

| Relación | Código |
| --- | --- |
| Implementación | `OrdenarPorInsercion` (lib/orden.clrs) |
| Verificación | `ProbarConRepetidos` (pruebas/orden.clrs) — Aprobada<br>`ProbarVacio` (pruebas/orden.clrs) |

## RF-002 · Mostrar el resultado

Al terminar, el programa escribe el arreglo ordenado.

| Atributo | Valor |
| --- | --- |
| Prioridad | Media |
| Dependencias | RF-001 |

### Código relacionado

| Relación | Código |
| --- | --- |
| Implementación | `Principal` (principal.clrs) |

## RNF-001 · Uso de memoria auxiliar

El algoritmo de ordenamiento debe utilizar espacio auxiliar O(1) respecto de la longitud del arreglo de entrada.

### Riesgos

| Atributo | Valor |
| --- | --- |
| Riesgo | Bajo |
| Justificación | Una copia del arreglo duplicaría la memoria necesaria. |

### Código relacionado

| Relación | Código |
| --- | --- |
| Implementación | `OrdenarPorInsercion` (lib/orden.clrs) |
