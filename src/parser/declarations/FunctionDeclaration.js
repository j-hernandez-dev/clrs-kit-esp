import * as Tokens from "../../lexer/tokens/Index.js";
import { consumeBody } from "../core/BlockRules.js";

/**
 * funcion ::= [ identificador "." ] identificador "(" [ parametros ] ")" cuerpo
 *
 * Con el nombre de una estructura delante es un método suyo: `Persona.CumplirAnios()`.
 *
 * @param {any} parser
 */
export function registerFunctionDeclarationRules(parser) {

  parser.RULE("functionDeclaration", () => {
    parser.CONSUME(Tokens.Identifier);
    parser.OPTION2(() => {
      parser.CONSUME(Tokens.Dot);
      parser.CONSUME2(Tokens.Identifier);
    });
    parser.CONSUME(Tokens.LParen);
    parser.OPTION(() => {
      parser.SUBRULE(parser.parameterList);
    });
    parser.CONSUME(Tokens.RParen);
    consumeBody(parser);
  });

}

const HEADERS = [
  [Tokens.Identifier, Tokens.LParen],
  [Tokens.Identifier, Tokens.Dot, Tokens.Identifier, Tokens.LParen]
];
const PARAMETER_TOKENS = new Set([Tokens.Identifier, Tokens.Comma, Tokens.LBracket, Tokens.RBracket]);

/**
 * Distingue `nombre(parametros)` como declaración o como llamada: la primera
 * abre un bloque. No mira el cuerpo, que debe comunicar sus propios errores.
 *
 * @param {any} parser
 */
export function startsFunctionDeclaration(parser) {
  const startsWith = types => types.every((type, offset) => parser.LA(offset + 1).tokenType === type);
  const header = HEADERS.find(startsWith);

  if (header === undefined) {
    return false;
  }

  let index = header.length + 1;

  while (PARAMETER_TOKENS.has(parser.LA(index).tokenType)) {
    index += 1;
  }

  return [Tokens.RParen, Tokens.EndOfLine, Tokens.Indent]
    .every((type, offset) => parser.LA(index + offset).tokenType === type);
}
