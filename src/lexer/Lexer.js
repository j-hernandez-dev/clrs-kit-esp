// lexer.js

import { Lexer } from "chevrotain";
import { TOKEN_VOCABULARY } from "./TokenVocabulary.js";
import {
  StrayBlockCommentEnd,
  UnterminatedBlockComment
} from "./tokens/Index.js";
import { LexicalError } from "../errors/FrontendErrors.js";
import {
  spanishBlockCommentErrorMessages,
  spanishLexerErrorMessageProvider
} from "../language/diagnostics/SpanishLexerErrorMessageProvider.js";

/**
 * ==================================
 * GADDIS LEXER
 * ==================================
 */

export const GaddisLexer = new Lexer(
  TOKEN_VOCABULARY,
  {
    errorMessageProvider:
      spanishLexerErrorMessageProvider
  }
);

/**
 * ==================================
 * TOKENIZE
 * ==================================
 *
 * Convierte código fuente Gaddis
 * en una secuencia de tokens.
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
  const lexingResult = GaddisLexer.tokenize(sourceCode);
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
      .filter(isBlockCommentError)
      .map(blockCommentDiagnostic)
  ].sort(compareDiagnostics);

  if (diagnostics.length > 0) {
    throw new LexicalError(
      diagnostics.map(diagnostic => diagnostic.message).join("\n"),
      diagnostics[0]?.location ?? null,
      { diagnostics }
    );
  }

  return {
    tokens: lexingResult.tokens,
    blockComments: Object.freeze([
      ...(lexingResult.groups.comments ?? [])
    ])
  };
}

function isBlockCommentError(token) {
  return (
    token.tokenType === UnterminatedBlockComment ||
    token.tokenType === StrayBlockCommentEnd
  );
}

// Se señala el delimitador, no todo el texto que consumió el token.
function blockCommentDiagnostic(token) {
  return {
    message:
      token.tokenType === UnterminatedBlockComment
        ? spanishBlockCommentErrorMessages.unterminated
        : spanishBlockCommentErrorMessages.strayEnd,
    location: {
      startLine: token.startLine,
      startColumn: token.startColumn,
      endLine: token.startLine,
      endColumn: token.startColumn + 1
    }
  };
}

function compareDiagnostics(left, right) {
  return (
    (left.location.startLine ?? 0) - (right.location.startLine ?? 0) ||
    (left.location.startColumn ?? 0) - (right.location.startColumn ?? 0)
  );
}
