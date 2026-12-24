import type { System } from '../core/types.ts';
import type { Settings } from '../core/settings.ts';
/** Silent placeholder. The Sound agent replaces this. */
export function createAudio(_settings: Settings): System { return { update() {} }; }
