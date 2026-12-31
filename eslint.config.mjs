import js from "@eslint/js";
import globals from "globals";

// ESLint no relaciona por sí solo `<Icon />` con la variable `Icon`: sin esto,
// un componente en uso parece sobrar y uno sin importar pasa inadvertido hasta
// que la vista falla al abrirse.
const jsxComponents = {
    create(context) {
        const isDeclared = (scope, name) =>
            scope != null && (scope.set.has(name) || isDeclared(scope.upper, name));

        return {
            JSXOpeningElement(node) {
                let target = node.name;

                while (target.type === "JSXMemberExpression") {
                    target = target.object;
                }

                if (target.type !== "JSXIdentifier" || /^[a-z]/u.test(target.name)) {
                    return;
                }

                if (!isDeclared(context.sourceCode.getScope(node), target.name)) {
                    context.report({ node: target, message: `El componente «${target.name}» no está importado.` });
                }

                context.sourceCode.markVariableAsUsed(target.name, target);
            }
        };
    }
};

export default [
    {
        ignores: [
            "**/node_modules/**",
            "**/dist/**",
            "**/extension-dist/**",
            "**/.vscode-test/**",
            "**/.clrs/**",
            ".runtime/**",
            "clrs-sdk/**",
            "maquetas/**"
        ]
    },
    {
        files: ["**/*.{js,mjs,cjs,jsx}"],
        plugins: { clrs: { rules: { "jsx-components": jsxComponents } } },
        languageOptions: {
            ecmaVersion: 2024,
            sourceType: "module",
            // Node lo incluye desde la versión 22.
            globals: { ...globals.node, WebSocket: "readonly" },
            parserOptions: { ecmaFeatures: { jsx: true } }
        },
        rules: {
            ...js.configs.recommended.rules,
            "clrs/jsx-components": "error",
            // `{ versión, ...resto }` es la forma de quitar un campo.
            "no-unused-vars": ["error", { ignoreRestSiblings: true }],
            // Los colores de la terminal y los nombres de archivo no válidos se
            // reconocen por sus caracteres de control.
            "no-control-regex": "off",
            // Las pruebas comparan texto con su sangría tal como se escribe.
            "no-regex-spaces": "off"
        }
    },
    {
        files: ["**/*.cjs"],
        languageOptions: { sourceType: "commonjs" }
    },
    {
        files: ["frontend/src/**", "test/fixtures/webview/**", "scripts/diagram/browser-probe.mjs"],
        languageOptions: { globals: globals.browser }
    },
    {
        files: ["test/extension/**"],
        languageOptions: { globals: globals.mocha }
    }
];
