import js from '@eslint/js';
import security from 'eslint-plugin-security';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import exemptions from './lint-exemptions.json' with { type: 'json' };
import { LAYER_RULE, SIZE_RULES, overrides } from './tools/lintExemptions.js';

const SCHEMAS = ['(^|/)DB/Schemas/', 'Only Utils/DBUtils reads the schemas.'];
const MONGOOSE = ['^mongoose$', 'Only the data layer talks to MongoDB.'];
const DISCORD = ['^discord\\.js$', 'Only the Discord layer uses discord.js.'];
const EXPRESS = ['^express$', 'Only the API uses Express.'];
const DATA_LAYER = ['(^|/)DBUtils/', 'Discord and the API go through Services, not the data layer.'];
const APP_LAYERS = ['(^|/)(API|Discord|Services|DB)/', 'The app layers read Config; Config reads none of them.'];
const CARD_LAYERS = ['(^|/)(API|Discord|Services|DB)/', 'Cards only draw; they read none of the app layers.'];

const layer = (files, banned) => ({
    files,
    rules: { [LAYER_RULE]: ['error', { patterns: banned.map(([regex, message]) => ({ regex, message })) }] },
});

export default tseslint.config(
    {
        ignores: [
            'node_modules/',
            'dist/',
            'coverage/',
            'reports/',
            '.stryker-tmp/',
            'configProd.js',
            'docs/.vitepress/dist/',
            'docs/.vitepress/cache/',
        ],
    },
    js.configs.recommended,
    tseslint.configs.strict,
    security.configs.recommended,
    {
        languageOptions: {
            ecmaVersion: 2024,
            sourceType: 'module',
            globals: globals.node,
        },
        rules: {
            'security/detect-object-injection': 'off',
            'security/detect-non-literal-fs-filename': 'off',
            'no-empty': ['error', { allowEmptyCatch: true }],
            '@typescript-eslint/no-unused-vars': [
                'error',
                {
                    argsIgnorePattern: '^_',
                    varsIgnorePattern: '^_',
                    caughtErrorsIgnorePattern: '^_',
                    destructuredArrayIgnorePattern: '^_',
                    ignoreRestSiblings: true,
                },
            ],
        },
    },
    {
        files: ['tests/**/*.js'],
        rules: {
            'security/detect-non-literal-regexp': 'off',
        },
    },
    {
        files: ['**/*.ts'],
        extends: [tseslint.configs.strictTypeChecked],
        languageOptions: {
            parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
        },
    },
    {
        files: ['Discord/bot.ts'],
        rules: { '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { arguments: false } }] },
    },
    {
        files: ['DB/Schemas/*.ts'],
        rules: { '@typescript-eslint/no-unsafe-class-instance-assignment': 'off' },
    },
    {
        rules: Object.fromEntries(Object.entries(SIZE_RULES).map(([rule, max]) => [rule, ['error', { max }]])),
    },
    {
        files: ['tests/**'],
        rules: { 'max-lines-per-function': 'off' },
    },
    {
        files: ['**/*.{js,ts}'],
        ignores: ['Config/**', 'scripts/**', 'tests/**', 'tools/**', 'eslint.config.js'],
        rules: {
            'no-restricted-properties': [
                'error',
                { object: 'process', property: 'env', message: 'Read settings through Config/, not process.env.' },
            ],
        },
    },
    {
        files: ['**/*.{js,ts,cjs}'],
        ignores: ['scripts/**', 'tools/**', 'tests/**', 'Utils/Backup/**', 'eslint.config.js'],
        rules: { 'no-console': 'error' },
    },
    {
        files: ['ops/mongo/scripts/*.js'],
        languageOptions: {
            sourceType: 'script',
            globals: { db: 'readonly', rs: 'readonly', sleep: 'readonly', print: 'readonly', require: 'readonly' },
        },
        rules: { '@typescript-eslint/no-require-imports': 'off', 'no-console': 'off' },
    },
    {
        files: ['ecosystem.config.cjs', 'Runtime/allocator.cjs'],
        languageOptions: { sourceType: 'commonjs' },
        rules: { '@typescript-eslint/no-require-imports': 'off' },
    },
    layer(['Services/**', 'Utils/domain/**', 'Utils/permissions.ts'], [SCHEMAS, MONGOOSE, DISCORD, EXPRESS]),
    layer(['bot.js', 'Discord/**'], [SCHEMAS, MONGOOSE, EXPRESS, DATA_LAYER]),
    {
        files: ['Discord/commands/**', 'Discord/components/**', 'Discord/notifier.ts', 'Discord/router.ts'],
        rules: {
            'no-restricted-syntax': [
                'error',
                ...['Literal[value=/[^!-~]/]', 'TemplateElement[value.raw=/[^!-~]/]'].map((text) => ({
                    selector: `${text}:not(CallExpression[callee.object.name='console'] *)`,
                    message: 'Wording members see lives in Config/lines; only ids and log lines belong here.',
                })),
            ],
        },
    },
    {
        files: ['Discord/views/**', 'Discord/definitions.ts'],
        ignores: ['Discord/views/format.ts'],
        rules: {
            'no-restricted-syntax': [
                'error',
                ...[
                    'Literal[value=/[^ -~\\n]|[a-z] [a-z]/i]',
                    'TemplateElement[value.raw=/[^ -~\\n]|[a-z] [a-z]/i]',
                ].map((selector) => ({ selector, message: 'Wording members see lives in Config/lines; use say().' })),
            ],
        },
    },
    layer(['API/**'], [SCHEMAS, MONGOOSE, DISCORD, DATA_LAYER]),
    layer(['Config/**'], [SCHEMAS, MONGOOSE, DISCORD, EXPRESS, DATA_LAYER, APP_LAYERS]),
    layer(['Cards/**'], [SCHEMAS, MONGOOSE, DISCORD, EXPRESS, DATA_LAYER, CARD_LAYERS]),
    layer(
        ['DB/**', 'Utils/DBUtils/**', 'Utils/Backup/**', 'Utils/Migrations/**', 'scripts/**', 'tools/**'],
        [DISCORD, EXPRESS],
    ),
    layer(['tools/scale-bot.js'], [EXPRESS]),
    layer(['Staging/**'], [EXPRESS]),
    ...(process.env['LINT_EXEMPTIONS'] === 'ignore' ? [] : overrides(exemptions)),
);
