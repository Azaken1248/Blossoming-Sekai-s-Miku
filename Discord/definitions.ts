import { SlashCommandBuilder, type SlashCommandOptionsOnlyBuilder } from 'discord.js';
import { say } from '../Config/lines.ts';
import { TEXT_LIMITS } from '../Utils/domain/text.ts';
import { MAX_SEARCH_LENGTH } from '../Utils/domain/search.ts';

const withTaskOptions = (command: SlashCommandBuilder | SlashCommandOptionsOnlyBuilder, roleHint: string) =>
    command
        .addStringOption((o) => o.setName('role').setDescription(roleHint).setRequired(true).setAutocomplete(true))
        .addStringOption((o) =>
            o.setName('task').setDescription(say('option.assignTask')).setRequired(true).setAutocomplete(true),
        )
        .addStringOption((o) =>
            o
                .setName('name')
                .setDescription(say('option.assignName'))
                .setRequired(false)
                .setMaxLength(TEXT_LIMITS.taskName),
        )
        .addStringOption((o) =>
            o
                .setName('description')
                .setDescription(say('option.assignDescription'))
                .setRequired(false)
                .setMaxLength(TEXT_LIMITS.description),
        )
        .addIntegerOption((o) =>
            o
                .setName('duration_days')
                .setDescription(say('option.assignDurationDays'))
                .setRequired(false)
                .setMinValue(1),
        )
        .addIntegerOption((o) =>
            o
                .setName('extension_days')
                .setDescription(say('option.assignExtensionDays'))
                .setRequired(false)
                .setMinValue(1),
        );

const assignCommand = withTaskOptions(
    new SlashCommandBuilder()
        .setName('assign')
        .setDescription(say('command.assign'))
        .addUserOption((o) => o.setName('user').setDescription(say('option.user')).setRequired(true)),
    say('option.assignRole'),
);

const bulkAssignCommand = withTaskOptions(
    new SlashCommandBuilder().setName('bulkassign').setDescription(say('command.bulkassign')),
    say('option.bulkassignRole'),
);

