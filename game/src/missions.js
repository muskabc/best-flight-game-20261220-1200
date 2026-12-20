// The three sorties of the Emberpost mail run. Each is a different job over
// the same island: a dawn gate circuit, midday parcel drops to the villages,
// and a dusk run home through low gates in a crosswind with the field lit.

export const PALETTES = {
  dawn: {
    skyTop: '#2e4d7d', skyMid: '#7d94b8', horizon: '#ffb36b', haze: '#f2b183',
    sun: '#ffd9a0', sunGlow: 'rgba(255,166,88,0.55)', sea: '#1d5f6e',
    seaGlitter: '#ffc98a', warm: 0.85, light: 0.82, lamps: 0.35,
    cloud: 'rgba(255,226,205,0.92)', cloudShade: 'rgba(214,150,140,0.55)',
  },
  noon: {
    skyTop: '#2f6fb4', skyMid: '#79b4dd', horizon: '#dcefe9', haze: '#cfe4e2',
    sun: '#fff6da', sunGlow: 'rgba(255,244,200,0.5)', sea: '#1b6d80',
    seaGlitter: '#eafcff', warm: 0.12, light: 1, lamps: 0,
    cloud: 'rgba(255,255,255,0.95)', cloudShade: 'rgba(170,196,220,0.5)',
  },
  dusk: {
    skyTop: '#1d2347', skyMid: '#5c3d63', horizon: '#ff7e4a', haze: '#c96a5e',
    sun: '#ffb37a', sunGlow: 'rgba(255,110,60,0.6)', sea: '#17384e',
    seaGlitter: '#ff9e66', warm: 1, light: 0.55, lamps: 1,
    cloud: 'rgba(255,196,170,0.9)', cloudShade: 'rgba(110,70,110,0.55)',
  },
};

const gate = (x, y, z, r = 46) => ({ kind: 'gate', x, y, z, r, done: false });
const drop = (name, x, z) => ({ kind: 'drop', name, x, z, r: 58, done: false });

export const MISSIONS = [
  {
    id: 'dawn-gates',
    title: 'Dawn Gate Run',
    brief: 'Thread the eight dawn gates around the coast, then bring her home to runway 09.',
    palette: 'dawn',
    sunAzimuth: 96, sunHeight: 0.16,
    wind: { x: 1.5, z: -0.5 },
    start: { x: -980, y: 300, z: -980, headingDeg: 52, speed: 52, throttle: 0.62, gear: false },
    parTime: 210,
    objectives: () => [
      gate(-620, 285, -760), gate(-120, 330, -1010), gate(520, 300, -880),
      gate(1010, 255, -430), gate(1080, 310, 120), gate(700, 385, 640),
      gate(60, 440, 900), gate(-420, 430, 760),
    ],
  },
  {
    id: 'parcel-post',
    title: 'Parcel Post',
    brief: 'Four villages are waiting on the mail. Line up, press SPACE over the smoke, mind the drift — then land.',
    palette: 'noon',
    sunAzimuth: 168, sunHeight: 0.72,
    wind: { x: 3.2, z: 1.4 },
    start: { x: -1150, y: 340, z: -420, headingDeg: 78, speed: 50, throttle: 0.58, gear: false },
    parTime: 300,
    parcels: 6,
    objectives: () => [
      drop('West Farm', -848, -52), drop('Valleyford', -64, 128),
      drop('Eastwick', 826, 296), drop('North Cove', -300, 812),
    ],
  },
  {
    id: 'ember-dusk',
    title: 'Ember Dusk',
    brief: 'Last light, a crosswind off the sea, six low gates and a lit strip. Fuel is tight — fly her tidy.',
    palette: 'dusk',
    sunAzimuth: 262, sunHeight: 0.07,
    wind: { x: -2, z: 6.5 },
    start: { x: 1180, y: 265, z: 780, headingDeg: 228, speed: 54, throttle: 0.66, gear: false },
    parTime: 200,
    fuel: 46,
    objectives: () => [
      gate(760, 250, 430, 42), gate(300, 302, 60, 42), gate(-260, 262, -240, 42),
      gate(-820, 228, -480, 42), gate(-1150, 190, -860, 42), gate(-720, 150, -1050, 42),
    ],
  },
];

/** Landing grade from the touchdown facts: S is a greaser, D is merely an arrival. */
export function landingGrade(touch) {
  if (!touch) return { letter: '—', points: 0, note: 'No landing recorded.' };
  let score = 1000;
  score -= Math.max(0, (-touch.sink - 1.2)) * 130;
  score -= Math.max(0, touch.speedKt - 78) * 9;
  score -= touch.centreOffset * 7;
  if (!touch.onStrip) score -= 420;
  if (!touch.gearDown) score -= 500;
  score = Math.max(60, Math.round(score));
  const letter = score >= 880 ? 'S' : score >= 720 ? 'A' : score >= 540 ? 'B'
    : score >= 340 ? 'C' : 'D';
  const note = letter === 'S' ? 'A greaser.'
    : letter === 'A' ? 'Smooth, centred.'
    : letter === 'B' ? 'Firm and honest.'
    : letter === 'C' ? 'Needs a look-over.'
    : 'Walked away.';
  return { letter, points: score, note };
}
