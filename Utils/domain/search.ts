export const MAX_SEARCH_LENGTH = 100;

export const GRAM_LENGTH = 3;
export const PREFIX_MARK = '^';
export const SEARCH_TIME_MS = 2_000;

const lettersOf = (text: string): string[] => Array.from(text.toLowerCase());

const piecesOf = (letters: readonly string[]): string[] =>
    letters
        .slice(0, Math.max(0, letters.length - GRAM_LENGTH + 1))
        .map((_letter, start) => letters.slice(start, start + GRAM_LENGTH).join(''));

const prefixesOf = (letters: readonly string[]): string[] =>
    letters.slice(0, GRAM_LENGTH - 1).map((_letter, end) => PREFIX_MARK + letters.slice(0, end + 1).join(''));

export const searchGramsOf = (...texts: readonly (string | null | undefined)[]): string[] =>
    [
        ...new Set(
            texts.flatMap((text) => {
                const letters = lettersOf(text ?? '');
                return [...prefixesOf(letters), ...piecesOf(letters)];
            }),
        ),
    ].sort();

export const gramsToFind = (text: string): string[] => {
    const letters = lettersOf(text);
    if (letters.length < GRAM_LENGTH) return [PREFIX_MARK + letters.join('')];
    return [...new Set(piecesOf(letters))].reverse();
};
