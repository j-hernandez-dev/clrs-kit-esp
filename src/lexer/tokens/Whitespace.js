// whitespace.js

import { createToken, Lexer } from "chevrotain";

/**
 * =========================
 * WHITESPACE
 * =========================
 * Espacios, tabulaciones y saltos de línea.
 * Se ignoran durante el análisis léxico.
 */
export const WhiteSpace = createToken({
  name: "WhiteSpace",
  pattern: /[ \t]+/,
  group: Lexer.SKIPPED
});

/**
 * INDENT
 */

export const NewLine = createToken({
  name: "NewLine",
  pattern: /\r?\n/,
  label: "nuevaLinea"
});

export const Indent = createToken({
  name: "Indent",
  pattern: Lexer.NA,
  label: "indentación"
});

export const Dedent = createToken({
  name: "Dedent",
  pattern: Lexer.NA,
  label: "desindentación"
});

/** Cierra una instrucción o el encabezado de un bloque; ver `withLineEnds`. */
export const EndOfLine = createToken({
  name: "EndOfLine",
  pattern: Lexer.NA,
  label: "final de línea"
});

/**
 * =========================
 * EXPORT LIST
 * =========================
 */
export const WHITESPACE = [
  WhiteSpace,
  NewLine,
  Indent,
  Dedent,
  EndOfLine
];