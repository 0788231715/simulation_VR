// Military vehicle catalogue (Part D, stages 3 and 4). Generic, fictional types: no real model names, markings or
// unit insignia. Mounted weapons are shapes only (nothing fires); the roles describe what such vehicles do in a
// general, publicly known way so trainees recognise them and know how they support soldiers on the ground.
//
//   motion   "ground" (wheels), "tracked", "rotor" (helicopter), "quad" (small multirotor drone), "fixed" (fixed-wing UAV)
//   speed    top speed in m/s on good ground (aircraft: cruise); climb in m/s for aircraft
//   seats    passengers besides the crew (soldiers of the squad who can ride along)
//   radius   collision radius on the ground (m); length is used for spacing in convoys and parking
//   slope    steepest ground it can climb (rise per metre); ford: deepest water it can drive through (m)
// Plain data: also read by the Node tests.

export const CATEGORIES = {
  uav: "Unmanned aerial vehicles",
  rotary: "Helicopters",
  armour: "Armour",
  antitank: "Anti-tank",
  medical: "Medical",
  transport: "Transport and logistics",
  utility: "Light utility and patrol",
};

export const VEHICLES = {
  quad: {
    name: "Small quadcopter drone", category: "uav", motion: "quad", crew: 0, seats: 0, speed: 15, climb: 5, radius: .4, length: .6, endurance: 1500, range: 450,
    role: "Short-range observation for a section or platoon: looks over the next hill, into a village or along a stream before soldiers move. Flown by one soldier from a hand controller; about 25 minutes of battery.",
    controls: "W/S forward/back, A/D turn, Space climb, X descend, mouse or arrows tilt the camera, Z zoom, T changes the view, E lands and returns control.",
  },
  uav: {
    name: "Fixed-wing surveillance UAV", category: "uav", motion: "fixed", crew: 0, seats: 0, speed: 32, climb: 4, radius: 3, length: 6, endurance: 7200, range: 900, minSpeed: 22,
    role: "Long-endurance observation for the whole unit: circles high over the area for hours and sends video to the command post. It cannot hover: it turns in wide circles.",
    controls: "A/D turn, W/S faster/slower, Space climb, X descend; with no input it keeps circling. Mouse or arrows move the camera, Z zoom, T changes the view, E returns control.",
  },
  heli: {
    name: "Utility transport helicopter", category: "rotary", motion: "rotor", crew: 2, seats: 8, speed: 45, climb: 6, radius: 7, length: 16,
    role: "Moves a section of soldiers, supplies or casualties quickly over ground vehicles cannot cross; lands on a cleared landing zone (LZ).",
    controls: "W/S forward/back, A/D turn, Space climb, X descend, Shift faster. Land gently (below 2 m/s) to let the squad get in or out. T changes the view, E gets out when landed.",
  },
  medevac: {
    name: "Medical evacuation helicopter", category: "medical", motion: "rotor", crew: 3, seats: 2, speed: 45, climb: 6, radius: 7, length: 16, medical: true,
    role: "Flies casualties from a landing zone near the incident to the aid post or hospital. Marked as a medical aircraft and unarmed.",
    controls: "As the utility helicopter. Land near a casualty marker and press E to load, then land at the aid post.",
  },
  escort: {
    name: "Armed reconnaissance helicopter", category: "rotary", motion: "rotor", crew: 2, seats: 0, speed: 50, climb: 7, radius: 6, length: 13,
    role: "Scouts routes and watches over transport helicopters and convoys from the air. (In the trainer it only flies patrols; nothing fires.)",
    controls: "As the utility helicopter.",
  },
  mbt: {
    name: "Main battle tank", category: "armour", motion: "tracked", crew: 4, seats: 0, speed: 14, radius: 2.4, length: 9.5, slope: .65, ford: 1.2,
    role: "Heavily protected tracked vehicle that leads or supports infantry across open country. Infantry and tanks protect each other: soldiers watch for close threats the crew cannot see.",
    controls: "W/S forward/reverse, A/D turn on the spot or while moving, Shift faster, T changes the view, E gets out.",
  },
  apc: {
    name: "Wheeled armoured personnel carrier (6x6)", category: "armour", motion: "ground", crew: 2, seats: 8, speed: 20, radius: 2, length: 7.6, slope: .55, ford: 1.1,
    role: "Carries a section of soldiers under armour protection to where they dismount and continue on foot.",
    controls: "W/S accelerate/brake and reverse, A/D steer, Shift faster, T changes the view, E gets out (the squad dismounts with you).",
  },
  antitank: {
    name: "Anti-tank vehicle (4x4 with missile launcher)", category: "antitank", motion: "ground", crew: 3, seats: 0, speed: 22, radius: 1.6, length: 5.2, slope: .55, ford: .8,
    role: "Light armoured 4x4 carrying a long-range anti-tank missile launcher. It waits in covered positions on high ground, watching roads where enemy armour could come. (Shape only in the trainer.)",
    controls: "As other wheeled vehicles.",
  },
  ambulance: {
    name: "Armoured field ambulance (4x4)", category: "medical", motion: "ground", crew: 2, seats: 2, speed: 22, radius: 1.7, length: 5.6, slope: .5, ford: .8, medical: true,
    role: "Picks up casualties from the casualty collection point and drives them to the aid post. Marked as a medical vehicle and unarmed.",
    controls: "Drive to a casualty marker and press E to load (stop first), then drive to the aid post and press E again to hand over.",
  },
  truck: {
    name: "Troop and cargo truck (6x6)", category: "transport", motion: "ground", crew: 1, seats: 12, speed: 20, radius: 1.8, length: 8, slope: .45, ford: .8,
    role: "Moves soldiers, rations, water and ammunition boxes between bases. Travels in convoys with escorts in front and behind.",
    controls: "As other wheeled vehicles. The squad rides in the back when you drive it.",
  },
  tanker: {
    name: "Fuel and water tanker (6x6)", category: "transport", motion: "ground", crew: 1, seats: 0, speed: 18, radius: 1.8, length: 8.2, slope: .4, ford: .8,
    role: "Carries fuel or drinking water to vehicles and camps. Without fuel and water no unit can keep moving.",
    controls: "As other wheeled vehicles.",
  },
  lmv: {
    name: "Light utility patrol vehicle (4x4)", category: "utility", motion: "ground", crew: 1, seats: 3, speed: 26, radius: 1.4, length: 4.8, slope: .6, ford: .7,
    role: "Fast, light vehicle for patrols, liaison and convoy escort; leads convoys to check the route ahead.",
    controls: "As other wheeled vehicles.",
  },
};

// How many AI vehicles of each type the fleet places per quality tier (the rest stay parked or are left out).
// Low keeps the frame budget on integrated graphics (each vehicle is one to three draw calls plus its shadow).
export const FLEET = {
  low: { quad: 1, uav: 1, heli: 1, medevac: 1, escort: 0, mbt: 1, apc: 1, antitank: 1, ambulance: 1, truck: 2, tanker: 0, lmv: 1 },
  medium: { quad: 1, uav: 1, heli: 1, medevac: 1, escort: 1, mbt: 1, apc: 2, antitank: 1, ambulance: 1, truck: 3, tanker: 1, lmv: 2 },
  high: { quad: 2, uav: 1, heli: 2, medevac: 1, escort: 1, mbt: 2, apc: 2, antitank: 2, ambulance: 1, truck: 3, tanker: 1, lmv: 2 },
};

export const isAir = id => ["rotor", "quad", "fixed"].includes(VEHICLES[id]?.motion);
export const canCarry = id => (VEHICLES[id]?.seats || 0) >= 4;
