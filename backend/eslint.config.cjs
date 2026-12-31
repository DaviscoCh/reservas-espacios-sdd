
const { defineConfig } = require('eslint/config');
const js = require('@eslint/js');
const tsParser = require('@typescript-eslint/parser');
const tsPlugin = require('@typescript-eslint/eslint-plugin');
const globals = require('globals');

module.exports = defineConfig([
    {
        ignores: [
            'dist/**',
            'node_modules/**',
            'coverage/**',
        ],
    },
    {
        files: ['**/*.ts'],

        extends: [
            js.configs.recommended,
            ...tsPlugin.configs['flat/recommended'],
        ],

        languageOptions: {
            parser: tsParser,
            ecmaVersion: 2021,
            sourceType: 'module',
            globals: {
                ...globals.node,
                ...globals.jest,
            },
        },

        rules: {
            '@typescript-eslint/no-unused-vars': [
                'error',
                {
                    argsIgnorePattern: '^_',
                },
            ],
        },
    },
]);
