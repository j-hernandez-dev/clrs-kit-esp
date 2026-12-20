// comments.js

import { createToken, Lexer } from "chevrotain";

/**
 * =========================
 * COMENTARIOS DE LÍNEA
 * =========================
 * // comentario
 */
export const LineComment = createToken({
  name: "LineComment",
  pattern: /\/\/[^\n\r]*/,
  label: "lineaComentario",
  group: Lexer.SKIPPED
});

/**
 * =========================
 * COMENTARIOS DE BLOQUE
 * =========================
 * /* comentario *\/
 *
 * Pueden ocupar varias líneas. No se anidan: el comentario termina en el
 * primer cierre, como en C, Java o JavaScript.
 *
 * No llegan al parser: el grupo los separa para que el análisis de sangría
 * sepa dónde termina un comentario de varias líneas.
 */
export const BlockComment = createToken({
  name: "BlockComment",
  pattern: /\/\*[\s\S]*?\*\//,
  label: "bloqueComentario",
  line_breaks: true,
  group: "comments"
});

/**
 * Apertura sin cierre. Consume el resto del archivo para que `/*` no se lea
 * como división seguida de multiplicación; `tokenize` lo informa como error.
 */
export const UnterminatedBlockComment = createToken({
  name: "UnterminatedBlockComment",
  pattern: /\/\*[\s\S]*/,
  label: "comentarioSinCerrar",
  line_breaks: true
});

/**
 * Cierre sin apertura. Ninguna expresión válida contiene `*` seguido de `/`,
 * así que se informa como error en lugar de leerse como dos operadores.
 */
export const StrayBlockCommentEnd = createToken({
  name: "StrayBlockCommentEnd",
  pattern: /\*\//,
  label: "cierreComentarioSinApertura"
});

/**
 * =========================
 * EXPORT LIST
 * =========================
 * Deben preceder a los operadores `/` y `*`.
 */
export const COMMENTS = [
  LineComment,
  BlockComment,
  UnterminatedBlockComment,
  StrayBlockCommentEnd
];
