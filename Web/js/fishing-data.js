// Fishing in Ann Arbor (fishing-play.js): the places people fish the Huron through town, what lives at each, the fish
// themselves, all let go again.
// - Spots: OpenStreetMap's piers, docks, bridges and park shores where the city's anglers fish (the Ann Arbor
//   LocalWiki's fishing page, the Huron River Water Trail). Barton Dam's tailwater is left out: its portage, dock,
//   spillway and right embankment are closed for the embankment work, March 2025 to June 2027 (a2gov.org).
// - Who's where: the river reaches by the Michigan DNR's survey of the Huron (Research Report 2016, Lockwood et al.:
//   smallmouth bass most of the catch, rock bass close behind, by electrofishing per acre); the ponds by the DNR's
//   Argo Pond survey (May 2015: 21 species, bluegill, pumpkinseed, rock bass and black crappie the most of them) and
//   MDHHS's PFOS fish sampling (rock bass, bluegill and both basses in Argo; pike, sunfish and bass in Barton). The
//   weights between the kinds at a spot are read from those, the rarer fish (pike, catfish, carp, walleye) estimated.
// - Fish: length-weight by the published standard-weight equations (log10 W(g) = a + b·log10 L(mm): smallmouth
//   Kolander 1993, largemouth Henson 1991, rock bass and carp Bister 2000, bluegill Hillman 1982, pumpkinseed Liao
//   1995, black crappie Neumann & Murphy 1991, pike Anderson & Neumann 1996, walleye Murphy 1990, channel catfish
//   Brown 1995, yellow perch Willis 1991, as the FSA package's WSlit compiles them); the usual size by the DNR's ages
//   (Huron smallmouth 11 in at age 3, 12.7 at age 4), the big one by Michigan's Master Angler length. Temperatures,
//   swim speeds and the fight are estimates from the general literature.
// - Every fish caught is let go.

const lw = (a, b) => [10 ** (a + b), b]; // to W(g) = a'·L(cm)^b

