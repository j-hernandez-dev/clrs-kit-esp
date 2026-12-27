import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * potencia    ::= ( acceso | desreferencia ) [ "^" unario ]
 * desreferencia ::= "*" ( desreferencia | acceso )
 *
 * Asocia por la derecha, 2 ^ 3 ^ 2 = 2 ^ (3 ^ 2), y el exponente puede llevar
 * signo: 2 ^ -1. Un signo delante de la base se aplica después: -2 ^ 2 = -4. En
 * cambio, `*p ^ 2` eleva el valor al que apunta `p`, y `*p[0]` es `*(p[0])`.
 *
 * @param {any} parser
 */
export function registerPowerRules(parser) {

  parser.RULE("power", () => {

    parser.OR([
      { ALT: () => parser.SUBRULE(parser.dereference) },
      { ALT: () => parser.SUBRULE(parser.access) }
    ]);

    parser.OPTION(() => {

      parser.CONSUME(Tokens.Power);

      parser.SUBRULE(parser.unary);

    });

  });

  parser.RULE("dereference", () => {

    parser.CONSUME(Tokens.Multiply);

    parser.OR([
      { ALT: () => parser.SUBRULE(parser.dereference) },
      { ALT: () => parser.SUBRULE(parser.access) }
    ]);

  });

}
