// lexer.js

import { createTokenInstance, Lexer } from "chevrotain";
import { TOKEN_VOCABULARY } from "./TokenVocabulary.js";
import {
  And,
  Colon,
  Dot,
  Identifier,
  NewLine,
  Or,
  StrayBlockCommentEnd,
  UnterminatedBlockComment,
  UnterminatedString
} from "./tokens/Index.js";
import { LexicalError } from "../errors/FrontendErrors.js";
import { compareLocations } from "../language/SourceOrder.js";
import {
  spanishLexerErrorMessageProvider,
  spanishUnterminatedMessages
} from "../language/diagnostics/SpanishLexerErrorMessageProvider.js";

const clrsLexer = new Lexer(
  TOKEN_VOCABULARY,
  {
    errorMessageProvider:
      spanishLexerErrorMessageProvider
  }
);

/**
 * Convierte código fuente CLRS en una secuencia de tokens.
 *
 * @param {string} sourceCode
 */
export function tokenize(sourceCode) {
  return tokenizeWithComments(sourceCode).tokens;
}

/**
 * Igual que `tokenize`, pero conserva aparte los comentarios de bloque.
 * Los tokens de comentario nunca se mezclan con los que recibe el parser.
 *
 * @param {string} sourceCode
 * @returns {{tokens: import("chevrotain").IToken[], blockComments: readonly import("chevrotain").IToken[]}}
 */
export function tokenizeWithComments(sourceCode) {
  const lexingResult = clrsLexer.tokenize(sourceCode);
  const diagnostics = [
    ...lexingResult.errors.map(error => ({
      message: error.message,
      location: {
        startLine: error.line ?? null,
        startColumn: error.column ?? null,
        endLine: error.line ?? null,
        endColumn:
          error.column == null
            ? null
            : error.column + Math.max(error.length ?? 1, 1) - 1
      }
    })),
    ...lexingResult.tokens
      .map(unterminatedDiagnostic)
      .filter(Boolean)
  ].sort((left, right) => compareLocations(left.location, right.location));

  if (diagnostics.length > 0) {
    throw new LexicalError(
      diagnostics.map(diagnostic => diagnostic.message).join("\n"),
      diagnostics[0]?.location ?? null,
      { diagnostics }
    );
  }

  return {
    tokens: readFieldNames(lexingResult.tokens),
    blockComments: Object.freeze([
      ...(lexingResult.groups.comments ?? [])
    ])
  };
}

/**
 * Los símbolos de un texto que puede tener errores: los que no se reconocen se
 * omiten. Los comentarios de bloque van aparte, también uno sin cerrar.
 *
 * @param {string} sourceCode
 */
export function scanTokens(sourceCode) {
  const { tokens, groups } = clrsLexer.tokenize(sourceCode);
  const isComment = ({ tokenType }) => tokenType === UnterminatedBlockComment;

  return {
    tokens: readFieldNames(tokens).filter(token => token.tokenType !== NewLine && !isComment(token)),
    comments: [...(groups.comments ?? []), ...tokens.filter(isComment)]
  };
}

/**
 * «y» y «o» son palabras del lenguaje, pero también buenos nombres para un campo.
 * Con un punto delante, como en `p.y`, o con dos puntos detrás, como en
 * `y: Real64`, sólo pueden ser eso.
 */
function readFieldNames(tokens) {
  return tokens.map((token, index) =>
    (token.tokenType === And || token.tokenType === Or) &&
      (tokens[index - 1]?.tokenType === Dot || tokens[index + 1]?.tokenType === Colon)
      ? createTokenInstance(
        Identifier, token.image, token.startOffset, token.endOffset,
        token.startLine, token.endLine, token.startColumn, token.endColumn
      )
      : token);
}

/** Tokens que existen sólo para explicar un comentario o una cadena sin pareja. */
function unterminatedDiagnostic(token) {
  const { startLine, startColumn } = token;
  const at = (message, length) => ({
    message,
    location: { startLine, startColumn, endLine: startLine, endColumn: startColumn + length - 1 }
  });

  switch (token.tokenType) {
    // De un comentario se señala el delimitador, no todo lo que abarca.
    case UnterminatedBlockComment:
      return at(spanishUnterminatedMessages.comment, 2);
    case StrayBlockCommentEnd:
      return at(spanishUnterminatedMessages.commentEnd, 2);
    case UnterminatedString:
      return at(spanishUnterminatedMessages.string(token.image), token.image.length);
    default:
      return null;
  }
}
