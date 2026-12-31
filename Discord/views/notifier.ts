export const logLine = (timestamp: string, username: string, content: string): string =>
    `\`[${timestamp}]\` 🎵 **${username}**: ${content}`;

export const demotionDm = (limit: number): string =>
    `🚨 **Important Notice:** You've reached ${String(limit)} strikes and your crew roles have been removed. Don't give up though - you can always make a comeback! ♪`;

const ROLE_CHECK = 'Please check that I can manage roles and that my role is above their crew roles';

const quietly = (content: string) => ({ content, allowedMentions: { parse: [] } });

export const rolesKeptRetrying = (discordId: string, limit: number) =>
    quietly(
        `⚠️ <@${discordId}> has reached ${String(limit)} strikes, but I couldn't remove their crew roles. I'll try again every hour. ${ROLE_CHECK}.`,
    );

export const rolesKeptNote = `I couldn't remove their crew roles. ${ROLE_CHECK}, then use \`/strike add\` again or remove the roles by hand.`;

export const rolesKept = (discordId: string, limit: number) =>
    quietly(`⚠️ <@${discordId}> has reached ${String(limit)} strikes. ${rolesKeptNote}`);

export const demotionLog = (discordId: string, limit: number): string =>
    `🚨 **Demotion Notice** - <@${discordId}> has reached ${String(limit)} strikes and crew roles have been removed.`;
