# Vehicles, aircraft and the squad (Part D)

What a trainee meets in **Explore**, in every environment: a squad that takes orders, military vehicles and
aircraft driven by the AI, and the option to take any of them over. Everything is generic and fictional (no real
model names, markings or units), nothing fires, and casualties are exercise role-players.

Code: `frontend/src/vehicles/` (`catalogue.js` data, `motion.js` physics, `models.js` 3D shapes, `fleet.js` AI and
control, `squad.js` orders, `radio.js` messages). Tests: `tests/vehicles.test.mjs` (Node) and `tests/vehicles.mjs`
(browser).

## The vehicles

| Family | Vehicle | AI task | Carries the squad |
|---|---|---|---|
| Unmanned aerial | Small quadcopter drone | Hovers over the squad, changes its battery at the base | No |
| Unmanned aerial | Fixed-wing surveillance UAV | Circles high over the area; flown from the ground control station | No |
| Helicopters | Utility transport helicopter | Waits on the landing zone, flies circuits of the area | Yes (8) |
| Helicopters | Armed reconnaissance helicopter (Medium and High) | Watches over the utility helicopter, else patrols | No |
| Medical | Medical evacuation helicopter | Collects casualties that are treated or waiting, flies them to the aid post | 2 casualties |
| Medical | Armoured field ambulance (4x4) | Collects casualties near the road | 2 casualties |
| Armour | Main battle tank | In a position on high ground, turret scanning | No |
| Armour | Wheeled armoured personnel carrier (6x6) | Rear of the convoy, or parked | Yes (8) |
| Anti-tank | Anti-tank vehicle (4x4 with launcher) | In a position on high ground, watching the approaches | No |
| Transport | Troop and cargo truck (6x6) | Convoy on the road | Yes (12) |
| Transport | Fuel and water tanker (Medium and High) | Convoy | No |
| Utility | Light patrol vehicle (4x4) | Leads the convoy | No (3 seats) |

Counts per quality tier are in `FLEET` (`catalogue.js`). Where an environment has no road for vehicles (the
rainforest valley has footpaths only), the ground vehicles stay parked at the camp: realistic, and they can still
be driven where the trees leave room.

## Controls

| On foot | |
|---|---|
| E next to a stopped vehicle or landed helicopter | Get in (its crew hands it over) |
| E at the ground control station (table with laptop and mast) | Fly the surveillance UAV |
| U | Launch your own drone (E brings it back and packs it) |
| F / G / B / Y | Squad: follow or hold / move to where you look / take cover / regroup |

| In a vehicle | |
|---|---|
| W / S | Forward, brake and reverse (aircraft: fly forward and back; UAV: faster and slower) |
| A / D | Steer (tracks turn on the spot; wheels need speed) |
| Space / X | Climb / descend (aircraft); gamepad A / B |
| Shift | Faster |
| T | View: chase camera, driver's or pilot's seat, sensor camera (drones; Z zooms) |
| E | Get out (stopped vehicle, landed helicopter), return control (drones), load or hand over a casualty |

Rules the physics keeps: top speed depends on the surface (murram and tarmac fastest, mud and sand slowest);
each vehicle has a steepest slope and a deepest ford (shown at the savannah ford's depth post); trees, walls and
rocks block vehicles; the range danger area is closed to them; aircraft stay under their ceiling (drone 120 m)
and inside the training airspace, and a touchdown faster than 3 m/s counts as a hard landing.

## Squad orders and mutual support

- **Follow**: wedge in the open, single file on paths and roads.
- **Hold** and **Regroup**: each soldier watches a different direction and reports it on the radio.
- **Move to** (G): bounding overwatch: team A (2IC, rifleman) moves up to 15 m while team B (medic, signaller)
  halts and watches, then they change over until everyone is at the point.
- **Take cover** (B): each soldier goes to the far side of the nearest tree, rock, log or wall.
- **Mount / dismount**: when you get into a truck, APC or helicopter, everyone within 80 m boards; when you get
  out they dismount behind it into all-round defence.
- **Medic**: goes to a training casualty within 50 m, treats it (about 10 s) and requests evacuation; the medevac
  helicopter or the ambulance then collects it, or you can drive or fly it to the aid post yourself.

## Performance (Intel HD 620 class, Low, 1280 x 720, looking around in Explore with the fleet shown)

| Environment | Draw calls | Triangles |
|---|---|---|
| Savannah | 125 | 341k |
| Village | 121 | 290k |
| Rainforest valley | 163 | 468k |
| District town | 103 | 305k |
| Arid basin | 104 | 215k |

Budget: 250 draw calls, 500k triangles. Each vehicle is one merged mesh (plus rotors, a turret and night lights);
far details (rotors beyond 350 m, lights beyond 500 m) are hidden and vehicles beyond 900 m are not drawn.

## Not done yet

- Vehicles do not plan routes across open country (they follow the road, or fly); ground vehicles off-road are
  driven by the trainee only.
- Squad members do not ride visibly in the vehicles (they are aboard but hidden).
- No sounds for ground vehicles driven by the AI (only the trainee's engine and the nearest helicopter).
