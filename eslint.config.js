import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import jsdoc from 'eslint-plugin-jsdoc';

export default tseslint.config(
    { ignores: ['dist', 'node_modules', '.dependency-cruiser.cjs'] },
    ...tseslint.configs.recommended,
    prettier,
    {
        plugins: { jsdoc },
        rules: {
            '@typescript-eslint/consistent-type-imports': 'error',
            '@typescript-eslint/consistent-type-definitions': ['error', 'type'],
            curly: ['error', 'all'],
            'no-var': 'error',
            'prefer-const': 'error',
            'one-var': ['error', 'never'],
            'max-nested-callbacks': ['error', 4],
            'spaced-comment': ['error', 'always'],
            'jsdoc/require-jsdoc': [
                'error',
                {
                    publicOnly: true,
                    require: {
                        FunctionDeclaration: true,
                        ClassDeclaration: true,
                        MethodDefinition: true,
                        ArrowFunctionExpression: true,
                    },
                    checkConstructors: false,
                    checkGetters: false,
                },
            ],
            '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
        },
    },
);
