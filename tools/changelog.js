const BUMPS = ['none', 'patch', 'minor', 'major'];
export const SECTIONS = ['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security'];

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

const readSections = (file, lines) => {
    const sections = new Map();
    let items;
    for (const line of lines) {
        if (line.startsWith('### ')) {
            const title = line.slice(4).trim();
            if (!SECTIONS.includes(title)) throw new Error(`${file}: "${title}" is not one of ${SECTIONS.join(', ')}`);
            if (sections.has(title)) throw new Error(`${file}: "${title}" is there twice`);
            items = [];
            sections.set(title, items);
        } else if (items && line.startsWith('- ')) items.push(line.trimEnd());
        else if (items?.length > 0 && line.startsWith('  ')) items.push(`${items.pop()}\n${line.trimEnd()}`);
        else if (line.trim() !== '') throw new Error(`${file}: "${line.trim()}" is not a "### Section" or a "- " line`);
    }
    return sections;
};

export const parseEntry = (file, text) => {
    const [first, ...rest] = text.split(/\r?\n/);
    const bump = first.startsWith('bump: ') ? first.slice(6).trim() : undefined;
    if (!BUMPS.includes(bump)) throw new Error(`${file}: the first line must be "bump: ${BUMPS.join('", "')}"`);
    if (bump === 'none') {
        if (rest.every((line) => line.trim() === '')) throw new Error(`${file}: say why it needs no changelog line`);
        return { bump, sections: new Map() };
    }
    const sections = readSections(file, rest);
    if (sections.size === 0) throw new Error(`${file}: has no changelog lines`);
    for (const [title, items] of sections) if (items.length === 0) throw new Error(`${file}: "${title}" is empty`);
    return { bump, sections };
};

export const isEntry = (name) => name.endsWith('.md') && name !== 'README.md';

export const nextVersion = (current, entries) => {
    const [, major, minor, patch] = VERSION.exec(current).map(Number);
    const highest = Math.max(0, ...entries.map(({ bump }) => BUMPS.indexOf(bump)));
    return [undefined, `${major}.${minor}.${patch + 1}`, `${major}.${minor + 1}.0`, `${major + 1}.0.0`][highest];
};

export const renderRelease = (version, date, entries) => {
    const parts = SECTIONS.flatMap((title) => {
        const items = entries.flatMap(({ sections }) => sections.get(title) ?? []);
        return items.length === 0 ? [] : [`### ${title}\n\n${items.join('\n')}`];
    });
    return [`## ${version} - ${date}`, ...parts].join('\n\n');
};

export const addRelease = (changelog, release) => {
    const at = changelog.indexOf('\n## ');
    return at === -1
        ? `${changelog.trimEnd()}\n\n${release}\n`
        : `${changelog.slice(0, at + 1)}${release}\n\n${changelog.slice(at + 1)}`;
};

export const latestVersion = (changelog) => /^## (\S+) - \d{4}-\d{2}-\d{2}$/m.exec(changelog)?.[1];

export const notesOf = (changelog, version) => {
    const lines = changelog.split(/\r?\n/);
    const start = lines.findIndex((line) => line.startsWith(`## ${version} - `));
    if (start === -1) throw new Error(`CHANGELOG.md has no version ${version}`);
    const length = lines.slice(start + 1).findIndex((line) => line.startsWith('## '));
    const end = length === -1 ? undefined : start + 1 + length;
    return `${lines
        .slice(start + 1, end)
        .join('\n')
        .trim()}\n`;
};

const releaseProblems = ({ before, version, lockVersions, latest, entries }) => {
    const [from, to] = [before, version].map((text) => VERSION.exec(text)?.slice(1).map(Number));
    if (!to) return [`package.json: "${version}" is not a version like 2.1.0`];
    const at = to.findIndex((part, index) => part !== from[index]);
    return [
        ...(to[at] > from[at] ? [] : [`package.json: ${version} is not newer than ${before}`]),
        ...(lockVersions.every((locked) => locked === version) ? [] : [`package-lock.json: does not say ${version}`]),
        ...(latest === version ? [] : [`CHANGELOG.md: does not start with ${version}`]),
        ...(entries.length === 0 ? [] : [`changelog.d: ${entries.join(', ')} belongs in the release`]),
    ];
};

export const changelogProblems = (state) => {
    if (state.version !== state.before) return releaseProblems(state);
    return state.added.length > 0 ? [] : ['This change has no file in changelog.d. See changelog.d/README.md'];
};
