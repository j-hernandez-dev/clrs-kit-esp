import * as Tokens from "../../lexer/tokens/Index.js";
import { consumeBody } from "../core/BlockRules.js";

/**
 * funcion ::= identificador "(" [ parametros ] ")" cuerpo
 *
 * @param {any} parser
 */
export function registerFunctionDeclarationRules(parser) {

  parser.RULE("functionDeclaration", () => {
    parser.CONSUME(Tokens.Identifier);
    parser.CONSUME(Tokens.LParen);
    parser.OPTION(() => {
      parser.SUBRULE(parser.parameterList);
    });
    parser.CONSUME(Tokens.RParen);
    consumeBody(parser);
  });

}

const PARAMETER_TOKENS = new Set([Tokens.Identifier, Tokens.Comma, Tokens.LBracket, Tokens.RBracket]);

/**
 * Distingue `nombre(parametros)` como declaración o como llamada: la primera
 * abre un bloque. No mira el cuerpo, que debe comunicar sus propios errores.
 *
 * @param {any} parser
 */
export function startsFunctionDeclaration(parser) {
  if (parser.LA(1).tokenType !== Tokens.Identifier || parser.LA(2).tokenType !== Tokens.LParen) {
    return false;
  }

  let index = 3;

  while (PARAMETER_TOKENS.has(parser.LA(index).tokenType)) {
    index += 1;
  }

  return [Tokens.RParen, Tokens.EndOfLine, Tokens.Indent]
    .every((type, offset) => parser.LA(index + offset).tokenType === type);
}
