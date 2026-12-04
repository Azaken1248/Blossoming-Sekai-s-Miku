import { MAX_STRIKES } from '../../Utils/domain/strikes.ts';
import { PAGE_FONTS } from '../views/fonts.ts';
import { escapeHtml } from '../../Cards/text.ts';

export interface ShareUser {
    readonly discordId: string;
    readonly username?: string;
    readonly strikes?: number;
    readonly isOnHiatus?: boolean;
    readonly roles?: readonly string[];
    readonly tasksCompleted?: number;
    readonly mikuDescription?: string;
}

const CARD_WIDTH = 900;
const CARD_HEIGHT = 870;

const cardImageOf = (baseUrl: string, discordId: string) =>
    `${baseUrl}/api/v1/users/${encodeURIComponent(discordId)}/card.png`;

const cardImageTags = (baseUrl: string, user: ShareUser): string => {
    const url = escapeHtml(cardImageOf(baseUrl, user.discordId));
    const alt = `${user.username || 'Sekai User'}'s Sekai ID card`;
    return `<meta property="og:image" content="${url}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="${String(CARD_WIDTH)}" />
    <meta property="og:image:height" content="${String(CARD_HEIGHT)}" />
    <meta property="og:image:alt" content="${escapeHtml(alt)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${url}" />`;
};

export const redirectPage = (user: ShareUser, baseUrl: string, frontendUrl: string, nonce: string): string => {
    const embedColor = (user.strikes ?? 0) > 0 ? '#f38ba8' : '#94e2d5';
    const statusText = user.isOnHiatus ? '💤 On Hiatus' : '✨ Active Member';
    const rolesText = user.roles && user.roles.length ? user.roles.join(', ') : 'Crew Member';

    const safeUsername = escapeHtml(user.username || 'Sekai User');
    const safeRoles = escapeHtml(rolesText);
    const safeStatus = escapeHtml(statusText);
    const safeStrikes = escapeHtml(String(user.strikes ?? 0));
    const safeCompleted = escapeHtml(String(user.tasksCompleted || 0));
    const safeDiscordId = encodeURIComponent(user.discordId);

    const FRONTEND_URL = frontendUrl;

    const html = `
        <!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <title>${safeUsername}'s Sekai Profile</title>

            <meta property="og:title" content="🌸 ${safeUsername}'s Sekai ID Card" />
            <meta property="og:type" content="profile" />
            <meta property="og:description" content="Roles: ${safeRoles}&#10;Status: ${safeStatus}&#10;Tasks Completed: ${safeCompleted}&#10;Strikes: ${safeStrikes}/${String(MAX_STRIKES)}" />
            <meta name="theme-color" content="${embedColor}">
            ${cardImageTags(baseUrl, user)}

            <meta http-equiv="refresh" content="0; url=${escapeHtml(`${FRONTEND_URL}/profile/${safeDiscordId}`)}" />
            <style nonce="${nonce}">
                body { background-color: #1e1e2e; color: #cdd6f4; font-family: ${PAGE_FONTS.body}; text-align: center; padding: 50px; }
                a { color: #94e2d5; }
            </style>
        </head>
        <body>
            <h2>Redirecting to ${safeUsername}'s profile...</h2>
            <p>If you are not redirected, <a href="${escapeHtml(`${FRONTEND_URL}/profile/${safeDiscordId}`)}">click here</a>.</p>
        </body>
        </html>
        `;

    return html;
};

export const privatePage = (discordId: string, frontendUrl: string, nonce: string): string => {
    const profileUrl = escapeHtml(`${frontendUrl}/profile/${encodeURIComponent(discordId)}`);
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>A private Sekai profile</title>
    <meta property="og:title" content="🌸 A private Sekai profile" />
    <meta property="og:type" content="profile" />
    <meta property="og:description" content="This member keeps their profile private." />
    <meta name="theme-color" content="#94e2d5">
    <meta name="twitter:card" content="summary">
    <meta http-equiv="refresh" content="0; url=${profileUrl}" />
    <style nonce="${nonce}">
        body { background-color: #1e1e2e; color: #cdd6f4; font-family: ${PAGE_FONTS.body}; text-align: center; padding: 50px; }
        a { color: #94e2d5; }
    </style>
</head>
<body>
    <h2>This profile is private.</h2>
    <p><a href="${profileUrl}">Open it on the site</a> if you are allowed to see it.</p>
</body>
</html>
`;
};

export const sharePage = (user: ShareUser, baseUrl: string, frontendUrl: string, nonce: string): string => {
    const cardImageUrl = cardImageOf(baseUrl, user.discordId);
    const sharePageUrl = `${baseUrl}/share/user/${encodeURIComponent(user.discordId)}`;
    const profileWebUrl = `${frontendUrl}/profile/${encodeURIComponent(user.discordId)}`;
    const title = `${user.username || 'Sekai User'} • Blossoming Sekai Profile`;
    const description = `${user.username || 'User'} • ${String(user.tasksCompleted || 0)} tasks done • ${user.isOnHiatus ? 'On Hiatus' : 'Active'} • ${String(user.strikes || 0)} strike(s) • ${user.mikuDescription || 'Miku-approved teammate!'}`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${escapeHtml(sharePageUrl)}" />
    ${cardImageTags(baseUrl, user)}
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <style nonce="${nonce}">
        body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #1e1e2e; color: #cdd6f4; font-family: ${PAGE_FONTS.body}; }
        .wrap { width: min(900px, 92vw); padding: 24px; border: 1px solid #45475a; border-radius: 18px; background: #313244; }
        .title { font-size: 1.4rem; font-weight: 700; color: #94e2d5; margin-bottom: 10px; }
        .desc { color: #bac2de; margin-bottom: 16px; }
        img { width: 100%; border-radius: 14px; border: 1px solid #45475a; }
        a { color: #89dceb; }
    </style>
</head>
<body>
    <main class="wrap">
        <div class="title">${escapeHtml(user.username || 'Sekai User')}</div>
        <div class="desc">${escapeHtml(description)}</div>
        <img src="${escapeHtml(cardImageUrl)}" alt="Profile card preview" />
        <p>Open full profile page: <a href="${escapeHtml(profileWebUrl)}">${escapeHtml(profileWebUrl)}</a></p>
    </main>
</body>
</html>`;

    return html;
};