const SPECIES = {
  smallmouth: { name: 'Smallmouth bass', shape: 'bass', color: [0x4a4127, 0x8a7a48, 0xd8d0b0], typical: 11, trophy: 21, lw: lw(-5.329, 3.2),
    temp: [21, 8, 0.18], dawn: 1.8, night: 0.4, depth: 'bottom', chase: 0.45, baits: { jig: 1.3, spinner: 1.1, crawler: 0.9 },
    jump: 0.45, pull: 1.6, burst: 2.6, tire: 0.9 },
  largemouth: { name: 'Largemouth bass', shape: 'bass', color: [0x34461f, 0x6e8a3a, 0xe0e2c4], typical: 12, trophy: 21, lw: lw(-5.528, 3.273),
    temp: [24, 8, 0.1], dawn: 2, night: 0.5, depth: 'shallow', chase: 0.4, baits: { jig: 1.1, spinner: 1.0, crawler: 0.8 },
    jump: 0.22, pull: 1.4, burst: 2.3 },
  rockbass: { name: 'Rock bass', shape: 'panfish', color: [0x3b3423, 0x7a6a44, 0xc8c0a0], typical: 6.5, trophy: 12, lw: lw(-4.827, 3.074),
    temp: [20, 8, 0.15], dawn: 1.5, night: 0.7, depth: 'bottom', chase: 0.3, baits: { jig: 1.0, spinner: 0.7, crawler: 1.3 },
    jump: 0, pull: 1.3, burst: 1.4 },
  bluegill: { name: 'Bluegill', shape: 'panfish', color: [0x2e3c3a, 0x6a7a5a, 0xe0a050], typical: 6, trophy: 10, lw: lw(-5.374, 3.316),
    temp: [24, 7, 0.08], dawn: 1.3, night: 0.2, depth: 'shallow', chase: 0.15, baits: { jig: 0.6, spinner: 0.3, crawler: 1.6 },
    jump: 0, pull: 1.8, burst: 1.2 },
  pumpkinseed: { name: 'Pumpkinseed', shape: 'panfish', color: [0x3c4a34, 0x7a8a50, 0xe8a040], typical: 5.5, trophy: 9, lw: lw(-5.179, 3.237),
    temp: [23, 7, 0.08], dawn: 1.3, night: 0.2, depth: 'shallow', chase: 0.15, baits: { jig: 0.5, spinner: 0.3, crawler: 1.6 },
    jump: 0, pull: 1.7, burst: 1.2 },
  crappie: { name: 'Black crappie', shape: 'panfish', color: [0x2c3030, 0x9aa098, 0xe4e6e0], typical: 9, trophy: 15, lw: lw(-5.618, 3.345),
    temp: [19, 8, 0.2], dawn: 2.2, night: 1.1, depth: 'mid', chase: 0.2, baits: { jig: 1.2, spinner: 0.6, crawler: 0.8 },
    jump: 0, pull: 1.0, burst: 1.3, window: 1.2 },
  perch: { name: 'Yellow perch', shape: 'walleye', color: [0x46501e, 0xb0a040, 0xe8e0c0], typical: 7.5, trophy: 13, lw: lw(-5.386, 3.23),
    temp: [19, 9, 0.25], dawn: 1.4, night: 0.2, depth: 'bottom', chase: 0.2, baits: { jig: 1.0, spinner: 0.5, crawler: 1.4 },
    jump: 0, pull: 1.1, burst: 1.3 },
  pike: { name: 'Northern pike', shape: 'pike', color: [0x2e3a22, 0x6a7a3e, 0xe4e4cc], typical: 23, trophy: 36, lw: lw(-5.437, 3.096),
    temp: [18, 9, 0.3], dawn: 1.4, night: 0.25, depth: 'mid', chase: 0.8, baits: { jig: 0.7, spinner: 1.6, crawler: 0.3 },
    jump: 0.06, pull: 1.3, burst: 3.8, tire: 1.3 },
  walleye: { name: 'Walleye', shape: 'walleye', color: [0x4a4426, 0x9a8a4a, 0xece6d4], typical: 17, trophy: 29, lw: lw(-5.453, 3.18),
    temp: [18, 8, 0.3], dawn: 2.5, night: 1.6, depth: 'bottom', chase: 0.35, baits: { jig: 1.3, spinner: 0.6, crawler: 1.0 },
    jump: 0, pull: 0.9, burst: 2.0, window: 1.1 },
  catfish: { name: 'Channel catfish', shape: 'catfish', color: [0x4a4a4e, 0x8a8c92, 0xe8e8e8], typical: 18, trophy: 30, lw: lw(-5.8, 3.294),
    temp: [26, 7, 0.06], dawn: 1.3, night: 2.2, depth: 'bottom', chase: 0.05, baits: { jig: 0.15, spinner: 0.05, crawler: 1.8 },
    jump: 0, pull: 1.2, burst: 1.8, tire: 0.7, window: 1.4 },
  carp: { name: 'Common carp', shape: 'carp', color: [0x5a4a24, 0xa08a48, 0xe0c890], typical: 24, trophy: 33, lw: lw(-4.639, 2.92),
    temp: [24, 8, 0.06], dawn: 1.2, night: 0.8, depth: 'bottom', chase: 0.03, baits: { jig: 0.05, spinner: 0.02, crawler: 1.2 },
    jump: 0, pull: 1.2, burst: 2.0, tire: 0.8, window: 1.5 }
};
for (const [id, s] of Object.entries(SPECIES)) { s.id = id; [s.a, s.b] = s.lw; }

const BAITS = [
  { id: 'jig', name: 'Tube jig', sink: 0.32, color: 0x7a6a34 },
  { id: 'spinner', name: 'Inline spinner', sink: 0.45, color: 0xd8d6c8 },
  { id: 'crawler', name: 'Nightcrawler', sink: 0.18, color: 0x9a5048 }
];

