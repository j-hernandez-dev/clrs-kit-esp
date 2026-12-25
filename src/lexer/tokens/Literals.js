// literals.js

import { createToken } from "chevrotain";
import {
  STRING_LITERAL_PATTERN,
  UNTERMINATED_STRING_PATTERN
} from "../../language/StringLiteralSemantics.js";

/**
 * =========================
 * IDENTIFICADORES
 * =========================
 * variables, funciones, etc.
 */
export const Identifier = createToken({
  name: "Identifier",
  pattern: /[a-zA-Z_][a-zA-Z0-9_]*/,
  label: "identificador"
});

/**
 * =========================
 * NÚMEROS ENTEROS Y DECIMALES
 * =========================
 */
export const NumberLiteral = createToken({
  name: "NumberLiteral",
  pattern: /\d+(\.\d+)?/,
  label: "numero"
});

/**
 * =========================
 * NOTACIÓN CIENTÍFICA
 * =========================
 */
export const ScientificLiteral = createToken({
  name: "ScientificLiteral",
  pattern: /\d+(\.\d+)?[eE][+-]?\d+/,
  label: "numeroCientifico"
});

/**
 * =========================
 * STRINGS
 * =========================
 */
export const StringLiteral = createToken({
  name: "StringLiteral",
  pattern: STRING_LITERAL_PATTERN,
  label: "cadena"
});

/** Comillas sin cierre en su línea; `tokenize` las informa como error. */
export const UnterminatedString = createToken({
  name: "UnterminatedString",
  pattern: UNTERMINATED_STRING_PATTERN,
  label: "cadenaSinCerrar"
});

/**
 * =========================
 * BOOLEAN
 * =========================
 */
export const TrueLiteral =
createToken({
  name: "TrueLiteral",
  pattern: /\bVERDAD\b/,
  label: "VERDAD"
});

export const FalseLiteral =
createToken({
  name: "FalseLiteral",
  pattern: /\bFALSO\b/,
  label: "FALSO"
});

/** Valor nulo, escrito como en la convención pública del lenguaje CLRS. */
export const NullLiteral = createToken({
  name: "NullLiteral",
  pattern: /\bNULO\b/,
  label: "NULO"
});

/**
 * =========================
 * AGRUPACIÓN
 * =========================
 */
export const LITERALS = [
  ScientificLiteral,
  NumberLiteral,

  StringLiteral,

  TrueLiteral,
  FalseLiteral,
  NullLiteral,

  Identifier
];
