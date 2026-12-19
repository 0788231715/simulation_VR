# Owner review checklist

Phases 0 and 1 are **Verified** (accepted by the owner on 2026-12-14). Everything after that is **Tested**: it is
built and the automated tests pass, but only the project owner can move it to Verified. This list is what to try,
in the running trainer and dashboard, to accept or reject each part. Tick a box when you are satisfied; write what
is wrong next to any box you leave empty, and it will be fixed before it is marked Verified in
[COMPLETION_MATRIX.md](COMPLETION_MATRIX.md).

Start the server (README, "Run"), open the trainer at `/` and the dashboard at `/dashboard`.
Time needed: about 3 hours for everything; each section stands on its own.

## A. Phases 2-13 (dashboard modules)

Log in to the dashboard as an administrator, then as an instructor and as a trainee, and check each module shows only
what that role should see.

- [ ] Phase 2 Training: create a course, enrol a trainee, hold a session with attendance, assess, issue a certificate; a scenario needs a second person to approve it
- [ ] Phase 6 Personnel: add a person, a schedule entry and a fitness test; medical and welfare details hidden from roles without the permission; a change needing approval waits for it
- [ ] Phase 8 Logistics: stock movement with approval, a procurement request, a vehicle trip on the site map
- [ ] Phase 9 Engineering, Medical, Emergency: an inspection with a score, a medical request, an emergency exercise with a situation report
- [ ] Phase 10 Humanitarian: households, a distribution, an evacuation roll call, an after-action report
- [ ] Phase 11 Communications: an alert that needs acknowledging, a message to an offline device that arrives after it reconnects
- [ ] Phase 12 Analytics: an analysis with its explanation; a report draft approved by a second person
- [ ] Phase 13 Overview: widgets per role, operations map, global search, CSV export, light and dark theme

## B. Phases 3-5 and 7 (3D environments, environmental simulation, characters)

In the trainer: **Environments…**, pick an environment, then **Explore**.

- [ ] Every environment loads and can be walked: village, plain, jungle, urban, desert, savannah, mountain, **agricultural valley**, **wetland**, **military camp** (the last three are new)
- [ ] Weather and Time change the scene (rain wets the ground and raises water; night brings lights on)
- [ ] Characters walk their daily routine; E talks to one nearby
- [ ] Switching environments several times does not slow the trainer down

## C. Part D (vehicles and squad)

- [ ] Walk to a vehicle and press E to drive it; the drone (U) takes off and lands
- [ ] Squad orders: G move by bounds to where you look, B cover, Y regroup, F follow or hold
- [ ] A casualty appears and is evacuated by the ambulance or helicopter

## D. Integration gaps 1-8 (this delivery)

**1. Exercises in 3D.** Press **O** in Explore (or the **Operations…** button) for the 26 operations in eight catalogue categories.

- [ ] Run at least one per category: Flood response (wetland), Bridge construction (savannah), Mass-casualty (savannah), Resupply (savannah), Radio and comms failure (mountain), Checkpoint (village), Fitness circuit (camp), Navigation (mountain)
- [ ] The task panel lists the objectives; the map shows the marks; the role-players act sensibly
- [ ] The after-action review appears at the end (score, rating, objectives, safety, lessons) and the result is in the dashboard's Results with mode `op-…`
- [ ] The content is acceptable for training: no attack procedures, fictional names and places, medical marked with a green cross

**2. Personnel in the 3D world.** Log in to the dashboard as someone with personnel access, then open the trainer in the same browser.

- [ ] The military characters (camp is best) carry real names and positions from Personnel and are where their schedule says (meal, fitness, rest, duty); someone on leave is not in the world
- [ ] Without a login the world keeps its fictional characters and says so in the HUD

**3. Communications in 3D.** In Explore press **R**.

- [ ] Signal is strong near the base and weak or blocked behind hills (mountain)
- [ ] A message with no signal is queued; a runner carries it; a relay on high ground restores contact

**4. New environments.**

- [ ] Agricultural valley: fields, paddies, cooperative, health post, school, market
- [ ] Wetland: lagoon, papyrus marsh, causeways and footbridges, fishing landing, rescue station; the lagoon rises in heavy rain
- [ ] Military camp: gate, parade ground, barracks, dining hall, HQ, medical centre, stores, motor pool, sports field, obstacle course

**5. Engineering in 3D.**

- [ ] Bridge construction: the bridge is built section by section and can then be crossed
- [ ] Road rehabilitation: potholes filled, culvert cleared; Temporary camp: tents and sandbags go up

**6. Performance.** See [perf/README.md](perf/README.md), "Integration gaps".

- [ ] Accept the measured frame times on your machine, or say which scenes must be faster

**8. Catalogue.**

- [ ] Dashboard → Catalogue: the statuses match what you saw above (each note says "owner review pending"); change any you disagree with

## Sign-off

| Part | Accepted (date, name) | Notes |
|---|---|---|
| Phases 2-13 | | |
| Part D | | |
| Integration gaps 1-8 | | |
| Phase 14 (performance) | | |
