/**
 *
 * ExpressionVisitor.js
 *
 * ==================================
 * EXPRESSION VISITOR
 * ==================================
 *
 * Convierte CST de expresiones
 * generado por Chevrotain a AST.
 *
 */

import { ASTFactory } from "../utils/ASTFactory.js";
import { CSTAdapter } from "../utils/CSTAdapter.js";
import { NodeTypes } from "../core/NodeTypes.js";
import { LocationHelper } from "../utils/LocationHelper.js";


export class ExpressionVisitor {


    /**
     * Punto de entrada general.
     * @param {any} ctx
     * @returns {any}
     */
    visitExpression(ctx) {

        if (!ctx) {
            throw new Error(
                "visitExpression received null"
            );
        }

        /*
         * expression
         *     -> logical
         */
        const logical =
            CSTAdapter.first(ctx, "logical");


        if (logical) {
            return this.visitLogical(logical);
        }


        /*
         * Permitir recibir reglas internas
         */
        if (CSTAdapter.has(ctx, "logicalOr")) {
            return this.visitLogicalOr(ctx);
        }


        if (CSTAdapter.has(ctx, "logicalAnd")) {
            return this.visitLogicalAnd(ctx);
        }


        if (CSTAdapter.has(ctx, "comparison")) {
            return this.visitComparison(ctx);
        }


        if (CSTAdapter.has(ctx, "additive")) {
            return this.visitAdditive(ctx);
        }


        throw new Error(
            `Expression node not supported: ${ctx.name}`
        );
    }

    /**
     * @param {any} ctx
     * @returns {any}
     */
    visitLogical(ctx) {

        const logicalOr =
            CSTAdapter.first(ctx, "logicalOr");


        return this.visitLogicalOr(
            logicalOr ?? ctx
        );
    }

    /**
     * @param {any} ctx
     * @returns {any}
     */
    visitLogicalOr(ctx) {

        let node =
            this.visitLogicalAnd(
                CSTAdapter.first(ctx, "logicalAnd")
            );


        const operators =
            CSTAdapter.get(ctx, "Or");


        const operands =
            CSTAdapter.get(ctx, "logicalAnd");


        for (let i = 0; i < operators.length; i++) {


            const right =
                this.visitLogicalAnd(
                    operands[i + 1]
                );


            const location =
                LocationHelper.fromMerge(
                    node.location,
                    right.location
                );


            node =
                ASTFactory.logical(
                    "||",
                    node,
                    right,
                    location
                );
        }


        return node;
    }


    /**
     * @param {any} ctx
     * @returns {any}
     */
    visitLogicalAnd(ctx) {

        let node =
            this.visitLogicalNot(
                CSTAdapter.first(ctx, "logicalNot")
            );

        const operators =
            CSTAdapter.get(ctx, "And");

        const operands =
            CSTAdapter.get(ctx, "logicalNot");

        for (let i = 0; i < operators.length; i++) {

            const right =
                this.visitLogicalNot(
                    operands[i + 1]
                );


            const location =
                LocationHelper.fromMerge(
                    node.location,
                    right.location
                );


            node =
                ASTFactory.logical(
                    "&&",
                    node,
                    right,
                    location
                );
        }

        return node;
    }

    /**
     * @param {any} ctx
     * @returns {any}
     */
    visitLogicalNot(ctx) {


        if (CSTAdapter.has(ctx, "Not")) {

            let node =
                CSTAdapter.first(
                    ctx,
                    "logicalNot"
                )
                ??
                CSTAdapter.first(
                    ctx,
                    "comparison"
                );

            const operand =
                this.visitLogicalNot(node);

            const notToken = CSTAdapter.token(
                ctx,
                "Not"
            )

            const location =
                LocationHelper.fromMerge(
                    LocationHelper.fromTokens(notToken),
                    operand.location
                );

            return ASTFactory.logicalNot(
                "!",
                operand,
                location
            );
        }

        return this.visitComparison(
            CSTAdapter.first(ctx, "comparison")
        );
    }

