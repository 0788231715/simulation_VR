# TacSim user guide

TacSim has two parts:

- the **trainer** (http://localhost:8000/), a 3D training simulator that runs in the browser with no login;
- the **dashboard** (http://localhost:8000/dashboard/), the platform for records, coordination and reports, used
  with an account.

All places, people, organisations and incidents in TacSim are fictional. Do not enter real personal, medical or
operational information. Ratings and scores come from placeholder thresholds until the unit replaces them with
approved standards.

## The trainer

1. Type your name as your instructor registered it. If an exercise is open for you, the trainer applies its
   environment, weather and time of day and shows the briefing.
2. Choose a mode in the toolbar: standing or moving targets, disassemble and assemble drills, the timed Test,
   FIBUA, or **Explore** to walk around the environment. The menu (toolbar, settings and instructions) then folds
   away so the exercise is clear; **☰ Menu** at the top left, or the M key, opens it again. A small **new** mark on
   the button means the instructions have a new message (a result or a warning). To keep the menu open, untick
   **Hide menu during exercises** in the settings (remembered on this device).
3. **Settings** holds the quality tier (Low for laptops with integrated graphics, Medium, High), the environment
   (village, rainforest valley, district town, arid basin, savannah training area, mountain, agricultural valley,
   wetland and lakeshore, military training camp, plain ground), weather, time and speed of the day.
4. Keyboard, gamepad and touch work for the drills and the equipment viewer. In Explore: walk with WASD (Shift
   faster) or a gamepad's left stick, look with the mouse or the arrow keys, and press E when a **Use (E)** prompt
   appears.
5. **Squad and vehicles in Explore** (details in [VEHICLES.md](VEHICLES.md)). Four soldiers follow you. Orders: **F**
   follow or hold, **G** move to where you look (by bounds: one pair moves while the other watches), **B** take cover,
   **Y** regroup in all-round defence. Drones, a surveillance UAV, helicopters, a tank, an armoured personnel
   carrier, an anti-tank vehicle, an ambulance, trucks and a patrol vehicle work around you. Press **E** next to a
   stopped vehicle or a landed helicopter to take it over, **U** to fly your own drone, **T** to change the view.
   Drive with W/S and A/D; aircraft climb with Space and descend with X. The map at the bottom right shows
   vehicles, your squad, the landing zone (H), the aid post (+) and training casualties (orange). The radio panel
   at the bottom left says what every unit is doing.
6. **Operations in Explore.** Press **O** (or **Operations…** in the toolbar) for 26 exercises in the eight
   catalogue categories: navigation, extreme weather, flood, landslide, earthquake, fire, missing-person search,
   disaster assessment, aid distribution, refugee reception, checkpoint and civilian protection, community
   assistance, bridge and road building, camp construction, maintenance, mass-casualty first aid and evacuation,
   logistics, radio and communication failure, command post, defensive cyber, fitness, leadership, vehicles,
   safety and mission planning. Each lists the environments it suits ("Load … and start" switches for you). The
   task panel shows the objectives, the map marks the places, and **E** (or the number keys for a choice) does
   each task. At the end, or when you stop it, an after-action review shows the score, rating, objectives, safety
   points and lessons; the result is saved with the mode `op-…`. All content is fictional training material.
7. **Radio in Explore.** Press **R** for the radio: signal strength, the reports (radio check, location, situation,
   casualty evacuation, resupply), setting up a relay and sending a runner. Hills, distance, rain and interference
   weaken the signal; a message with no signal waits in the queue.
8. **Personnel in the world.** When you are logged in to the dashboard in the same browser with personnel access,
   the soldiers in the world carry the names and positions of real personnel records and follow their schedule
   (duty, meals, fitness, rest; people on leave are not in the world). Otherwise the characters are fictional; the
   status line on the map says which.
9. Results are saved to the server when you finish; opened as a file without a server, best scores stay in the
   browser.

## The dashboard

Log in with the account your administrator made. Tabs appear according to your role; each list has search,
filters and **Download CSV**. **Overview** is the start page.

### Everyone

- **Overview:** the areas you may see, with figures, charts (hover a bar, or open **Show as table**), the site map
  (select a site to see what is there) and your recent activity. **Customise** hides or orders widgets;
  **Live refresh** updates every 30 seconds. Both are saved for your account.
- **Search** (header): finds records you are allowed to read.
- **Theme** (header): light or dark, saved for your account.
- **Communications:** inbox and new messages, announcements (some ask you to acknowledge), notifications, your
  tasks, and **Incident reports**: report a problem (facility, safety, equipment, conduct, welfare, other) and
  follow it. Conduct and welfare reports are confidential.
- **Inbox** (header): unread messages; a red bar at the top shows alerts to acknowledge.

### Trainee

- **My results:** your trainer results and CSV.
- **Catalogue** and **Learning:** the training categories, lessons and humanitarian exercise templates.

### Instructor

- **Results, Trainees, Exercises:** plan an exercise (environment, weather, time, activities), assign trainees,
  set it to **Open**; watch participation live.
- **Training:** courses, sessions (rooms and instructors cannot be double-booked), enrolment, attendance,
  assessments (scored per criterion with an explanation; someone else approves), certificates, scenarios
  (written, approved by another instructor, launched into the trainer).
- **Personnel:** roster, schedule, readiness, welfare, fitness, change requests (approved by someone else).

### Logistics officer

- **Equipment** and **Logistics:** stock items and levels, movements (important stock adjustments wait for
  approval by another officer), requisitions → purchase orders → deliveries, assets (issue, return, report a fault), repairs and
  maintenance plans, vehicles and trips with the vehicle map.

### Engineer, medical officer, emergency coordinator

- **Engineering:** infrastructure, inspections, readings, work orders.
- **Medical:** readiness, medical incidents (private details are shown only to medical staff), requests,
  referrals, cover.
- **Emergency** and **Humanitarian:** fictional incidents and their situation reports, resources, shelters,
  communities and households, distributions (stock is issued once, at close), evacuations, lessons, after-action
  reports; alerts and announcements.

### Analytics (instructor, logistics officer, coordinator, auditor)

- **Analyses and forecasts:** each result says how it was calculated, from which records, with what confidence
  and what a person should check. "Insufficient data" means no figure is given.
- **Resource estimate:** water, rations, vehicles, instructors and first-aid cover from people × days.
- **Reports:** draft a report; someone other than the author approves or rejects it. AI drafting is used only if
  the administrator turned it on, and every number in AI text is checked against the calculated figures.

### Administrator and auditor

- **Accounts, Departments & roles:** make accounts, departments and custom roles. Nobody can give more rights than
  they have.
- **Audit log:** every change with who, when, from where and the values before and after. It cannot be edited.

## When something goes wrong

- A red message at the bottom of the page explains a refused or failed action (for example missing permission or
  a double booking). "The server could not be reached" means the connection or server is down; try again.
- Forgotten password: an administrator or instructor resets it under **Accounts**.
- After 5 wrong passwords, logins for that account are refused for 5 minutes.
