// FIBUA training town (fictional layout). Ported unchanged from the original app.js.

// Obstacles [cx, cz, width, depth, height, colour]: height > 3 = building, else cover wall
export const OBSTACLES = [
  [-15, -14, 12, 10, 7, 0x8d8d86], [0, -19.85, 10, .3, 3.2, 0x9a8f7a], [-4.85, -16, .3, 8, 3.2, 0x9a8f7a], [4.85, -16, .3, 8, 3.2, 0x9a8f7a],
  [-2.9, -12.15, 4.2, .3, 3.2, 0x9a8f7a], [2.9, -12.15, 4.2, .3, 3.2, 0x9a8f7a], [-1.4, -16, 7.2, .3, 3.2, 0x9a8f7a], [4.4, -16, 1.2, .3, 3.2, 0x9a8f7a],
  [15, -14, 12, 10, 6, 0x8a8f94], [-15, 2, 10, 12, 6, 0x9a8f7a], [14, 4, 10, 12, 8, 0x8d8d86], [0, -5.85, 6, .3, 3.2, 0x8a8f94],
  [-2.85, -3, .3, 6, 3.2, 0x8a8f94], [2.85, -3, .3, 6, 3.2, 0x8a8f94], [-1.9, -.15, 2.2, .3, 3.2, 0x8a8f94], [1.9, -.15, 2.2, .3, 3.2, 0x8a8f94],
  [-5, 12, 6, .5, 1.2, 0x6d6d66], [6, 13, 6, .5, 1.2, 0x6d6d66], [-3, 20, 6, .5, 1.2, 0x6d6d66], [7, 18, 5, .5, 1.2, 0x6d6d66], [-10, 15, .5, 4, 1.2, 0x6d6d66],
];

// Opposing-force firing points [x, z, floorHeight, altX, altZ]
export const ENEMY_POINTS = [
  [-8, -11, 0, -8, -6], [6.5, -13, 0, 6.5, -8], [-8.5, 5, 0, -8.5, 9], [7.5, 4, 0, 7.5, 9], [4, -2, 0, 4, -6], [14, 4, 8, 11, 2],
  [-5, 10.6, 0, -1, 10.6], [7, 11.4, 0, 11, 12], [1.5, -4.5, 0, -1.5, -4.5], [-3.5, -13.5, 0, -1.5, -13.5], [-2, -18, 0, 2, -18],
];

// Civilians [x, z, floorHeight]
export const CIVILIAN_POINTS = [[-12, 10, 0], [8, -5, 0], [-2, 3, 0], [-2, -2, 0], [3.5, -18.5, 0]];

// Walking speed (m/s) and chance-to-be-hit factor per position
export const MOVE_SPEED = { standing: 3.2, kneeling: 1.6, sitting: .8, prone: .7 };
export const EXPOSURE = { standing: 1, kneeling: .7, sitting: .7, prone: .45 };
