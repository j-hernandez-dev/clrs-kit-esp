import { diagramPerformanceCorpus } from "../diagram-performance-corpus.v1.js";

const example = id => diagramPerformanceCorpus.find(item => item.id === id).source;

/** Un texto que ningún motor debe interpretar. */
export const LITERAL = "A & B <img src=x> %%{init: {'securityLevel':'loose'}}%% #60; $$x$$";

/** Los programas que dibuja el ensayo. */
export const PROGRAMS = Object.freeze({
    figures: `Nodo\n    clave: Entero32\n    siguiente: Puntero\n\nNodo.Ver()\n    escribir este.clave\n\nCALCULAR(x)\n    si x < 3\n        retornar "${LITERAL}"\n    retornar 0\n\nMostrar(dato)\n    escribir dato\n\nPrincipal()\n    para i = 3 bajahasta 1\n        n = i\n        mientras n > 0\n            n = n - 1\n    Mostrar(CALCULAR(1))`,
    chain: "si a\n    x = 1\nsino si b\n    x = 2\nsino si c\n    x = 3\nsino\n    x = 4\nmientras x\n    x = FALSO",
    catalog: example("catalog"),
    labels: example("labels")
});
