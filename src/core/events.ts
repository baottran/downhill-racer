import type { GameEvent, TimedEvent } from './types.ts';

/** Physics runs several steps per drawn frame. Events queue here and are handed out once per frame. */
export class EventQueue {
  private items: TimedEvent[] = [];
  push(event: GameEvent, time: number): void { this.items.push({ ...event, time } as TimedEvent); }
  drain(): TimedEvent[] { const out = this.items; this.items = []; return out; }
}
