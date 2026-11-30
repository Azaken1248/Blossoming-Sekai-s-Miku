import { withContext } from '../Runtime/context.ts';
import { logger } from '../Runtime/logger.ts';
import { reportError } from '../Runtime/report.ts';
import { type CommandName, isCommandName } from '../Utils/permissions.ts';
import { handleAssign, handleBulkAssign, handleRemoveTask } from './commands/assignment.ts';
import { handleCheckFree } from './commands/availability.ts';
import { handleEndHiatus, handleHiatus } from './commands/hiatus.ts';
import { handleHistory } from './commands/history.ts';
import { handleDeboard, handleOnboard, handleStrike } from './commands/members.ts';
import { handleCard, handleProfile, handleTasks } from './commands/profile.ts';
import { handleVisibility } from './commands/visibility.ts';
import { handleHelp, handlePing, handleUptime } from './commands/status.ts';
import { handleExtension, handleSubmit } from './commands/submission.ts';
import { handleApprovalButton, ownsButton } from './components/approvals.ts';
import { handleAutocomplete } from './components/autocomplete.ts';
import { BULK_ASSIGN_PREFIX, handleBulkAssignPick } from './components/bulkAssign.ts';
import { handleTaskPick, TASK_PICK_PREFIX } from './components/taskPick.ts';
import type {
    AutocompleteInteraction,
    ButtonInteraction,
    CommandInteraction,
    ComponentInteraction,
    PeoplePickInteraction,
    TaskPickInteraction,
} from './ports.ts';
import { COMMAND_FAILED, COMPONENT_FAILED } from './views/errors.ts';

type CommandHandler = (interaction: CommandInteraction) => Promise<unknown>;

export const COMMANDS: Readonly<Record<CommandName, CommandHandler>> = {
    assign: handleAssign,
    bulkassign: handleBulkAssign,
    tasks: handleTasks,
    submit: handleSubmit,
    extension: handleExtension,
    profile: handleProfile,
    card: handleCard,
    visibility: handleVisibility,
    strike: handleStrike,
    onboard: handleOnboard,
    deboard: handleDeboard,
    removetask: handleRemoveTask,
    hiatus: handleHiatus,
    endhiatus: handleEndHiatus,
    history: handleHistory,
    checkfree: handleCheckFree,
    help: handleHelp,
    ping: handlePing,
    uptime: handleUptime,
};

export interface IncomingInteraction {
    readonly id?: string;
    readonly user?: { readonly id: string };
    isChatInputCommand(): this is CommandInteraction;
    isButton(): this is ButtonInteraction;
    isStringSelectMenu(): this is TaskPickInteraction;
    isUserSelectMenu(): this is PeoplePickInteraction;
    isAutocomplete(): this is AutocompleteInteraction;
}

const reportCommandFailure = async (interaction: CommandInteraction) => {
    try {
        if (interaction.deferred || interaction.replied) {
            await interaction.editReply(COMMAND_FAILED);
        } else {
            await interaction.reply({ ...COMMAND_FAILED, flags: 64 });
        }
    } catch (replyError) {
        logger.error({ event: 'command.reply_failed', err: replyError });
    }
};

export const routeCommand = (interaction: CommandInteraction): Promise<void> => {
    const { commandName } = interaction;
    return withContext({ command: commandName }, async () => {
        const startedAt = performance.now();
        logger.info({ event: 'command.received' });
        try {
            await (isCommandName(commandName) ? COMMANDS[commandName] : undefined)?.(interaction);
            logger.info({ event: 'command.done', ms: Math.round(performance.now() - startedAt) });
        } catch (err) {
            logger.error({ event: 'command.failed', err });
            reportError(err, { event: 'command.failed', command: commandName });
            await reportCommandFailure(interaction);
        }
    });
};

const reportComponentFailure = (interaction: ComponentInteraction) => {
    if (!interaction.replied && !interaction.deferred) {
        void interaction.reply({ ...COMPONENT_FAILED, flags: 64 });
    } else if (interaction.deferred) {
        void interaction.editReply(COMPONENT_FAILED);
    }
};

const routePick = async <Pick extends ComponentInteraction>(
    interaction: Pick,
    tag: string,
    prefix: string,
    handle: (interaction: Pick) => Promise<unknown>,
): Promise<void> => {
    if (!interaction.customId.startsWith(prefix)) return;
    await withContext({ customId: interaction.customId }, async () => {
        try {
            logger.info({ event: `${tag}.received` });
            await handle(interaction);
        } catch (err) {
            logger.error({ event: `${tag}.failed`, err });
            reportError(err, { event: `${tag}.failed` });
            reportComponentFailure(interaction);
        }
    });
};

const routeAutocomplete = (interaction: AutocompleteInteraction): Promise<void> =>
    withContext({ command: interaction.commandName }, async () => {
        try {
            await handleAutocomplete(interaction);
        } catch (err) {
            logger.warn({ event: 'autocomplete.failed', err });
        }
    });

const route = async (interaction: IncomingInteraction): Promise<void> => {
    if (interaction.isAutocomplete()) await routeAutocomplete(interaction);
    if (interaction.isChatInputCommand()) await routeCommand(interaction);
    if (interaction.isButton() && ownsButton(interaction.customId)) await handleApprovalButton(interaction);
    if (interaction.isStringSelectMenu()) await routePick(interaction, 'select', TASK_PICK_PREFIX, handleTaskPick);
    if (interaction.isUserSelectMenu()) {
        await routePick(interaction, 'user_select', BULK_ASSIGN_PREFIX, handleBulkAssignPick);
    }
};

export const routeInteraction = (interaction: IncomingInteraction): Promise<void> =>
    withContext({ interactionId: interaction.id, userId: interaction.user?.id }, () => route(interaction));
