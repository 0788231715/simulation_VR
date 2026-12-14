# Controllers

Input code lives in `frontend/src/input/`: `controls.js` (keyboard, mouse, gamepad), `focus.js` (choosing
on the rack and the bench without a mouse) and `xr.js` (VR). The equipment viewer reads its own keys and
gamepad buttons in `frontend/src/equipment/viewer.js`.

## Trainer

| Device | Aim | Fire | Other |
|---|---|---|---|
| Keyboard + mouse | Mouse (click the view to capture it, Esc releases) or arrow keys (tap = small step, hold = faster), C = fine aim, Z = zoom, Shift = steady | Space or left button | R reload, 1-4 position, WASD move (FIBUA), F team follow/hold, V equipment viewer |
| Gamepad | Right stick (LT = zoom) | RT | X reload, LB/RB change position, left stick move, Y team follow/hold, View/Back equipment viewer |
| VR controllers | Head + controller ray | Trigger | Grip reload, menu board on the left |
| Touch | Tap the buttons; on narrow screens the toolbar folds behind **Controls** | | |

## Armoury rack and bench drills

| Device | Choose |
|---|---|
| Mouse / touch | Click or tap the weapon or the part. In the armoury, 1-5 also take a weapon |
| Keyboard | Q / E move the yellow marker, Enter chooses |
| Gamepad | LB / RB move the marker, A chooses |
| VR | Point the controller ray and pull the trigger |

The marker walks along the weapon in the order the parts sit on it, not in drill order. A wrong choice counts
as a mistake exactly like a wrong click.

## Equipment viewer

| Device | Turn | Zoom | Parts | Exploded view | Close |
|---|---|---|---|---|---|
| Mouse | Drag | Wheel | Click a part or a list button | Slider | Close button or Esc |
| Keyboard | Arrow keys | + / - | Q / E | [ / ] | Esc |
| Gamepad | Either stick | LT out / RT in | LB / RB | D-pad up / down | B |
| Touch | One-finger drag | Two-finger pinch | Tap | Slider | Close button |

The viewer is not available inside a VR headset yet.

Browsers only detect a gamepad after you press a button on it once.
