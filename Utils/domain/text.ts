export const TEXT_LIMITS = {
    taskName: 100,
    description: 1000,
    reason: 500,
    deboardMessage: 500,
} as const;

const NEWLINE = 10;
const FIRST_PRINTABLE = 32;
const DELETE = 127;

const printable = (character: string): boolean => {
    const code = Number(character.codePointAt(0));
    return code === NEWLINE || (code >= FIRST_PRINTABLE && code !== DELETE);
};

export function cleanText(raw: string, max: number): string;
export function cleanText(raw: string | null, max: number): string | null;
export function cleanText(raw: string | null, max: number): string | null {
    if (raw === null) return null;
    return Array.from(raw).filter(printable).slice(0, max).join('');
}
