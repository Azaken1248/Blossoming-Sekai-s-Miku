import { crewRoleIdsOf, guildSettings, rulesOf } from '../../Config/guildSettings.ts';
import { type Choice, roleChoices, taskChoices } from '../../Utils/domain/choices.ts';
import { crewRoleNames } from '../../Utils/domain/roles.ts';
import { roleIdsOf } from '../guard.ts';
import type { AutocompleteInteraction } from '../ports.ts';

const heldRoles = async ({ commandName, guild, options }: AutocompleteInteraction): Promise<string[]> => {
    const targetId = options.get('user')?.value;
    if (commandName !== 'assign' || !guild || typeof targetId !== 'string') return [];
    const member = guild.members.cache?.get(targetId) ?? (await guild.members.fetch(targetId).catch(() => null));
    if (!member) return [];
    const settings = guildSettings.current();
    return crewRoleNames(roleIdsOf(member), crewRoleIdsOf(settings), rulesOf(settings));
};

const suggestions = async (interaction: AutocompleteInteraction): Promise<Choice[]> => {
    const { name, value } = interaction.options.getFocused(true);
    const rules = rulesOf(guildSettings.current());
    if (name === 'role') return roleChoices(rules, value, await heldRoles(interaction));
    if (name === 'task') return taskChoices(rules, interaction.options.getString('role'), value);
    return [];
};

export const handleAutocomplete = async (interaction: AutocompleteInteraction): Promise<void> => {
    await interaction.respond(await suggestions(interaction));
};