    /**
     * @param {any} ctx
     * @returns {any}
     */
    visitComparison(ctx) {

        let node =
            this.visitAdditive(
                CSTAdapter.first(ctx, "additive")
            );

        const operands =
            CSTAdapter.get(ctx, "additive");

        if (operands.length > 1) {


            const operator =
                [
                    "LessThan",
                    "GreaterThan",
                    "Equal",
                    "NotEqual",
                    "LessOrEqual",
                    "GreaterOrEqual"
                ]
                    .map(
                        x => CSTAdapter.first(ctx, x)
                    )
                    .find(Boolean);

            const right =
                this.visitAdditive(
                    operands[1]
                );

            const location =
                LocationHelper.fromMerge(
                    node.location,
                    right.location
                );

            node =
                ASTFactory.binary(
                    operator.image,
                    node,
                    right,
                    location
                );
        }

        return node;
    }

    /**
     * @param {any} ctx
     * @returns {any}
     */
    visitAdditive(ctx) {

        let node =
            this.visitMultiplicative(
                CSTAdapter.first(
                    ctx,
                    "multiplicative"
                )
            );


        const operands =
            CSTAdapter.get(
                ctx,
                "multiplicative"
            );


        const operators =
            [
                ...CSTAdapter.get(ctx, "Plus"),
                ...CSTAdapter.get(ctx, "Minus")
            ]
                .sort(
                    (a, b) =>
                        a.startOffset - b.startOffset
                );



        for (
            let i = 0;
            i < operators.length;
            i++
        ) {

            const right = this.visitMultiplicative(operands[i + 1]);

            const location =
                LocationHelper.fromMerge(
                    node.location,
                    right.location
                );

            node =
                ASTFactory.binary(
                    operators[i].image,
                    node,
                    right,
                    location
                );
        }


        return node;
    }

    /**
     * @param {any} ctx
     * @returns {any}
     */
    visitMultiplicative(ctx) {
        let node =
            this.visitUnary(
                CSTAdapter.first(
                    ctx,
                    "unary"
                )
            );

        const operands =
            CSTAdapter.get(
                ctx,
                "unary"
            );

        const operators =
            [
                ...CSTAdapter.get(ctx, "Multiply"),
                ...CSTAdapter.get(ctx, "Divide"),
                ...CSTAdapter.get(ctx, "Mod")
            ]
                .sort(
                    (a, b) =>
                        a.startOffset - b.startOffset
                );

        for (
            let i = 0;
            i < operators.length;
            i++
        ) {

            const right = this.visitUnary(operands[i + 1]);

            const location =
                LocationHelper.fromMerge(
                    node.location,
                    right.location
                );

            node =
                ASTFactory.binary(
                    operators[i].image,
                    node,
                    right,
                    location
                );
        }

        return node;
    }

    /**
     * @param {any} ctx
     * @returns {any}
     */
    visitUnary(ctx) {

        if (
            CSTAdapter.has(ctx, "Minus")
            ||
            CSTAdapter.has(ctx, "Plus")
        ) {

            const operator =
                CSTAdapter.token(ctx, "Minus")
                ??
                CSTAdapter.token(ctx, "Plus");

            const operand =
                this.visitUnary(
                    CSTAdapter.first(ctx, "unary")
                );

            const location =
                LocationHelper.fromMerge(
                    LocationHelper.fromTokens(operator),
                    operand.location
                );

            return ASTFactory.unary(
                operator.image,
                operand,
                location
            );
        }

        return this.visitPower(
            CSTAdapter.first(ctx, "power")
        );
    }

    /**
     * @param {any} ctx
     * @returns {any}
     */
    visitPower(ctx) {

        const dereference = CSTAdapter.first(ctx, "dereference");
        const node = dereference == null
            ? this.visitAccess(CSTAdapter.first(ctx, "access"))
            : this.visitDereference(dereference);

        const exponent =
            CSTAdapter.first(
                ctx,
                "unary"
            );


        if (!exponent) {
            return node;
        }

        const right = this.visitUnary(exponent);

        const location =
            LocationHelper.fromMerge(
                node.location,
                right.location
            );

        return ASTFactory.binary(
            "^",
            node,
            right,
            location
        );
    }

    /**
     * @param {any} ctx
     * @returns {any}
     */
    visitDereference(ctx) {
        const nested = CSTAdapter.first(ctx, "dereference");

        return ASTFactory.dereference(
            nested == null
                ? this.visitAccess(CSTAdapter.first(ctx, "access"))
                : this.visitDereference(nested),
            LocationHelper.from(ctx)
        );
    }

