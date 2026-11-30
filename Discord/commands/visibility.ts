import { visibilityService } from '../../Services/index.ts';
import { visibilityOf } from '../../Utils/domain/access.ts';
import { guarded } from '../guard.ts';
import type { CommandInteraction } from '../ports.ts';
import { currentVisibility, visibilityChanged } from '../views/visibility.ts';

const visibility = async (interaction: CommandInteraction) => {
    const chosen = interaction.options.getString('setting');
    const self = interaction.user.id;
    if (!chosen) return currentVisibility(visibilityOf(await visibilityService.of(self)));
    return visibilityChanged(await visibilityService.set(self, visibilityOf(chosen)));
};

export const handleVisibility = (interaction: CommandInteraction) =>
    guarded(interaction, 'visibility', () => visibility(interaction));
