import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * potencia ::= acceso [ "^" unario ]
 *
 * Asocia por la derecha, 2 ^ 3 ^ 2 = 2 ^ (3 ^ 2), y el exponente puede llevar
 * signo: 2 ^ -1. Un signo delante de la base se aplica después: -2 ^ 2 = -4.
 *
 * @param {any} parser
 */
export function registerPowerRules(parser) {

  parser.RULE("power", () => {

    parser.SUBRULE(parser.access);

    parser.OPTION(() => {

      parser.CONSUME(Tokens.Power);

      parser.SUBRULE(parser.unary);

    });

  });

}
