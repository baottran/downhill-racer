// Which mountain is loaded. One page holds one track: choosing another in the menu loads the page again.
// Shaders and meshes read these values once, while loading.
export type TrackId = 'fjord' | 'bay' | 'pass';

export interface Track {
  id: TrackId; name: string; place: string;
  /** Key for best runs and ghosts. A new one when the course changes, since old times would not compare. */
  key: string;
  terrain: string;
  /** Vehicles that have a ghost in public/data, for players without one of their own. */
  ghosts?: readonly string[];
  /** What the track opens with until the player picks something else, numbered as in SettingsValues. */
  start: { vehicle: number; cartoon: number };
  /** Where the title screen's ride begins, metres along the road. */
  demo: number;
  /** Direction of the low sun: seen in the sky, and (higher) where rays fan out from. */
  glow: [number, number, number]; rays: [number, number, number];
  /** Winter: snow on the ground, snow poles, meltwater. */
  snow: boolean;
  /** After dark: moon and stars, headlights, lit lanterns. */
  night?: boolean;
  /** Roofed stretches, and the stretch with street lamps. Metres along the road. */
  galleries: readonly (readonly [number, number])[];
  street: readonly [number, number];
  /** Stretches lit by lanterns that stand at the same spacing as the street lamps, on both sides. */
  lanterns?: readonly (readonly [number, number])[];
  /** Bends with their own warning boards, where a hint helps. */
  hairpins: number;
}

export const TRACKS: Record<TrackId, Track> = {
  fjord: { id: 'fjord', name: 'Fjord', place: 'Norway, winter dusk', key: 'fjord.steep', terrain: 'data/terrain.bin', start: { vehicle: 0, cartoon: 0 }, demo: 2215, glow: [0.62, 0.05, -0.78], rays: [0.62, 0.30, -0.78], snow: true,
    galleries: [[1240, 1410], [2290, 2480], [3000, 3200], [4910, 5110]], street: [5350, 5975], hairpins: 3420 },
  bay: { id: 'bay', name: 'Golden Gate', place: 'San Francisco, sunset', key: 'bay.steep', terrain: 'data/bay.bin', start: { vehicle: 0, cartoon: 0 }, demo: 2480, glow: [0.62, 0.085, -0.78], rays: [0.62, 0.115, -0.78], snow: false,
    galleries: [], street: [4390, 5880], hairpins: 3300 },
  pass: { id: 'pass', name: 'Tokyo Pass', place: 'Japan, sunset to night', key: 'pass.iroha', terrain: 'data/pass.bin', ghosts: ['86'], start: { vehicle: 1, cartoon: 2 }, demo: 3700, glow: [0.86, 0.05, -0.50], rays: [0.62, 0.30, -0.78], snow: false, night: true,
    galleries: [], street: [4480, 5560], lanterns: [[40, 965], [5590, 6240]], hairpins: 1040 },
};

/** The number each one is saved under. Never reorder: MENU is the order on screen. */
export const TRACK_IDS = Object.keys(TRACKS) as TrackId[];
export const MENU: readonly TrackId[] = ['pass', 'fjord', 'bay'];

/** Page address first (?track=bay), then the saved choice. In Node: the TRACK variable. */
function chosen(): TrackId {
  const g = globalThis as { location?: { search?: string }; localStorage?: { getItem(k: string): string | null }; process?: { env?: Record<string, string | undefined> } };
  let id = g.process?.env?.TRACK ?? (g.location?.search ? new URLSearchParams(g.location.search).get('track') : null);
  if (!id && g.location) try { id = TRACK_IDS[+JSON.parse(g.localStorage?.getItem('downhill.settings') ?? '{}').track] ?? MENU[0]; } catch { id = MENU[0]; /* storage blocked */ }
  return TRACK_IDS.find((t) => t === id) ?? 'fjord';
}
export const track: Track = TRACKS[chosen()];