    /**
     * @param {any} ctx
     * @returns {any}
     * =========================
     * ACCESS
     * =========================
     * @param {any} ctx
     */
    visitAccess(ctx) {


        if (!ctx) {
            throw new Error(
                "visitAccess received null"
            );
        }


        const primary =
            CSTAdapter.first(
                ctx,
                "primary"
            );


        if (!primary) {
            throw new Error(
                "Access without primary"
            );
        }


        const base =
            this.visitPrimary(primary);



        const indexes =
            (
                CSTAdapter.get(
                    ctx,
                    "expression"
                ) ?? []
            )
                .map((/** @type {any} */ expr) =>
                    this.visitExpression(expr)
                );

        return this.visitFieldSelections(
            this.createAccess(base, indexes, ctx),
            ctx
        );
    }

    /**
     * `x`, o `matriz[i][j]` si tiene índices.
     *
     * @param {any} identifier
     * @param {any[]} indexes
     * @param {any} ctx
     */
    createAccess(identifier, indexes, ctx) {
        return indexes.length === 0
            ? identifier
            : ASTFactory.access(identifier, indexes, LocationHelper.fromMerge(
                identifier.location,
                LocationHelper.fromTokens(CSTAdapter.get(ctx, "RBracket").at(-1))
            ));
    }

    /**
     * Los `.campo` que siguen a una expresión: cada uno se lee de lo anterior.
     *
     * @param {any} base
     * @param {any} ctx
     */
    visitFieldSelections(base, ctx) {
        return CSTAdapter.get(ctx, "fieldSelection").reduce((object, selection) => {
            const name = CSTAdapter.token(selection, "Identifier");

            return ASTFactory.fieldAccess(
                object,
                ASTFactory.fieldName(name.image, LocationHelper.fromTokens(name)),
                CSTAdapter.get(selection, "expression").map(index => this.visitExpression(index)),
                LocationHelper.fromMerge(object.location, LocationHelper.from(selection))
            );
        }, base);
    }

    /**
     * Donde se guarda un valor: ver `LValue`.
     *
     * @param {any} ctx
     */
    visitPlace(ctx) {
        const dereference = CSTAdapter.first(ctx, "dereference");

        if (dereference != null) {
            return this.visitDereference(dereference);
        }

        const call = CSTAdapter.first(ctx, "functionCall");
        const group = CSTAdapter.first(ctx, "group");
        const name = CSTAdapter.token(ctx, "Identifier");
        const base = call != null
            ? this.visitFunctionCall(call)
            : group != null
                ? this.createGroup(group, ctx)
                : this.createAccess(
                    ASTFactory.identifier(name.image, LocationHelper.fromTokens(name)),
                    CSTAdapter.get(ctx, "expression").map(index => this.visitExpression(index)),
                    ctx
                );

        return this.visitFieldSelections(base, ctx);
    }

    /**
     * @param {any} expression
     * @param {any} ctx el nodo que tiene sus paréntesis
     */
    createGroup(expression, ctx) {
        return ASTFactory.group(
            this.visitExpression(expression),
            LocationHelper.fromMerge(CSTAdapter.token(ctx, "LParen"), CSTAdapter.token(ctx, "RParen"))
        );
    }

