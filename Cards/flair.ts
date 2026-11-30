export interface Flair {
    readonly label: string;
    readonly colour: string;
}

const ARCHITECT: Flair = { label: 'Architect', colour: '#cba6f7' };
const FOUNDER: Flair = { label: 'Founder', colour: '#f9e2af' };

const FLAIR: Readonly<Record<string, readonly Flair[]>> = {
    '1213817849693478972': [ARCHITECT],
    '657310325925740561': [FOUNDER],
    '799240925921542194': [FOUNDER],
};

const QUOTES: Readonly<Record<string, string>> = {
    '383329758697750528':
        "My confusion has expanded from the size of Miyamasuzaka Girls' Academy to the size of Shibuya, Tokyo.",
};

export const flairOf = (discordId: string): readonly Flair[] => FLAIR[discordId] ?? [];

export const quoteOf = (discordId: string, description: string): string => QUOTES[discordId] ?? description;
