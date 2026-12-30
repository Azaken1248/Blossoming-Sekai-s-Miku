import { currentLimits, guildSettings, roleNamesOf } from '../Config/guildSettings.ts';
import { bindProfileService } from '../Services/index.ts';
import { guildLookup } from './discord/guild.ts';
import { describeMember } from '../Utils/domain/description.ts';

export const profileService = bindProfileService({
    guild: guildLookup,
    roleName: (stored) => roleNamesOf(guildSettings.current()).get(stored),
    describe: (facts) => describeMember(facts, currentLimits().strikes),
});