const RIVER = { smallmouth: 10, rockbass: 8, carp: 0.8, catfish: 0.6, bluegill: 0.8, pike: 0.25, walleye: 0.15 };
const POND = { bluegill: 6, pumpkinseed: 5, rockbass: 5, crappie: 3, largemouth: 3, smallmouth: 2, pike: 1.2, carp: 1.5, catfish: 1, perch: 1, walleye: 0.2 };

// where one stands to fish: on the bank, a pier or dock, a bridge
const SPOTS = [
  { name: 'Barton Pond pier', lat: 42.31395, lon: -83.75297, from: 'pier', fish: { ...POND, pike: 2.2, smallmouth: 3 } },
  { name: 'Bandemer Park', lat: 42.29719, lon: -83.7429, from: 'dock', fish: POND },
  { name: 'Bandemer Park, south dock', lat: 42.2959, lon: -83.74427, from: 'dock', fish: POND },
  { name: 'Argo Pond, at the livery', lat: 42.29145, lon: -83.74468, from: 'dock', fish: POND },
  { name: 'Below Argo Dam', lat: 42.29052, lon: -83.74568, from: 'shore', fish: { ...RIVER, smallmouth: 12 } },
  { name: 'Argo Cascades', lat: 42.29065, lon: -83.74289, from: 'shore', fish: RIVER },
  { name: 'Broadway Park', lat: 42.28744, lon: -83.74058, from: 'shore', fish: RIVER },
  { name: 'Riverside Park', lat: 42.28761, lon: -83.73713, from: 'shore', fish: RIVER },
  { name: 'Island Park, west bridge', lat: 42.29017, lon: -83.72998, from: 'bridge', fish: { ...RIVER, bluegill: 3, pumpkinseed: 2, largemouth: 1 } },
  { name: 'Island Park, east bridge', lat: 42.2904, lon: -83.72835, from: 'bridge', fish: { ...RIVER, bluegill: 3, pumpkinseed: 2, largemouth: 1 } },
  { name: 'Nichols Arboretum', lat: 42.27908, lon: -83.72238, from: 'shore', fish: RIVER },
  { name: 'Gallup Park, at the livery', lat: 42.2769, lon: -83.69999, from: 'dock', fish: POND },
  { name: 'Gallup Park bridge', lat: 42.27615, lon: -83.70134, from: 'bridge', fish: POND },
  { name: 'Gallup Park pier', lat: 42.27646, lon: -83.6959, from: 'pier', fish: POND },
  { name: 'Gallup Park, east pier', lat: 42.27353, lon: -83.69329, from: 'pier', fish: POND },
  { name: 'Gallup Park, east bridge', lat: 42.27506, lon: -83.69183, from: 'bridge', fish: POND },
  { name: 'Geddes Dam', lat: 42.27063, lon: -83.6713, from: 'bridge', fish: { ...RIVER, ...{ pike: 0.6, walleye: 0.4 } } },
  { name: 'Superior Dam pier', lat: 42.26559, lon: -83.64531, from: 'pier', fish: { ...RIVER, pike: 0.8, walleye: 0.6, catfish: 1.2 } },
  { name: 'Delhi Metropark', lat: 42.33152, lon: -83.8078, from: 'shore', fish: { ...RIVER, smallmouth: 13 }, catchAndRelease: true },
  { name: 'Dexter-Huron Metropark', lat: 42.33025, lon: -83.85907, from: 'shore', fish: { ...RIVER, smallmouth: 13 }, catchAndRelease: true }
];

// The Huron through Ann Arbor, about how warm by the time of year (°C, mid-month; estimated: it runs near the air's
// daily mean, warmest in late July, under 25 °C through most summers)
const MONTH_C = [1, 1, 3, 9, 15, 21, 24, 23, 19, 12, 6, 2];
function waterTempC(date) {
  const d = new Date(date.toLocaleString('en-US', { timeZone: 'America/Detroit' }));
  const m = d.getMonth(), f = (d.getDate() - 15) / 30;
  const a = MONTH_C[m], b = MONTH_C[(m + (f >= 0 ? 1 : 11)) % 12];
  return a + (b - a) * Math.abs(f);
}

export { SPECIES, BAITS, SPOTS, waterTempC };
