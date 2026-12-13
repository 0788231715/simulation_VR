# Controllers

All input handling currently lives in `frontend/js/app.js` (sections "Input" and "Main loop").

| Device | Aim | Fire | Other |
|---|---|---|---|
| Keyboard + mouse | Arrow keys (tap = small step, hold = faster), C = fine aim, Z = zoom, Shift = steady | Space or click | R reload, 1-4 position (1-5 take a weapon in the armoury), WASD move (FIBUA), F team follow/hold |
| Gamepad | Right stick (LT = zoom) | RT | X reload, LB/RB change position, Left stick move, Y team follow/hold |
| VR controllers | Head + controller ray | Trigger | Grip reload, menu board on the left |

Browsers only detect a gamepad after you press a button on it once.
Later, split each device into its own file under `keyboard/`, `gamepad/` and `vr/`.
