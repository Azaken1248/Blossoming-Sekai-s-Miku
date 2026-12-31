import { say } from '../../Config/lines.ts';
import type { Visibility } from '../../Utils/domain/access.ts';
import type { Reply } from './permissions.ts';

export const currentVisibility = (visibility: Visibility): Reply => ({
    content: say(visibility === 'public' ? 'visibility.public' : 'visibility.private'),
});

export const visibilityChanged = (visibility: Visibility): Reply => ({
    content: say(visibility === 'public' ? 'visibility.madePublic' : 'visibility.madePrivate'),
});
