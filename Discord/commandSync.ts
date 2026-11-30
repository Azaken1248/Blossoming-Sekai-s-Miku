interface ChoiceShape {
    readonly name: string;
    readonly value: string | number;
}

export interface OptionShape {
    readonly type: number;
    readonly name: string;
    readonly description: string;
    readonly required?: boolean;
    readonly autocomplete?: boolean;
    readonly min_value?: number;
    readonly max_value?: number;
    readonly min_length?: number;
    readonly max_length?: number;
    readonly choices?: readonly ChoiceShape[];
    readonly options?: readonly OptionShape[];
}

export interface CommandShape {
    readonly name: string;
    readonly description: string;
    readonly type?: number;
    readonly options?: readonly OptionShape[];
}

const CHAT_INPUT = 1;

const option = (shape: OptionShape): unknown => ({
    type: shape.type,
    name: shape.name,
    description: shape.description,
    required: shape.required ?? false,
    autocomplete: shape.autocomplete ?? false,
    min_value: shape.min_value ?? null,
    max_value: shape.max_value ?? null,
    min_length: shape.min_length ?? null,
    max_length: shape.max_length ?? null,
    choices: (shape.choices ?? []).map(({ name, value }) => ({ name, value })),
    options: (shape.options ?? []).map(option),
});

const canonical = (commands: readonly CommandShape[]): string =>
    JSON.stringify(
        [...commands]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((command) => ({
                name: command.name,
                description: command.description,
                type: command.type ?? CHAT_INPUT,
                options: (command.options ?? []).map(option),
            })),
    );

export const sameCommands = (current: readonly CommandShape[], wanted: readonly CommandShape[]): boolean =>
    canonical(current) === canonical(wanted);
