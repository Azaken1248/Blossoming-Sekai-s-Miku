import type { Visibility } from '../../Utils/domain/access.ts';
import type { Reply } from './permissions.ts';

const MEANING: Readonly<Record<Visibility, string>> = {
    public: 'anyone with the link can see it on the website',
    private: 'only you, managers and owners can see it on the website',
};

const SWITCH_HINT: Readonly<Record<Visibility, string>> = {
    public: 'Use `/visibility setting:Private` to hide it again.',
    private: 'Use `/visibility setting:Public` to share it with everyone.',
};

export const currentVisibility = (visibility: Visibility): Reply => ({
    content: `Your profile is **${visibility}**: ${MEANING[visibility]}. ${SWITCH_HINT[visibility]} ♪`,
});

export const visibilityChanged = (visibility: Visibility): Reply => ({
    content: `Done! Your profile is now **${visibility}**: ${MEANING[visibility]}. ♪`,
});
