// Weapon, firing-position and drill data. Ported unchanged from the original app.js.
// To add a weapon: give it parts = [name, colour, instruction] in DISASSEMBLY order.
// ok:false marks a PLACEHOLDER procedure. Do not invent official procedures: replace these
// only with text from an approved manual.

export const RULES = [
  "Treat every weapon as loaded.",
  "Keep the muzzle pointed in a safe direction at all times.",
  "Keep your finger off the trigger until your sights are on the target and you decide to fire.",
  "Know your target and what is beyond it.",
  "Clear the weapon (magazine out, chamber checked) before any disassembly or assembly.",
  "Obey all range commands immediately.",
];

export const COL = [0x2e7d32, 0x1565c0, 0xf9a825, 0xc62828, 0x6a1b9a];

const placeholder = (name, cd, mag, spread, reload, names) => ({
  name, cd, mag, spread, reload, ok: false,
  parts: names.map((n, i) => [n, COL[i], "Placeholder step: replace with the official procedure."]),
});

// cd = seconds between shots, mag = magazine size, spread = random aim error, reload = seconds
export const WEAPONS = {
  ak47: {
    name: "AK-47", cd: .1, mag: 30, spread: .012, reload: 2.5, ok: true, parts: [
      ["Magazine", COL[0], "Remove the magazine, lock the bolt back and visually check that the chamber is empty."],
      ["Dust cover", COL[1], "Press the recoil spring guide forward and lift off the dust cover."],
      ["Recoil spring & guide", COL[2], "Remove the recoil spring and guide rod."],
      ["Bolt carrier & bolt", COL[3], "Slide the carrier to the rear and lift it out with the bolt."],
      ["Gas tube & handguard", COL[4], "Release the gas tube lock and lift off the gas tube and upper handguard."],
    ],
  },
  smg: placeholder("SMG", .08, 30, .02, 2.5, ["Magazine", "Top cover", "Return spring", "Bolt group", "Barrel / handguard"]),
  mmg: placeholder("MMG", .07, 100, .03, 5, ["Ammunition box / belt", "Top cover", "Bolt & return spring", "Barrel", "Bipod / mount"]),
  faz: placeholder("FAZ", .15, 20, .008, 2.5, ["Magazine", "Top cover", "Recoil spring", "Bolt carrier", "Gas parts / handguard"]),
  mortar: placeholder("81 mm (aiming drill)", 3, 1, .004, 4, ["Sight", "Barrel (tube)", "Bipod", "Base plate", "Accessories"]),
};
WEAPONS.mortar.far = true;

// Firing positions: eye height (m) and steadiness multiplier (lower = steadier)
export const POS = {
  standing: { n: "Standing", h: 1.6, s: 1 },
  kneeling: { n: "Kneeling", h: 1.15, s: .75 },
  sitting: { n: "Sitting", h: .95, s: .65 },
  prone: { n: "Prone", h: .4, s: .4 },
};

// Weapon model sizes: [receiver, barrel, stock, magazine, bipod, ammo box]
export const GUN_SIZES = {
  ak47: [.45, .35, .25, 1, 0, 0], smg: [.35, .15, .15, 1, 0, 0],
  mmg: [.6, .45, .3, 0, 1, 1], faz: [.55, .3, .28, 1, 0, 0],
};

// Bench part shapes: [type b=box c=cylinder, a, b, c]
export const PART_SHAPES = [["b", .12, .2, .1], ["b", .4, .05, .14], ["c", .03, .3], ["b", .36, .08, .12], ["c", .025, .4]];
