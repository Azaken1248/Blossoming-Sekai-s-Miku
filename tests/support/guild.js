import { accessOf, guildSettings, rulesOf } from '../../Config/guildSettings.ts';

const settings = guildSettings.current();

export const config = {
    LOG_CHANNEL_ID: settings.channels.log,
    REMINDER_CHANNEL_ID: settings.channels.reminder,
    APPROVAL_CHANNEL_ID: settings.channels.approval,
    ...accessOf(settings),
    RULES: rulesOf(settings),
};
