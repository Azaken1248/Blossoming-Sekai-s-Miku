import { buildSpec, GROUPS } from '../API/v1/docs/spec.ts';

export const SITE = 'docs/api';

const ACCESS = {
    public: 'Anyone.',
    open: 'Open when `READ_ACCESS=public`. When gated, see [Access](./index.md#access).',
    apiKey: 'An API key with the `write` scope in `x-api-key`.',
    session: 'A website login, with the `x-csrf-token` header.',
};

const accessOf = (security) => {
    if (security.length === 0) return ACCESS.public;
    if (security.some((option) => Object.keys(option).length === 0)) return ACCESS.open;
    return Object.keys(security[0]).includes('apiKey') ? ACCESS.apiKey : ACCESS.session;
};

const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');

const typeOf = (schema) => (schema.enum ? schema.enum.map((value) => `\`${value}\``).join(', ') : schema.type);

const rulesOf = (schema) =>
    [
        schema.pattern && `matches \`${schema.pattern}\``,
        schema.minimum !== undefined && `${schema.exclusiveMinimum ? 'above' : 'at least'} ${schema.minimum}`,
        schema.maximum !== undefined && `at most ${schema.maximum}`,
        schema.minLength !== undefined && `${schema.minLength} to ${schema.maxLength} characters`,
        schema.minLength === undefined && schema.maxLength !== undefined && `up to ${schema.maxLength} characters`,
        schema.default !== undefined && `default \`${JSON.stringify(schema.default)}\``,
        schema.description,
    ]
        .filter(Boolean)
        .join('; ');

const table = (header, rows) => [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`),
    '',
];

const parameterRows = (parameters, spec) =>
    parameters.map((parameter) => {
        const resolved = parameter.$ref ? spec.components.parameters[parameter.$ref.split('/').pop()] : parameter;
        return [
            `\`${resolved.name}\``,
            resolved.in,
            typeOf(resolved.schema),
            resolved.required ? 'yes' : 'no',
            rulesOf(resolved.schema) || resolved.description || '',
        ];
    });

const bodyRows = (operation) => {
    const schema = operation.requestBody.content['application/json'].schema;
    const required = new Set(schema.required);
    return Object.entries(schema.properties).map(([name, property]) => [
        `\`${name}\``,
        typeOf(property),
        required.has(name) ? 'yes' : 'no',
        rulesOf(property),
    ]);
};

const answerRows = (operation) =>
    Object.entries(operation.responses).map(([status, answer]) => [
        status,
        answer.description,
        Object.keys(answer.content).join(', '),
    ]);

const section = (path, method, operation, spec) => [
    `## ${operation.summary}`,
    '',
    `\`${method.toUpperCase()} /api/v1${path}\``,
    '',
    operation.description,
    '',
    `**Who may call it:** ${accessOf(operation.security)}`,
    '',
    ...(operation.parameters.length
        ? [
              '**Parameters**',
              '',
              ...table(['Name', 'In', 'Type', 'Required', 'Rules'], parameterRows(operation.parameters, spec)),
          ]
        : []),
    ...(operation.requestBody
        ? ['**JSON body**', '', ...table(['Field', 'Type', 'Required', 'Rules'], bodyRows(operation))]
        : []),
    '**Answers**',
    '',
    ...table(['Status', 'Meaning', 'Content type'], answerRows(operation)),
];

const operationsIn = (spec, group) =>
    Object.entries(spec.paths).flatMap(([path, methods]) =>
        Object.entries(methods)
            .filter(([, operation]) => operation.tags.includes(group))
            .map(([method, operation]) => section(path, method, operation, spec)),
    );

export const slugOf = (group) => group.toLowerCase();

export const renderPages = (spec = buildSpec()) => {
    const pages = {};
    for (const group of GROUPS) {
        const sections = operationsIn(spec, group);
        if (sections.length === 0) throw new Error(`No routes in the ${group} group`);
        pages[`${slugOf(group)}.md`] = [`# ${group}`, '', ...sections.flat()].join('\n');
    }
    return pages;
};

export const renderSpec = (spec = buildSpec()) => `${JSON.stringify(spec, null, 4)}\n`;
