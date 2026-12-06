import { flairOf, quoteOf, type Flair } from './flair.ts';
import { escapeXml, stripEmojis, wrapText } from './text.ts';

export interface IdCard {
    readonly discordId: string;
    readonly username: string;
    readonly avatarUrl: string | null;
    readonly isOnHiatus: boolean;
    readonly strikes: number;
    readonly joinedAt: unknown;
    readonly description: string;
    readonly serverRoles: readonly string[];
    readonly workRoles: readonly string[];
    readonly tasksCompleted: number;
}

export interface CardImages {
    readonly avatar: string;
    readonly decor: string;
}

const WIDTH = 450;
const LEFT = 24;
const RIGHT = 426;
const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' });
const NAME_WIDTH = 236;
const NAME_CHAR = 13.2;
const NAME_WIDE = 22.4;
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u;
const QUOTE_LINE = 46;
const BADGE_CHAR = 6.4;
const CHIP_CHAR = 6.9;
const CHIP_GAP = 6;

interface Chip {
    readonly label: string;
    readonly fill: string;
    readonly stroke: string;
    readonly text: string;
    readonly opacity: number;
}

const HEAD = `<defs>
        <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0%" stop-color="#94e2d5" stop-opacity="0.15"/>
            <stop offset="100%" stop-color="#94e2d5" stop-opacity="0"/>
        </radialGradient>
        <clipPath id="avatarClip"><rect x="24" y="24" width="75" height="75" rx="12" /></clipPath>
    </defs>
    <style>
        .title { font-family: 'Inter', sans-serif; font-size: 22.4px; font-weight: 800; fill: #cdd6f4; }
        .subtitle { font-family: 'JetBrains Mono', monospace; font-size: 13px; fill: #a6adc8; }
        .badge { font-family: 'Inter', sans-serif; font-size: 11.2px; font-weight: 700; }
        .quote { font-family: 'Inter', sans-serif; font-size: 14px; fill: #cdd6f4; }
        .label { font-family: 'Inter', sans-serif; font-size: 12px; font-weight: 700; fill: #a6adc8; letter-spacing: 0.5px; }
        .chip { font-family: 'Inter', sans-serif; font-size: 12px; fill: #cdd6f4; }
        .value { font-family: 'JetBrains Mono', monospace; font-size: 19.2px; font-weight: 800; }
        .initials { font-family: 'Inter', sans-serif; font-size: 28px; font-weight: 800; fill: #94e2d5; }
        .footer { font-family: 'JetBrains Mono', monospace; font-size: 10.4px; font-weight: 700; fill: #585b70; letter-spacing: 0.5px; }
    </style>`;

const DATE = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC' });

export const joinedText = (joinedAt: unknown): string => {
    const date = joinedAt ? new Date(joinedAt as string | number | Date) : null;
    return date && !Number.isNaN(date.getTime()) ? DATE.format(date) : 'Unknown';
};

const flairChip = ({ label, colour }: Flair): Chip => ({
    label: label.toUpperCase(),
    fill: colour,
    stroke: colour,
    text: colour,
    opacity: 0.12,
});

export const badgesOf = (card: IdCard): Chip[] => [
    ...flairOf(card.discordId).map(flairChip),
    card.isOnHiatus
        ? { label: 'On Hiatus', fill: '#585b70', stroke: '#45475a', text: '#cdd6f4', opacity: 1 }
        : { label: 'Active', fill: '#a6e3a1', stroke: '#a6e3a1', text: '#11111b', opacity: 1 },
    card.strikes > 0
        ? {
              label: `${String(card.strikes)} Strike${card.strikes === 1 ? '' : 's'}`,
              fill: '#f38ba8',
              stroke: '#f38ba8',
              text: '#11111b',
              opacity: 1,
          }
        : { label: 'Clean Record', fill: '#a6adc8', stroke: '#a6adc8', text: '#11111b', opacity: 1 },
];

const drawBadges = (chips: readonly Chip[], x: number, y: number): string => {
    let left = x;
    return chips
        .map((chip) => {
            const width = Math.round(chip.label.length * BADGE_CHAR + 18);
            const drawn = `<rect x="${String(left)}" y="${String(y)}" width="${String(width)}" height="20" rx="10" fill="${chip.fill}" fill-opacity="${String(chip.opacity)}" stroke="${chip.stroke}" stroke-width="1" />
    <text x="${String(left + width / 2)}" y="${String(y + 14)}" class="badge" fill="${chip.text}" text-anchor="middle">${escapeXml(chip.label)}</text>`;
            left += width + CHIP_GAP;
            return drawn;
        })
        .join('\n    ');
};

export const fitChips = (labels: readonly string[], width: number): string[] => {
    const shown: string[] = [];
    let used = 0;
    for (const [index, label] of labels.entries()) {
        const size = label.length * CHIP_CHAR + 20 + CHIP_GAP;
        const rest = labels.length - index - 1;
        const room = rest > 0 ? width - 40 : width;
        if (used + size > room) {
            shown.push(`+${String(labels.length - index)}`);
            return shown;
        }
        shown.push(label);
        used += size;
    }
    return shown;
};