const OTHER_COMMANDS = [
    new SlashCommandBuilder()
        .setName('submit')
        .setDescription(say('command.submit'))
        .addUserOption((o) => o.setName('user').setDescription(say('option.user')).setRequired(false))
        .addStringOption((o) => o.setName('task').setDescription(say('option.submitTask')).setRequired(false)),
    new SlashCommandBuilder()
        .setName('extension')
        .setDescription(say('command.extension'))
        .addStringOption((o) =>
            o
                .setName('reason')
                .setDescription(say('option.extensionReason'))
                .setRequired(true)
                .setMaxLength(TEXT_LIMITS.reason),
        )
        .addUserOption((o) => o.setName('user').setDescription(say('option.user')).setRequired(false))
        .addStringOption((o) => o.setName('task').setDescription(say('option.extensionTask')).setRequired(false)),
    new SlashCommandBuilder()
        .setName('profile')
        .setDescription(say('command.profile'))
        .addUserOption((o) => o.setName('user').setDescription(say('option.user')).setRequired(false)),
    new SlashCommandBuilder()
        .setName('card')
        .setDescription(say('command.card'))
        .addUserOption((o) => o.setName('user').setDescription(say('option.cardUser')).setRequired(false)),
    new SlashCommandBuilder()
        .setName('visibility')
        .setDescription(say('command.visibility'))
        .addStringOption((o) =>
            o
                .setName('setting')
                .setDescription(say('option.visibilitySetting'))
                .addChoices(
                    { name: say('choice.public'), value: 'public' },
                    { name: say('choice.private'), value: 'private' },
                )
                .setRequired(false),
        ),
    new SlashCommandBuilder()
        .setName('strike')
        .setDescription(say('command.strike'))
        .addSubcommand((s) => s.setName('list').setDescription(say('command.strikeList')))
        .addSubcommand((s) =>
            s
                .setName('add')
                .setDescription(say('command.strikeAdd'))
                .addUserOption((o) => o.setName('user').setDescription(say('option.user')).setRequired(true))
                .addStringOption((o) =>
                    o
                        .setName('reason')
                        .setDescription(say('option.strikeReason'))
                        .setRequired(true)
                        .setMaxLength(TEXT_LIMITS.reason),
                ),
        )
        .addSubcommand((s) =>
            s
                .setName('remove')
                .setDescription(say('command.strikeRemove'))
                .addUserOption((o) => o.setName('user').setDescription(say('option.user')).setRequired(true)),
        ),
    new SlashCommandBuilder()
        .setName('onboard')
        .setDescription(say('command.onboard'))
        .addUserOption((o) => o.setName('user').setDescription(say('option.user')).setRequired(true)),
    new SlashCommandBuilder()
        .setName('deboard')
        .setDescription(say('command.deboard'))
        .addUserOption((o) => o.setName('user').setDescription(say('option.user')).setRequired(true))
        .addStringOption((o) =>
            o
                .setName('message')
                .setDescription(say('option.deboardMessage'))
                .setRequired(false)
                .setMaxLength(TEXT_LIMITS.deboardMessage),
        ),
    new SlashCommandBuilder()
        .setName('removetask')
        .setDescription(say('command.removetask'))
        .addUserOption((o) => o.setName('user').setDescription(say('option.user')).setRequired(true))
        .addStringOption((o) => o.setName('task').setDescription(say('option.removetaskTask')).setRequired(true)),
    new SlashCommandBuilder()
        .setName('hiatus')
        .setDescription(say('command.hiatus'))
        .addStringOption((o) =>
            o
                .setName('reason')
                .setDescription(say('option.hiatusReason'))
                .setRequired(true)
                .setMaxLength(TEXT_LIMITS.reason),
        )
        .addUserOption((o) => o.setName('user').setDescription(say('option.hiatusUser')).setRequired(false)),
    new SlashCommandBuilder()
        .setName('endhiatus')
        .setDescription(say('command.endhiatus'))
        .addUserOption((o) => o.setName('user').setDescription(say('option.endhiatusUser')).setRequired(false)),
    new SlashCommandBuilder()
        .setName('tasks')
        .setDescription(say('command.tasks'))
        .addUserOption((o) => o.setName('user').setDescription(say('option.user')).setRequired(false)),
    new SlashCommandBuilder()
        .setName('history')
        .setDescription(say('command.history'))
        .addUserOption((o) => o.setName('user').setDescription(say('option.historyUser')).setRequired(false))
        .addStringOption((o) =>
            o
                .setName('task')
                .setDescription(say('option.historyTask'))
                .setRequired(false)
                .setMaxLength(MAX_SEARCH_LENGTH),
        )
        .addStringOption((o) =>
            o
                .setName('status')
                .setDescription(say('option.historyStatus'))
                .addChoices(
                    { name: say('choice.pending'), value: 'PENDING' },
                    { name: say('choice.completed'), value: 'COMPLETED' },
                    { name: say('choice.late'), value: 'LATE' },
                    { name: say('choice.excused'), value: 'EXCUSED' },
                )
                .setRequired(false),
        )
        .addStringOption((o) =>
            o
                .setName('role')
                .setDescription(say('option.historyRole'))
                .setRequired(false)
                .setMaxLength(MAX_SEARCH_LENGTH),
        ),
    new SlashCommandBuilder()
        .setName('checkfree')
        .setDescription(say('command.checkfree'))
        .addUserOption((o) => o.setName('user').setDescription(say('option.checkfreeUser')).setRequired(false)),
    new SlashCommandBuilder().setName('help').setDescription(say('command.help')),
    new SlashCommandBuilder().setName('ping').setDescription(say('command.ping')),
    new SlashCommandBuilder().setName('uptime').setDescription(say('command.uptime')),
];

export const commandDefinitions = () => [assignCommand, bulkAssignCommand, ...OTHER_COMMANDS].map((c) => c.toJSON());