    /**
     * @param {any} ctx
     * @returns {any}
     */
    visitPrimary(ctx) {

        /*
         * =========================
         * ARRAY LITERAL
         * =========================
         */

        if (CSTAdapter.has(ctx, "arrayLiteral")) {
            return this.visitArrayLiteral(
                CSTAdapter.first(ctx, "arrayLiteral")
            );
        }

        /*
         * =========================
         * NUMBER
         * =========================
         */

        if (CSTAdapter.has(ctx, "NumberLiteral")) {

            const token =
                CSTAdapter.token(
                    ctx,
                    "NumberLiteral"
                );

            const location = LocationHelper.fromTokens(token);

            return ASTFactory.literal(
                NodeTypes.NUMBER_LITERAL,
                Number(token.image),
                location
            );

        }

        /*
         * =========================
         * SCIENTIFIC
         * =========================
         */

        if (CSTAdapter.has(ctx, "ScientificLiteral")) {

            const token =
                CSTAdapter.token(
                    ctx,
                    "ScientificLiteral"
                );

            const location = LocationHelper.fromTokens(token);

            return ASTFactory.literal(
                NodeTypes.SCIENTIFIC_LITERAL,
                Number(token.image),
                location
            );

        }

        /*
         * =========================
         * STRING
         * =========================
         */

        if (CSTAdapter.has(ctx, "StringLiteral")) {

            const token =
                CSTAdapter.token(
                    ctx,
                    "StringLiteral"
                );

            const location = LocationHelper.fromTokens(token);

            return ASTFactory.literal(
                NodeTypes.STRING_LITERAL,
                token.image.substring(1, token.image.length - 1),
                location
            );

        }

        /*
         * =========================
         * BOOLEAN
         * =========================
         */

        if (CSTAdapter.has(ctx, "TrueLiteral")) {

            const token =
                CSTAdapter.token(
                    ctx,
                    "TrueLiteral"
                );

            const location = LocationHelper.fromTokens(token);
            const value = "TRUE";

            return ASTFactory.literal(
                NodeTypes.BOOLEAN_LITERAL,
                value,
                location
            );

        }

        if (CSTAdapter.has(ctx, "FalseLiteral")) {

            const token =
                CSTAdapter.token(
                    ctx,
                    "FalseLiteral"
                );

            const location = LocationHelper.fromTokens(token);
            const value = "FALSE";


            return ASTFactory.literal(
                NodeTypes.BOOLEAN_LITERAL,
                value,
                location
            );
        }

        if (CSTAdapter.has(ctx, "NullLiteral")) {
            const token = CSTAdapter.token(ctx, "NullLiteral");
            return ASTFactory.literal(
                NodeTypes.NULL_LITERAL,
                null,
                LocationHelper.fromTokens(token)
            );
        }

        /*
        * =========================
        * ARRAY ACCESS
        * =========================
        */

        if (
            CSTAdapter.has(ctx, "access")
        ) {

            return this.visitAccess(
                CSTAdapter.first(
                    ctx,
                    "access"
                )
            );

        }

        /*
         * =========================
         * IDENTIFIER
         * =========================
         */

        if (CSTAdapter.has(ctx, "Identifier")) {

            const identifier =
                CSTAdapter.token(
                    ctx,
                    "Identifier"
                );

            const identifierLocation =
                LocationHelper.fromTokens(
                    identifier
                );

            return ASTFactory.identifier(
                identifier.image,
                identifierLocation
            );

        }

        /*
         * =========================
         * FUNCTION CALL
         * =========================
         */

        if (CSTAdapter.has(ctx, "functionCall")) {

            return this.visitFunctionCall(
                CSTAdapter.first(
                    ctx,
                    "functionCall"
                )
            );

        }

        /*
         * =========================
         * GROUP EXPRESSION
         * =========================
         */
        if (CSTAdapter.has(ctx, "expression")) {
            return this.createGroup(CSTAdapter.first(ctx, "expression"), ctx);
        }

        throw new Error(
            `Primary not supported: ${ctx.name}`
        );

    }

    /**
     * Construye una expresión literal de arreglo. Los elementos vuelven a
     * pasar por visitExpression, por lo que el anidamiento no necesita un
     * tratamiento especial.
     *
     * @param {any} ctx
     * @returns {any}
     */
    visitArrayLiteral(ctx) {
        if (!ctx) {
            throw new Error(
                "visitArrayLiteral received null"
            );
        }

        const elements =
            CSTAdapter.get(ctx, "expression")
                .map(expression =>
                    this.visitExpression(expression)
                );

        return ASTFactory.arrayExpression(
            elements,
            LocationHelper.from(ctx)
        );
    }

    /**
     * @param {any} ctx
     * @returns {any}
     */
    visitFunctionCall(ctx) {

        const identifier =
            CSTAdapter.token(
                ctx,
                "Identifier"
            );

        if (!identifier) {
            throw new Error(
                "FunctionCall has no identifier"
            );
        }

        const identifierLocation =
            LocationHelper.fromTokens(
                identifier
            );

        const identifierNode = ASTFactory.identifier(
            identifier.image,
            identifierLocation
        );

        const argumentList =
            CSTAdapter.first(ctx, "argumentsList");

        let args = [];

        if (argumentList) {

            const expressions =
                CSTAdapter.get(
                    argumentList,
                    "expression"
                ) ?? [];

            args =
                expressions.map(
                    (/** @type {any} */ expr) =>
                        this.visitExpression(expr)
                );
        }

        const location = LocationHelper.from(ctx);

        return ASTFactory.functionCall(
            identifierNode,
            args,
            location
        );
    }
}