const drawChips = (labels: readonly string[], y: number): string => {
    let left = LEFT;
    return fitChips(labels, RIGHT - LEFT)
        .map((label) => {
            const width = Math.round(label.length * CHIP_CHAR + 20);
            const drawn = `<rect x="${String(left)}" y="${String(y)}" width="${String(width)}" height="22" rx="11" fill="#45475a" stroke="#585b70" stroke-width="1" />
    <text x="${String(left + width / 2)}" y="${String(y + 15.5)}" class="chip" text-anchor="middle">${escapeXml(label)}</text>`;
            left += width + CHIP_GAP;
            return drawn;
        })
        .join('\n    ');
};

const clean = (labels: readonly string[]) => labels.map(stripEmojis).filter(Boolean);

export const fitName = (name: string, width: number = NAME_WIDTH): string => {
    const characters = Array.from(GRAPHEMES.segment(name), ({ segment }) => segment);
    const widthOf = (character: string) => (WIDE.test(character) ? NAME_WIDE : NAME_CHAR);
    const total = characters.reduce((sum, character) => sum + widthOf(character), 0);
    if (total <= width) return name;
    let used = 3 * NAME_CHAR;
    let kept = '';
    for (const character of characters) {
        used += widthOf(character);
        if (used > width) break;
        kept += character;
    }
    return `${kept.trimEnd()}...`;
};

const nameOf = (username: string) => fitName(stripEmojis(username) || 'Unknown User');

export const initialsOf = (username: string): string => {
    const words = stripEmojis(username).split(/\s+/u).filter(Boolean);
    const firsts = words.slice(0, 2).map((word) => Array.from(GRAPHEMES.segment(word), ({ segment }) => segment)[0]);
    return firsts.join('').toUpperCase() || '?';
};

const drawAvatar = (username: string, avatar: string): string =>
    avatar
        ? `<image x="24" y="24" width="75" height="75" href="${escapeXml(avatar)}" clip-path="url(#avatarClip)" preserveAspectRatio="xMidYMid slice" />`
        : `<text x="61.5" y="72" class="initials" text-anchor="middle">${escapeXml(initialsOf(username))}</text>`;

export const drawIdCard = (card: IdCard, images: CardImages): string => {
    const [line1, line2] = wrapText(stripEmojis(quoteOf(card.discordId, card.description)), QUOTE_LINE);
    const quoteY = line2 ? 142 : 151;
    const serverRoles = clean(card.serverRoles);
    const workRoles = clean(card.workRoles);
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${String(WIDTH * 2)}" height="870" viewBox="0 0 ${String(WIDTH)} 435" role="img">
    ${HEAD}
    <rect x="1" y="1" width="448" height="433" fill="#313244" rx="15" />
    <rect x="1" y="1" width="448" height="433" fill="none" stroke="#45475a" stroke-width="2" rx="15" />
    <circle cx="400" cy="20" r="100" fill="url(#glow)" />
    <image x="366" y="14" width="60" height="60" href="${escapeXml(images.decor)}" opacity="0.8" />
    <rect x="24" y="24" width="75" height="75" rx="12" fill="#181825" />
    ${drawAvatar(card.username, images.avatar)}
    <rect x="24" y="24" width="75" height="75" rx="12" fill="none" stroke="#94e2d5" stroke-width="2" />
    <text x="115" y="44" class="title">${escapeXml(nameOf(card.username))}</text>
    <text x="115" y="65" class="subtitle">@${escapeXml(card.discordId)}</text>
    ${drawBadges(badgesOf(card), 115, 78)}
    <rect x="24" y="122" width="402" height="48" rx="8" fill="#181825" stroke="#f5c2e7" stroke-dasharray="4 4" stroke-width="1" />
    <text x="36" y="${String(quoteY)}" fill="#f5c2e7" font-size="20" font-family="'Inter', serif" font-weight="900">“</text>
    <text x="52" y="${String(quoteY)}" class="quote">${escapeXml(line1)}</text>
    ${line2 ? `<text x="52" y="${String(quoteY + 18)}" class="quote">${escapeXml(line2)}</text>` : ''}
    <text x="24" y="198" class="label">SERVER ROLES</text>
    ${drawChips(serverRoles.length ? serverRoles : ['Member'], 207)}
    <text x="24" y="258" class="label">WORK TAGS</text>
    ${drawChips(workRoles.length ? workRoles : ['-'], 267)}
    <rect x="24" y="306" width="195" height="68" rx="8" fill="#181825" stroke="#45475a" stroke-width="1" />
    <text x="40" y="331" class="label">TASKS DONE</text>
    <text x="40" y="359" class="value" fill="#94e2d5">${String(card.tasksCompleted)}</text>
    <rect x="231" y="306" width="195" height="68" rx="8" fill="#181825" stroke="#45475a" stroke-width="1" />
    <text x="247" y="331" class="label">JOINED DATE</text>
    <text x="247" y="359" class="value" fill="#89dceb">${escapeXml(joinedText(card.joinedAt))}</text>
    <line x1="24" y1="398" x2="426" y2="398" stroke="#45475a" stroke-width="1" />
    <text x="24" y="419" class="footer">SEKAI ANALYTICS CENTER</text>
    <text x="426" y="419" class="footer" text-anchor="end">BLOSSOMING SEKAI'S MIKU</text>
</svg>`;
};
