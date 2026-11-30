import path from 'node:path';
import { processEnvironment } from '../Config/environment.ts';

export const FONT_CONFIG = path.join(import.meta.dirname, 'fonts.conf');

export const useBundledFonts = (env: NodeJS.ProcessEnv = processEnvironment()): string => {
    env['FONTCONFIG_FILE'] ??= FONT_CONFIG;
    return env['FONTCONFIG_FILE'];
};
