import test from "node:test";
import assert from "node:assert/strict";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { ComplexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { formatOrder } from "../src/complex/asymptotic/AsymptoticOrder.js";
import { GUI_FUNCTION_DEFINITIONS } from "../src/standard-library/gui/GuiFunctionCatalog.js";
import { GUI_COMPONENTS } from "../src/standard-library/gui/GuiComponentCatalog.js";
import { analyzeGuiCosts } from "../src/complex/gui/GuiCostAnalysis.js";
import { CostExpressionFactory as Cost } from "../src/complex/algebra/CostExpressionFactory.js";
import { AsymptoticClassifier } from "../src/complex/asymptotic/AsymptoticClassifier.js";
import { AsymptoticSizeNormalizer } from "../src/complex/asymptotic/AsymptoticSizeNormalizer.js";
import { guiPropertyCost, GUI_VOLUME_MEASURE } from "../src/standard-library/gui/GuiCostCatalog.js";
import { GUI_DATA_VALUE } from "../src/complex/gui/GuiCostMeasures.js";
import { simplifyCostExpression } from "../src/complex/algebra/CostExpressionSimplifier.js";
import { getGuiRuntimeFactorySource } from "../src/runtime/gui/GuiRuntimeSource.js";

const analyze = source => new CostAnalysisVisitor().costAnalysis(parseSource(source).ast);
const notation = (report, index = 0) => formatOrder(report.statementsCost[index].scenarioAsymptoticAnalysis.worst.order);
const single = (body, params = "") => analyze(`PRUEBA(${params})\n${body.split("\n").map(line => "    " + line).join("\n")}`);

test("GUI costos: un modelo canónico por función y ninguna dependencia nativa", () => {
    for (const definition of Object.values(GUI_FUNCTION_DEFINITIONS)) {
        assert.equal(definition.costStatus, "modeled");
        assert.ok(Object.isFrozen(definition.cost));
        assert.ok(definition.cost.formula && definition.cost.detail);
    }
    const volumeFactories = new Set(["Ventana", "VentanaAplicacion", "Etiqueta", "Boton", "Casilla", "BotonRadio",
        "BotonAlternable", "Enlace", "ListaDesplegable", "Tabla", "DialogoAlerta",
        "Grupo", "Expandible", "Encabezado", "AyudaEmergente", "Insignia", "CuadroCombinado", "Dialogo", "Menu", "MenuContextual", "MigasPan"]);
    for (const component of Object.values(GUI_COMPONENTS)) {
        const name = component.factory.name;
        assert.equal(GUI_FUNCTION_DEFINITIONS[name].cost.kind,
            name === "Imagen" ? "external" : volumeFactories.has(name) ? "volume" : "constant", name);
    }
});

test("GUI costos: constantes, contenido literal y volumen de parámetros", () => {
    assert.equal(notation(single('CampoEntrada("e")\nEstablecer("e", "visible", Verdadero)')), "O(1)");
    assert.equal(notation(single('Etiqueta("e", "Hola")')), "O(1)");
    assert.equal(notation(single('ListaDesplegable("e", ["uno", "dos"])')), "O(1)");
    assert.equal(notation(single('Etiqueta("e", texto)', "texto")), "O(n)");
    assert.equal(notation(single('AyudaEmergente("a", "boton", texto)', "texto")), "O(n)");
    assert.equal(notation(single('AyudaEmergente("a", destino, "Texto")', "destino")), "O(1)");
    assert.equal(notation(single('Encabezado("e", "Datos")\nEstablecer("e", "nivel", 2)')), "O(1)");
    assert.equal(notation(single('ListaDesplegable("e", opciones)', "opciones")), "O(n)");
    assert.equal(notation(single('CuadroCombinado("e", opciones)', "opciones")), "O(n)");
    assert.equal(notation(single('CuadroCombinado("e", ["uno"])\nEstablecer("e", "texto", texto)', "texto")), "O(n)");
    assert.equal(notation(single('SelectorHora("e")\nEstablecer("e", "valor", [9, 5])')), "O(1)");
    assert.equal(notation(single('Pestanas("p")\nEstablecer("p", "seleccion", 1)')), "O(1)");
    assert.equal(notation(single('Menu("m", "Ver", opciones)', "opciones")), "O(n)");
    assert.equal(notation(single('MenuContextual("m", "boton", opciones)', "opciones")), "O(n)");
    assert.equal(notation(single('MenuContextual("m", destino, ["Uno"])', "destino")), "O(1)");
    assert.equal(notation(single('BarraMenu("b")\nMenu("m", "Ver", ["Uno"])\nQuitar("b", "m")')), "O(1)");
    assert.equal(notation(single('Menu("m", "Ver", ["Uno"])\nEstablecer("m", "habilitado", FALSO)')), "O(1)");
    assert.equal(notation(single('Menu("m", "Ver", ["Uno"])\nEstablecer("m", "opciones", opciones)', "opciones")), "O(?)", "depende también de las anteriores");
    assert.equal(notation(single('Dialogo("d", titulo, NULO)', "titulo")), "O(n)");
    assert.equal(notation(single('MigasPan("m", ruta)', "ruta")), "O(n)");
    assert.equal(notation(single('MigasPan("m", ["Inicio"])\nEstablecer("m", "ruta", ruta)', "ruta")), "O(?)", "depende también de la anterior");
    assert.equal(notation(single('BarraDesplazamiento("b", "horizontal")\nEstablecer("b", "maximo", 50)\nEstablecer("b", "valor", 5)')), "O(1)");
    assert.equal(notation(single('ListaJerarquica("l")\nx = Obtener("l", "seleccion")')), "O(1)");
    for (const body of ['Establecer("l", "datos", datos)', 'Establecer("l", "seleccion", "a")', 'Establecer("l", "expandidos", ["a"])', 'x = Obtener("l", "expandidos")']) {
        assert.equal(notation(single('ListaJerarquica("l")\n' + body, "datos")), "O(?)", body + ": depende de los elementos guardados");
    }
    assert.equal(notation(single('Dialogo("d", "Datos", padre)', "padre")), "O(1)");
    assert.equal(notation(single('AnexarFila("tabla", fila)', "fila")), "O(n)");
    assert.equal(notation(single('AnexarFila("tabla", [-1, 0, 1])')), "O(1)");
});

test("GUI costos: volumen incluye dimensiones interiores y cadenas, no sólo la longitud exterior", () => {
    const source = 'F(texto)\n    G([[texto, ["abcd", "*.png"]]])\nG(filtros)\n    DialogoArchivo("f")\n    Establecer("f", "filtros", filtros)';
    const ast = parseSource('F()\n    AnexarFila("t", [1, "abcd", NULO])').ast;
    const record = analyzeGuiCosts(ast).calls[0];
    assert.equal(record.expression.terms[1].kind, "sum");
    const text = JSON.stringify(record.expression);
    assert.match(text, /"value":5/);
    assert.equal(notation(analyze('F()\n    AnexarFila("t", [1, "abcd", NULO])')), "O(1)");
    const nested = analyze(source).statementsCost[0].costExpression;
    assert.match(JSON.stringify(nested), /dato GUI/);
    assert.match(JSON.stringify(nested), /volumen GUI/);
});

test("GUI costos: ciclos y ramas conservan escenarios y composición", () => {
    const report = single('para i = 1 hasta n\n    AnexarFila("tabla", fila)', "n, fila");
    assert.match(notation(report), /O\((?:m n|n m|m\*n|n\*m)\)/);
    const branch = single('si usar\n    Etiqueta("e", texto)\nsino\n    CampoEntrada("e")', "usar, texto");
    assert.equal(formatOrder(branch.statementsCost[0].scenarioAsymptoticAnalysis.best.order), "O(1)");
    assert.equal(notation(branch), "O(n)");
});

test("GUI costos: estado, propiedades dinámicas e imagen no se inventan como constantes", () => {
    for (const body of ['Obtener("e", "texto")', 'Establecer("e", propiedad, valor)',
        'Establecer("t", "datos", filas)', 'QuitarFila("t", 0)', 'LimpiarFilas("t")',
        'Contener("v", "e")', 'Cerrar("v")', 'Imagen("i", "foto.png")',
        'BotonRadio("r", "Uno", "g")\nEstablecer("r", "activo", VERDAD)']) {
        const report = single(body, "propiedad, valor, filas");
        assert.equal(notation(report), "O(?)", body);
        const rendered = JSON.stringify(new ComplexityReportBuilder().build(report));
        assert.doesNotMatch(rendered, /No se encontró una función de costo para T(?:Obtener|Establecer|Imagen|Cerrar)/);
        assert.match(rendered, /GUI:/);
    }
});

test("GUI costos: interruptor, cursor y grupo de un radio son datos acotados", () => {
    for (const body of ['Interruptor("i")\nEstablecer("i", "activo", VERDAD)\nObtener("i", "activo")',
        'Boton("b", "OK")\nEstablecer("b", "cursor", "espera")\nObtener("b", "cursor")',
        'BotonRadio("r", "Uno", grupo)\nObtener("r", "grupo")\nObtener("r", "activo")']) {
        assert.equal(notation(single(body, "grupo")), "O(1)", body);
    }
    assert.equal(notation(single('BotonRadio("r", texto, "g")', "texto")), "O(n)");
});

test("GUI costos: espera humana excluida y callbacks analizados por invocación", () => {
    const report = analyze('EVENTO(id)\n    para i = 1 hasta 10\n        escribir i\nPrincipal()\n    Boton("b", "OK")\n    Conectar("b", "clic", EVENTO)');
    assert.equal(notation(report, 1), "O(1)");
    assert.doesNotMatch(JSON.stringify(report.statementsCost[1].costExpression), /TEVENTO/);
    const dialog = single('AbrirArchivos("f", NULO)');
    const view = new ComplexityReportBuilder().build(dialog);
    assert.equal(notation(dialog), "O(?)");
    assert.ok(view.functions[0].assumptions.some(a => a.includes("espera humana")));
    assert.match(JSON.stringify(view), /no lee los archivos/);
    const asyncCallback = analyze('EVENTO(id)\n    AbrirArchivo("f", NULO)\nPrincipal()\n    DialogoArchivo("f")\n    Boton("b", "OK")\n    Conectar("b", "clic", EVENTO)');
    assert.equal(notation(asyncCallback), "O(?)", "El callback se analiza por separado");
    assert.equal(notation(asyncCallback, 1), "O(1)", "Registrar no suma el cuerpo ni la espera del callback");
});

test("GUI costos: respeta funciones homónimas y la medida interna no es una función del lenguaje", () => {
    const report = analyze('Etiqueta(n)\n    para i = 1 hasta n\n        escribir i\nUSA(n)\n    Etiqueta(n)');
    assert.equal(report.guiCostModel, undefined);
    assert.equal(notation(report, 1), "O(n)");
    assert.equal(new AsymptoticClassifier().classify(Cost.call("VOLUMEN_GUI", [Cost.symbol("n")])).known, false);
});

test("GUI costos: no reutiliza una medida de entrada después de mutaciones o alias", () => {
    const mutated = single('Agregar(opciones, "otra")\nListaDesplegable("e", opciones)', "opciones");
    assert.equal(notation(mutated), "O(?)");
    const local = single('texto = "hola"\nEtiqueta("e", texto)');
    assert.equal(notation(local), "O(1)");
});

test("GUI costos: compone parámetros, literales y volúmenes a través de funciones", () => {
    for (const [argument, expected] of [['["a", "b"]', "O(1)"], ['[texto, texto]', "O(n)"],
        ['opciones', "O(n)"], ['AMayusculas(texto)', "O(?)"], ['desconocido', "O(?)"]]) {
        const report = analyze(`F(opciones)\n    ListaDesplegable("e", opciones)\nG(texto, opciones)\n    F(${argument})`);
        assert.equal(notation(report, 1), expected, argument);
    }
    const forwarded = analyze('F(texto)\n    Etiqueta("e", texto)\nG(texto)\n    F(texto)\nH()\n    G("hola")');
    assert.equal(notation(forwarded, 1), "O(n)");
    assert.equal(notation(forwarded, 2), "O(1)");
    const lengths = analyze('F(opciones)\n    ListaDesplegable("e", opciones)\n    para i = 0 hasta Longitud(opciones) - 1\n        Mostrar("e")\nG()\n    F(["a", "b"])');
    assert.equal(notation(lengths, 1), "O(1)", "Longitud conserva longitud literal, no inventa otro tamaño libre");
});

test("GUI costos: una medida desconocida no recibe un alias asintótico conocido", () => {
    const expression = Cost.call(GUI_VOLUME_MEASURE, [Cost.unknown("argumento no resuelto")]);
    const normalizer = new AsymptoticSizeNormalizer([expression]);
    assert.equal(normalizer.resolve(expression), null);
    assert.equal(normalizer.resolveOrRegister(expression), null);
    assert.equal(normalizer.entries().length, 0);
    assert.equal(new AsymptoticClassifier().classify(expression).known, false);
    const data = Cost.call(GUI_DATA_VALUE, [Cost.constant(9)]);
    assert.equal(new AsymptoticClassifier().classify(data).known, false, "El volumen no convierte datos en un escalar CLRS");
    assert.deepEqual(simplifyCostExpression(Cost.call(GUI_VOLUME_MEASURE, [data])), Cost.constant(9));
    const array = Cost.call(GUI_DATA_VALUE, [Cost.constant(20), Cost.constant(2)]);
    assert.deepEqual(simplifyCostExpression(Cost.call("Longitud", [array])), Cost.constant(2));
    assert.equal(simplifyCostExpression(Cost.call("Longitud", [data])).kind, "unknown", "No sustituye volumen por longitud");
});

test("GUI costos: recurrencias conservan costo directo y volumen independiente", () => {
    const scalar = analyze('F(n)\n    si n > 0\n        Mostrar("e")\n        F(n - 1)');
    assert.equal(notation(scalar), "O(n)");
    const data = analyze('F(n, texto)\n    si n > 0\n        Establecer("e", "texto", texto)\n        F(n - 1, texto)\nG(n)\n    F(n, "hola")');
    assert.match(notation(data), /O\((?:m n|n m|m\*n|n\*m)\)/);
    assert.equal(notation(data, 1), "O(n)");
});

test("GUI costos: invalida alias, escrituras, lecturas, ramas y mutación entre funciones", () => {
    for (const body of ['opciones = ["a"]\notras = opciones\nAgregar(otras, "b")\nListaDesplegable("e", opciones)',
        'texto = "a"\nleer texto\nEtiqueta("e", texto)',
        'si usar\n    texto = "a"\nEtiqueta("e", texto)',
        'texto = "a"\ntexto = AMayusculas(texto)\nEtiqueta("e", texto)']) {
        assert.equal(notation(single(body, "usar")), "O(?)", body);
    }
    const report = analyze('F(opciones)\n    ListaDesplegable("e", opciones)\nG(opciones)\n    Agregar(opciones, "otra")\n    F(opciones)');
    assert.equal(notation(report, 1), "O(?)");
    const indirect = analyze('MUTA(opciones)\n    Agregar(opciones, "otra")\nG(opciones)\n    MUTA(opciones)\n    ListaDesplegable("e", opciones)');
    assert.equal(notation(indirect, 1), "O(?)");
});

test("GUI costos: modelos para cada propiedad y resolución local del tipo real", () => {
    for (const component of Object.values(GUI_COMPONENTS)) {
        for (const [name, descriptor] of Object.entries(component.properties)) {
            for (const write of [false, true]) {
                if (!descriptor.access.includes(write ? "W" : "R")) { continue; }
                const cost = guiPropertyCost(descriptor, write);
                assert.ok(cost.kind && cost.formula && cost.detail, `${component.type}.${name}`);
            }
        }
    }
    assert.equal(notation(single('CampoEntrada("e")\nEstablecer("e", "texto", texto)', "texto")), "O(n)");
    assert.equal(notation(single('Ventana("v", "Título")\nEstablecer("v", "modal", Verdadero)')), "O(1)");
    assert.equal(notation(single('DialogoArchivo("v")\nEstablecer("v", "modal", Verdadero)')), "O(?)");
    assert.equal(notation(single('SelectorFecha("c")\nEstablecer("c", "fecha", fecha)', "fecha")), "O(1)");
    assert.equal(notation(single('CuadroLista("l")\nEstablecer("l", "seleccion", seleccion)', "seleccion")), "O(?)");
    assert.equal(notation(single('Establecer("v", "modal", Verdadero)')), "O(?)", "Sin tipo demostrado no se escoge el más barato");
    for (const property of ["__proto__", "constructor", "toString"]) {
        assert.equal(notation(single(`Establecer("e", "${property}", 1)`)), "O(?)");
    }
});

test("GUI costos: los componentes que añade CLRS SDK cuestan como los demás", () => {
    for (const body of [
        'SelectorColor("c")\nEstablecer("c", "color", color)\nescribir Obtener("c", "color")', 'BarraEstado("e")\nEstablecer("e", "visible", FALSO)',
        'Medidor("m", 0, 100)\nEstablecer("m", "bajo", 60)\nescribir Obtener("m", "nivel")', 'BotonMenu("b", "Ver", ["Uno"])\nEstablecer("b", "marco", FALSO)'
    ]) { assert.equal(notation(single(body, "color")), "O(1)", body); }
    // Un color o un número son de tamaño fijo; un texto o unas opciones, no.
    assert.equal(notation(single('BarraEstado("e")\nEstablecer("e", "texto", texto)', "texto")), "O(n)");
    assert.equal(notation(single('BotonMenu("b", texto, ["Uno"])', "texto")), "O(n)");
    assert.equal(notation(single('BotonMenu("b", "Ver", opciones)', "opciones")), "O(n)");
    assert.equal(notation(single('BotonMenu("b", "Ver", ["Uno"])\nEstablecer("b", "opciones", opciones)', "opciones")), "O(?)", "depende también de las anteriores");

    // Conectarlos no ejecuta lo que atiende sus eventos.
    const events = analyze('ELEGIR(id, color)\n    escribir color\nPrincipal()\n    SelectorColor("c")\n    Conectar("c", "color_cambiado", ELEGIR)');
    assert.equal(notation(events, 1), "O(1)");
    // Una función del programa con uno de esos nombres es la suya.
    const own = analyze("Medidor(n)\n    para i = 1 hasta n\n        escribir i\nPRUEBA(n)\n    Medidor(n)");
    assert.equal(notation(own, 1), "O(n)");
});

test("GUI costos: registrar eventos de cambio considera su instantánea inicial", () => {
    const prefix = 'EVENTO(id, texto)\n    escribir texto\nPrincipal()\n    CampoEntrada("e")\n';
    assert.equal(notation(analyze(prefix + '    Conectar("e", "cambio", EVENTO)'), 1), "O(?)");
    assert.equal(notation(analyze(prefix + '    Conectar("e", "activar", EVENTO)'), 1), "O(1)");
    const report = analyze('EVENTO(id)\n    escribir id\nPrincipal(evento)\n    Boton("b", "OK")\n    Conectar("b", evento, EVENTO)');
    assert.equal(notation(report, 1), "O(?)");
    assert.doesNotMatch(JSON.stringify(report.statementsCost[1].costExpression), /TEVENTO/);
});

test("GUI costos: temas, ayuda y retorno GUI opaco mantienen el contrato", () => {
    assert.equal(notation(single('EstablecerTema(nombre)', "nombre")), "O(1)");
    assert.equal(notation(single('EstablecerModoTema("oscuro")')), "O(1)");
    assert.equal(notation(single('ObtenerTema()')), "O(1)");
    for (const definition of Object.values(GUI_FUNCTION_DEFINITIONS)) {
        assert.equal(definition.symbolicEffect.kind, "opaque");
    }
    const runtime = getGuiRuntimeFactorySource();
    assert.doesNotMatch(runtime, /analyzeGuiCosts|GuiCostAnalysis|volumen GUI|costStatus|"cost"|api-catalog|createGuiMediaAdapter|gui\.video|GStreamer/);
});

test("GUI costos: costo de argumentos anidados y regresión de programas sin GUI", () => {
    const report = single('Etiqueta("e", AMayusculas(texto))', "texto");
    assert.equal(notation(report), "O(?)");
    assert.match(report.statementsCost[0].expression, /Longitud\(texto\)/u);
    const plain = single('para i = 1 hasta n\n    escribir i', "n");
    assert.equal(plain.guiCostModel, undefined);
    assert.equal(notation(plain), "O(n)");
    assert.ok(!plain.statementsCost[0].scenarioCost.assumptions.some(a => a.startsWith("GUI:")));
});
