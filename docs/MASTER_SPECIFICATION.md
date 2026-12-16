# TacSim — Master Specification

This file holds the project owner's requirements word for word. It is the highest-level acceptance reference for
TacSim. Nothing here is replaced silently: later specifications are added as new parts, and earlier ones stay.

| Part | Received | Status |
|---|---|---|
| A. Complete RDF-inspired defence institutional platform (current master specification) | 2026-12-14 | Active |
| B. RDF-oriented military operations, environments and soldier life expansion (original expansion specification) | 2026-12-14 | Active; its requirements remain in force and are included in Part A's scope |
| C. Master development execution prompt: complete Phases 2–14 (execution rules for Part A's phases) | 2026-12-14 | Active; governs how Parts A and B are built |
| D. 3D battlefield: lifelike forests, squad orders, AI and player-controlled vehicles | 2026-12-16 | Active |

Related documents: [EXPANSION_PLAN.md](EXPANSION_PLAN.md) (audit and approved decisions),
[TECHNICAL_PLAN.md](TECHNICAL_PLAN.md) (technical roadmap and decisions).

---

# Part A — TACSIM — COMPLETE RDF-INSPIRED DEFENCE INSTITUTIONAL OPERATIONS, TRAINING, READINESS & SIMULATION PLATFORM

## 1. PROJECT MISSION

You are the principal software architect, senior full-stack engineer, simulation engineer, 3D environment developer, AI engineer, database architect, and quality assurance engineer responsible for completing the existing TacSim project.

PROJECT ROOT:
The repository root (the folder that contains `backend/`, `frontend/` and `docs/`)

Your mission is to transform the existing TacSim project into a comprehensive, integrated, professional-grade institutional platform inspired by the publicly known responsibilities and functions of the Rwanda Defence Force (RDF).

This is an expansion of the EXISTING TacSim project.

DO NOT create another project.
DO NOT replace the existing architecture without justification.
DO NOT discard existing working features.
DO NOT create a menu-only application.
DO NOT mark unfinished functionality as complete.

The finished platform must have genuinely working backend functionality, frontend interfaces, persistent data, realistic 3D simulations, functional workflows, meaningful assessments, and comprehensive testing.

The project should cover the broad range of publicly describable defence-institutional responsibilities, rather than attempting to reproduce classified military capabilities or actual operational plans.

## 2. MASTER OBJECTIVE

Build TacSim as an integrated platform with the following major institutional domains:

1. Defence training and education.
2. Personnel and human-resource management.
3. Soldier life and welfare.
4. Physical fitness and readiness.
5. Equipment and asset management.
6. Logistics and supply-chain management.
7. Military engineering and infrastructure.
8. Peace support and peacekeeping training.
9. Humanitarian assistance and disaster response.
10. Medical support and emergency coordination.
11. Communications and institutional coordination.
12. Environmental and geographical simulation.
13. Training camps and institutional facilities.
14. Command, administration, and leadership development.
15. Scenario management and simulation.
16. Performance evaluation and reporting.
17. Institutional security, access control, and auditing.
18. AI-assisted analysis, learning, and decision support.

All modules must share a consistent database, authentication system, permissions model, event system, and reporting infrastructure.

## 3. PERSONNEL AND HUMAN RESOURCES

Create a complete personnel-management module.

Include:
- Personnel registration and profiles.
- Personnel identification.
- Departments and institutional units.
- Roles and responsibilities.
- Rank and position records using configurable generic structures.
- Training history.
- Qualifications and certifications.
- Attendance and duty records.
- Leave and availability management.
- Personnel assignment to training activities.
- Performance evaluation.
- Medical-readiness status using appropriately protected information.
- Welfare records.
- Career-development records.
- Personnel statistics and reports.

Support multiple authorized users and departments.

Every sensitive record must have appropriate permissions and an audit trail.

Use fictional demonstration personnel, not real sensitive RDF personnel records.

## 4. TRAINING AND EDUCATION

Create a comprehensive training-management system.

Include:
- Training catalogue.
- Training courses.
- Learning objectives.
- Training schedules.
- Instructors.
- Trainees.
- Training facilities.
- Attendance.
- Practical exercises.
- Assessments.
- Certificates.
- Training history.
- Individual progress.
- Group performance.
- Instructor feedback.
- Training reports.

Provide different training categories:

A. General military education.
B. Leadership and management.
C. Physical fitness.
D. First aid and emergency preparedness.
E. Communications and coordination.
F. Logistics and resource management.
G. Engineering and infrastructure.
H. Environmental awareness.
I. Peace support operations.
J. Humanitarian assistance.
K. Disaster response.
L. Equipment maintenance and safety.
M. Navigation and geographical awareness.
N. Institutional administration.

Training scenarios must be configurable, repeatable, and assessable.

## 5. SOLDIER LIFE AND WELFARE

Develop a functional soldier-life module.

Include:
- Daily routines.
- Preparation activities.
- Physical fitness schedules.
- Meals and hydration monitoring.
- Equipment inspection.
- Uniform and personal equipment management.
- Maintenance activities.
- Briefings and reporting.
- Rest and accommodation.
- Health and welfare support.
- Training attendance.
- Leave and personal availability.
- Personal readiness assessments.

Create realistic generic 3D institutional facilities:
- Barracks.
- Sleeping quarters.
- Dining facilities.
- Bathrooms and washrooms.
- Medical rooms.
- Equipment storage.
- Training grounds.
- Administrative offices.
- Recreation facilities.
- Water and electricity infrastructure.
- Vehicle parking.
- Maintenance facilities.

These must be interactive environments, not static illustrations.

## 6. ENVIRONMENT AND GEOGRAPHICAL SIMULATION

Create a reusable 3D environment system with distinct, realistic environments.

Required environments:

1. Rural.
2. Urban.
3. Jungle.
4. Dense forest.
5. Mountain.
6. Savannah.
7. Desert.
8. Agricultural areas.
9. River environments.
10. Wetlands.
11. Training camps.
12. Institutional facilities.

Each environment must have its own:
- Terrain.
- Vegetation.
- Ground materials.
- Buildings and structures.
- Roads and pathways.
- Weather.
- Lighting.
- Ambient sounds.
- Environmental objects.
- Interactive areas.

Implement:
- Day and night.
- Sunrise and sunset.
- Rain.
- Fog.
- Wind.
- Temperature.
- Wet ground.
- Mud.
- Flooding.
- River levels.
- Environmental visibility.
- Seasonal variation.

Environmental conditions must affect simulation state and assessment, rather than being purely decorative.

Night environments must have genuine lighting systems.

## 7. PEACE SUPPORT AND HUMANITARIAN OPERATIONS

Create a dedicated training and coordination domain.

Include:
- Peace support training.
- Civilian protection principles.
- Humanitarian assistance.
- Community support.
- Refugee assistance.
- Evacuation coordination.
- Shelter management.
- Food and water distribution.
- Medical assistance coordination.
- Civil-military cooperation.
- Community engagement.
- Emergency communication.
- Resource allocation.
- Situation reporting.

Provide realistic civilian populations using fictional identities.

Create interactive scenarios where trainees coordinate people, resources, facilities, information, and assistance.

Assess:
- Coordination.
- Resource management.
- Decision-making.
- Timeliness.
- Communication.
- Civilian welfare.
- Compliance with safety requirements.

## 8. DISASTER RESPONSE AND EMERGENCY MANAGEMENT

Implement realistic non-graphic emergency simulations.

Include:
- Floods.
- Landslides.
- Earthquakes.
- Fires.
- Severe weather.
- Infrastructure damage.
- Missing-person coordination.
- Search and rescue training.
- Temporary shelters.
- Emergency medical coordination.
- Disaster assessment.
- Recovery and reconstruction.

Simulations must have:
- Incident locations.
- Affected populations.
- Resource availability.
- Damage assessments.
- Emergency requests.
- Communication delays.
- Task assignments.
- Response timelines.
- Recovery progress.
- Final evaluation.

## 9. ENGINEERING AND INFRASTRUCTURE

Create a military-engineering and institutional infrastructure module.

Include:
- Road maintenance.
- Bridge inspection.
- Infrastructure assessment.
- Building maintenance.
- Camp construction planning.
- Water infrastructure.
- Electricity infrastructure.
- Drainage systems.
- Equipment maintenance.
- Construction resource management.
- Engineering project tracking.

Allow users to inspect infrastructure, report problems, assign work, track resources, and assess completion.

## 10. MEDICAL SUPPORT

Build a medical-support and emergency-coordination module.

Include:
- First-aid training.
- Medical facility management.
- Medical supply inventory.
- Emergency incident records.
- Medical support requests.
- Ambulance and transport coordination.
- Referral coordination.
- Medical personnel scheduling.
- Medical readiness assessments.
- Medical equipment inspection.

Protect medical information through strict role-based access controls.

All emergency simulations must remain non-graphic and educational.

## 11. LOGISTICS AND EQUIPMENT MANAGEMENT

Build a complete logistics and asset-management system.

Include:
- Equipment registration.
- Asset identification.
- Inventory.
- Consumable supplies.
- Warehouses.
- Storage locations.
- Equipment assignment.
- Equipment inspection.
- Maintenance schedules.
- Repair history.
- Stock movements.
- Requisition requests.
- Procurement records.
- Supplier management.
- Distribution records.
- Expiry tracking.
- Fuel and energy-resource monitoring.
- Vehicle maintenance.
- Resource forecasting.

Every stock movement must be recorded.

Important movements and adjustments must have independent approval workflows.

Maintain permanent, auditable transaction history.

## 12. COMMUNICATIONS AND COORDINATION

Implement an institutional communications and coordination module.

Include:
- Internal announcements.
- Training notifications.
- Incident reporting.
- Task assignments.
- Status updates.
- Department communication.
- Emergency notifications.
- Resource requests.
- Communication availability.
- Message delivery status.
- Reporting chains.
- Coordination logs.

Simulate communication interruptions and restoration for training purposes.

Scenarios may include delayed information, disconnected facilities, limited power, limited connectivity, and recovery procedures.

Focus on resilience, safety, coordination, and information management.

## 13. COMMAND, LEADERSHIP AND ADMINISTRATION

Develop a configurable institutional command and administration system.

Include:
- Organizational structures.
- Departments.
- Units.
- Leadership responsibilities.
- Approval workflows.
- Administrative instructions.
- Task management.
- Planning records.
- Meetings and briefings.
- Situation reports.
- Institutional performance.
- Resource oversight.
- Decision records.

Provide role-specific dashboards for authorized users.

Do not hard-code actual RDF organizational structures or reproduce restricted command information.

## 14. VEHICLES AND TRANSPORT

Create a vehicle and transport management module.

Include:
- Vehicle registration.
- Vehicle categories.
- Vehicle assignment.
- Maintenance.
- Inspection.
- Fuel consumption.
- Availability.
- Transport requests.
- Driver records.
- Transport schedules.
- Logistics tracking.
- Simulated vehicle movement in appropriate environments.

Use generic fictional vehicles and safe, public-facing functionality.

## 15. INTERACTIVE 3D SIMULATION

This is one of the most important components.

Expand the existing Three.js simulation instead of replacing it.

Implement:
- Multiple environments.
- Interactive terrain.
- Buildings and interiors.
- Roads and bridges.
- Rivers and water.
- Vegetation.
- Weather.
- Day/night lighting.
- Generic vehicles.
- Human characters.
- Character roles.
- Character animations.
- Civilian populations.
- Training personnel.
- Equipment objects.
- Interactive facilities.
- Walking and navigation.
- Collision detection.
- Environmental interaction.
- Simulation events.

Characters must have meaningful activities and roles rather than simply standing in the environment.

Users should be able to explore appropriate training environments and interact with relevant facilities and simulation objects.

Preserve the existing armoury, ranges, drills, FIBUA, and equipment viewer features, subject to the project's safety boundaries.

## 16. SCENARIO MANAGEMENT

Create a unified scenario-management engine.

Every scenario should support:
- Scenario name.
- Category.
- Description.
- Learning objectives.
- Environment.
- Terrain.
- Weather.
- Time of day.
- Duration.
- Personnel.
- Equipment.
- Available resources.
- Communication conditions.
- Incident events.
- Tasks.
- Safety requirements.
- Success criteria.
- Assessment criteria.

Scenarios must be:
- Configurable.
- Repeatable.
- Persistent.
- Assessable.
- Auditable.

The simulation engine must record events and outcomes.

## 17. AI AND INTELLIGENCE ASSISTANCE

Introduce AI only where it provides measurable value.

Potential capabilities:
- Training performance analysis.
- Readiness trend analysis.
- Maintenance forecasting.
- Inventory forecasting.
- Anomaly detection.
- Environmental analysis.
- Scenario difficulty adjustment.
- Automated report generation.
- Training recommendations.
- Resource-demand prediction.
- Natural-language reporting assistance.

Separate deterministic calculations from AI-generated recommendations.

Never fabricate results, personnel records, equipment conditions, or simulation events.

AI must not replace authorized human decisions or approval processes.

## 18. DASHBOARD AND USER EXPERIENCE

Create a professional, modern, responsive interface.

Include:
- Overview dashboard.
- Operations map.
- Personnel dashboard.
- Training dashboard.
- Soldier-life dashboard.
- Logistics dashboard.
- Equipment dashboard.
- Engineering dashboard.
- Medical-support dashboard.
- Disaster-response dashboard.
- Environment dashboard.
- Scenario launcher.
- Simulation workspace.
- Reports and assessments.
- Administration and settings.

Requirements:
- Dark and light themes.
- Responsive desktop and tablet layouts.
- Configurable dashboard widgets.
- Real-time updates where appropriate.
- Interactive maps.
- Charts and statistics.
- Search and filtering.
- Notifications.
- Accessible navigation.
- Role-specific menus.
- Consistent visual design.

Do not create buttons that do nothing.

Every visible action must work or be clearly marked as unavailable.

## 19. ARCHITECTURE AND TECHNICAL REQUIREMENTS

First inspect and document the existing architecture.

Preserve the existing:
- FastAPI backend.
- Three.js frontend.
- Vite build system.
- Existing database.
- Authentication.
- Role-based access.
- Existing migrations.
- Simulation modules.
- Existing tests.
- Existing project structure.

Use modular architecture.

Build reusable components and services.

Use:
- Database-backed records.
- Validated APIs.
- Database migrations.
- Authentication and authorization.
- Audit logging.
- Background processing where necessary.
- Structured event handling.
- Data validation.
- Error handling.
- Automated tests.

Maintain compatibility with the existing Python 3.11 environment.

Target the actual development machine:
- 8 GB RAM.
- Intel Core i5-7300U.
- Intel HD Graphics 620.

Performance targets:
- Median frame time: 20 ms or better where practical.
- Total draw calls: no more than 250, including shadow-pass draws.
- Triangles: no more than 500,000.
- Stable geometry and texture counts.
- Controlled memory usage.
- Quality settings for lower-end hardware.

Never weaken performance budgets simply to obtain a passing result.

Use one major environment at a time where necessary to control memory usage.

## 20. SECURITY AND DATA GOVERNANCE

Implement:
- Secure authentication.
- Role-based access control.
- Department-level permissions.
- Audit logs.
- Secure configuration.
- Input validation.
- Protected sensitive records.
- Approval workflows.
- Session management.
- Backup and recovery.
- Data retention policies.

Use fictional demonstration data.

Do not introduce real sensitive personnel information, classified material, restricted installations, actual operational plans, or private military information.

## 21. DEVELOPMENT PHASES

Develop the project in controlled phases.

PHASE 0 — PERFORMANCE BASELINE
Complete and review the existing benchmark. Record the actual hardware and performance limitations. Do not spend unnecessary time investigating unrelated Windows processes.

PHASE 1 — FOUNDATION
Implement the unified domain model, catalogue, permissions, event architecture, and simulation-state foundation.

PHASE 2 — OPERATIONS AND TRAINING
Implement the institutional operations catalogue, training catalogue, scenario definitions, and assessment engine.

PHASE 3 — ENVIRONMENT ENGINE
Create the reusable environment contract and generalized simulation controller.

PHASE 4 — ENVIRONMENT EXPANSION
Develop rural, mountain, savannah, jungle, urban, desert, and other required environments.

PHASE 5 — ENVIRONMENTAL SIMULATION
Implement weather, day/night lighting, water, flooding, ground conditions, and environmental effects.

PHASE 6 — PERSONNEL AND SOLDIER LIFE
Implement personnel, daily routines, welfare, readiness, accommodation, and institutional facilities.

PHASE 7 — CHARACTERS AND INTERACTION
Implement generic personnel roles, animations, navigation, schedules, and meaningful interactions.

PHASE 8 — EQUIPMENT AND LOGISTICS
Implement inventory, equipment, supply chains, vehicles, maintenance, and approvals.

PHASE 9 — ENGINEERING, MEDICAL AND DISASTER RESPONSE
Implement the institutional modules and corresponding simulations.

PHASE 10 — PEACE SUPPORT AND HUMANITARIAN OPERATIONS
Implement civilian assistance, community coordination, resource distribution, and peace-support training.

PHASE 11 — COMMUNICATIONS AND COORDINATION
Implement communication resilience, incident management, reporting, and coordination workflows.

PHASE 12 — AI AND ANALYTICS
Implement explainable AI assistance, reporting, forecasting, and performance analysis.

PHASE 13 — DASHBOARD AND INTEGRATION
Integrate all modules into a unified user experience.

PHASE 14 — OPTIMIZATION AND QUALITY ASSURANCE
Complete integration tests, browser tests, performance tests, accessibility checks, security checks, and documentation.

## 22. DEFINITION OF DONE

A module is not complete merely because its interface exists.

For every module, demonstrate:

1. A working user interface.
2. A working backend API.
3. Persistent database storage.
4. Appropriate permissions.
5. Input validation.
6. Error handling.
7. Meaningful functionality.
8. Automated tests.
9. Integration with relevant modules.
10. Documentation.

For 3D environments, demonstrate:
- Actual geometry.
- Distinct environmental appearance.
- Interactive elements.
- Working simulation state.
- Environmental behavior.
- Performance measurements.

For workflows, demonstrate:
- Creation.
- Updates.
- Authorization.
- Approval where required.
- History.
- Reporting.

Maintain a completion matrix showing:
- Not started.
- In progress.
- Implemented.
- Tested.
- Verified.

Never report a feature as complete without evidence.

## 23. IMPORTANT DEVELOPMENT RULES

1. Work in the existing TacSim repository.
2. Treat the original master specification as the highest-level acceptance reference.
3. Use `docs/EXPANSION_PLAN.md` as the approved expansion roadmap.
4. Use `docs/TECHNICAL_PLAN.md` for technical decisions.
5. Create or maintain `docs/MASTER_SPECIFICATION.md` with this specification and the original project requirements. Do not silently replace the original requirements.
6. Inspect existing implementations before changing them.
7. Preserve working functionality.
8. Do not introduce unnecessary dependencies.
9. Do not create placeholder functionality and call it complete.
10. Do not modify the real database during testing.
11. Use isolated test databases.
12. Test each phase before proceeding.
13. Provide screenshots and test results for visual functionality.
14. Record performance results.
15. Document architectural changes.
16. Do not commit or push anything without my explicit approval.
17. Do not start multiple major phases simultaneously.
18. Ask for approval at major architectural decision points.
19. Avoid repeatedly investigating unrelated Windows CPU fluctuations when the approved benchmark methodology has already addressed them.
20. Prioritize actual TacSim development.

## 24. SAFETY AND SCOPE

TacSim is an educational, institutional, humanitarian, readiness, and simulation platform.

Keep military-related functionality at a safe, publicly describable training level.

Do not implement real-world attack instructions, tactical assault procedures, targeting, weapon-employment guidance, classified capabilities, or operational plans.

Existing weapon-related interfaces must remain limited to safe educational equipment management and non-operational training functionality.

Prioritize:
- Safety.
- Leadership.
- Discipline.
- Training.
- Logistics.
- Engineering.
- Humanitarian assistance.
- Peace support.
- Medical coordination.
- Emergency preparedness.
- Environmental awareness.
- Institutional readiness.
- Civilian welfare.
- Responsible decision-making.

## 25. FIRST ACTION

Do not immediately start writing large amounts of code.

First:

1. Inspect the current repository and Git status.
2. Read `docs/MASTER_SPECIFICATION.md`, `docs/EXPANSION_PLAN.md`, and `docs/TECHNICAL_PLAN.md`, if present.
3. Verify the existing performance benchmark status and artifacts.
4. Identify which approved phases are complete, incomplete, or blocked.
5. Produce a concise implementation status report.
6. Identify the next highest-priority unfinished phase.
7. Propose its implementation steps, files affected, database changes, tests, and acceptance criteria.

Then wait for my approval before starting the next major phase.

The ultimate goal is a genuinely functional, integrated, realistic, maintainable TacSim platform—not a prototype consisting of disconnected dashboards, menus, and demonstrations.

---

# Part B — TACSIM — RDF-ORIENTED MILITARY OPERATIONS, ENVIRONMENTS & SOLDIER LIFE EXPANSION

## PROJECT OBJECTIVE

Expand the existing TacSim project into a comprehensive, realistic military training and simulation platform inspired by publicly documented military responsibilities, including those associated with the Rwanda Defence Force (RDF).

This is an expansion of the existing TacSim application, NOT a new project.

Preserve the existing architecture, functionality, database, frontend, backend, controls, testing infrastructure and completed features.

Do not remove working modules or rebuild existing features unnecessarily.

The goal is to simulate military environments, operational responsibilities, soldier routines, equipment management, coordination, emergency situations and training exercises with a high degree of visual and environmental realism.

Use publicly available information only. Do not invent actual RDF classified procedures, capabilities or operational plans.

---

# PART 1 — COMPREHENSIVE OPERATIONS CATALOGUE

Create a structured operations catalogue containing the following categories.

### A. Field and environmental training
1. Jungle environment training.
2. Mountain environment training.
3. Forest environment training.
4. Savannah and grassland training.
5. Desert environment training.
6. Rural terrain training.
7. Urban environment training.
8. Night-time environmental training.
9. Extreme-weather training.
10. Navigation and terrain-awareness exercises.

### B. Peace support and humanitarian operations
1. Peacekeeping simulations.
2. Civilian protection exercises.
3. Humanitarian assistance.
4. Refugee-support coordination.
5. Emergency evacuation support.
6. Civil-military cooperation.
7. Community assistance.
8. Emergency supply distribution.

### C. Emergency and disaster response
1. Flood response.
2. Landslide response.
3. Earthquake response.
4. Fire emergency response.
5. Search and rescue.
6. Emergency shelter coordination.
7. Missing-person search simulations.
8. Disaster assessment and reporting.

### D. Military engineering
1. Bridge construction simulations.
2. Road rehabilitation.
3. Infrastructure restoration.
4. Temporary camp construction.
5. Field infrastructure maintenance.
6. Terrain and infrastructure assessment.

### E. Medical operations
1. Field medical training.
2. Emergency medical coordination.
3. Medical evacuation coordination.
4. Medical supply management.
5. First-aid training.
6. Medical facility management.

### F. Logistics and sustainment
1. Equipment distribution.
2. Food and water supply management.
3. Vehicle fleet management.
4. Fuel inventory management.
5. Equipment maintenance.
6. Warehouse operations.
7. Supply interruption scenarios.
8. Equipment readiness assessment.

### G. Communications and command systems
1. Radio communication simulations.
2. Communication failure scenarios.
3. Command-centre coordination.
4. Information reporting.
5. Situational-awareness dashboards.
6. Interdepartmental coordination.
7. Defensive cyber incident simulations.

### H. Training and readiness
1. Physical fitness assessment.
2. Leadership exercises.
3. Team coordination.
4. Equipment familiarization.
5. Vehicle familiarization.
6. Field safety.
7. Decision-making under pressure.
8. Emergency preparedness.
9. Mission planning at a high-level administrative and safety level.
10. After-action reviews.

---

# PART 2 — ENVIRONMENTS MUST MATCH THE OPERATION

THIS IS A CRITICAL REQUIREMENT.

Never display the same generic environment for every operation.

Each operation must load an appropriate, dedicated environment.

Examples:

### Jungle environment
Must include:
- Dense vegetation.
- Different tree species and heights.
- Thick undergrowth.
- Natural ground variation.
- Muddy areas.
- Streams and rivers.
- Rocks and fallen trees.
- Reduced visibility caused by vegetation.
- Natural lighting and shadows.
- Insects, birds and ambient environmental sounds.
- Rain and changing weather.
- Natural paths and open clearings.

### Mountain environment
Must include:
- Realistic mountain formations.
- Elevation changes.
- Rocky surfaces.
- Slopes and valleys.
- Natural vegetation.
- Changing visibility.
- Weather variations.
- Mountain paths and infrastructure.

### Urban environment
Must include:
- Houses and apartment buildings.
- Roads and intersections.
- Shops and public buildings.
- Streetlights.
- Vehicles.
- Sidewalks.
- Public spaces.
- Interior and exterior building spaces.
- Appropriate civilian presence in relevant scenarios.

### Savannah environment
Must include:
- Open grassland.
- Scattered trees.
- Natural terrain variation.
- Dry and wet vegetation.
- Dirt roads.
- Changing weather and visibility.
- Natural wildlife ambience.

### Desert environment
Must include:
- Sand and rocky ground.
- Sparse vegetation.
- Heat and atmospheric effects.
- Distant terrain formations.
- Wind and dust effects.
- Appropriate environmental lighting.

### Rural environment
Must include:
- Farms.
- Small settlements.
- Dirt roads.
- Vegetation.
- Houses.
- Agricultural structures.
- Water sources.
- Natural terrain.

### Night environment
Must include:
- Actual nighttime lighting.
- Moonlight and environmental darkness.
- Realistic artificial lights.
- Vehicle headlights.
- Building lights.
- Weather-dependent visibility.

Do not simply apply a dark filter to the daytime scene.

---

# PART 3 — ISOLATION AND COMMUNICATION-LOSS SCENARIOS

Create serious, believable isolated-unit training scenarios.

When a scenario is designated as an isolated or cut-off scenario, the simulation must actually represent the consequences of isolation.

Include:
- Loss of normal communication connectivity.
- Delayed information.
- Limited resupply.
- Reduced access to external support.
- Resource shortages.
- Battery and power limitations.
- Environmental difficulties.
- Medical support availability constraints.
- Changing weather.
- Team welfare and readiness monitoring.
- Reconnection and recovery of communications.
- Emergency reporting and support coordination.

The scenario must have meaningful consequences and a changing state.

Do not merely display a warning that says "communication lost." The simulation must reflect the effect on the wider exercise.

Keep the simulation focused on safety, resilience, coordination, resource management and recovery rather than combat tactics.

---

# PART 4 — REALISTIC SOLDIER LIFE SIMULATION

Introduce a dedicated SOLDIER LIFE module.

Simulate the broader daily responsibilities and experiences of military personnel.

Include:

### Daily routine
- Morning preparation.
- Personal equipment checks.
- Physical training.
- Training schedules.
- Meals and hydration.
- Equipment cleaning and maintenance.
- Rest periods.
- Briefings.
- Training attendance.
- End-of-day reporting.

### Soldier readiness
Track:
- Training completion.
- Equipment condition.
- Fitness assessment results.
- Hydration and rest indicators.
- Medical readiness status.
- Assigned responsibilities.
- Attendance.
- Training performance.
- Welfare status.

### Personal equipment
Include realistic representations of:
- Uniforms.
- Boots.
- Backpacks.
- Helmets.
- Protective equipment.
- Water containers.
- First-aid kits.
- Communication equipment.
- Flashlights.
- Navigation devices.
- Field tools.

Equipment should have condition, availability and maintenance status.

### Camp and barracks life
Build an actual military camp environment containing:
- Sleeping quarters.
- Barracks.
- Dining facilities.
- Bathrooms and sanitation facilities.
- Medical facilities.
- Equipment storage.
- Training grounds.
- Administrative buildings.
- Vehicle parking.
- Recreation areas.
- Water and power infrastructure.

Allow users to explore the camp and understand its different facilities.

---

# PART 5 — REALISTIC ENVIRONMENTAL SIMULATION

Introduce a shared environmental simulation system.

Support:
- Dynamic weather.
- Rainfall.
- Fog.
- Wind.
- Day and night cycles.
- Changing sunlight.
- Ground conditions.
- Mud and wet surfaces.
- Water and river systems.
- Environmental sound.
- Vegetation movement.
- Temperature indicators.

Weather must affect the exercise in appropriate ways.

For example:
- Heavy rain should affect visibility and ground conditions.
- Fog should reduce distant visibility.
- Darkness should change environmental lighting.
- Strong wind should influence environmental ambience.
- Flooding should change the availability of certain routes and facilities.

These effects should be implemented as actual simulation state, not just visual decorations.

---

# PART 6 — REALISTIC PEOPLE AND INTERACTIONS

Improve the human simulation system.

Include:
- Soldiers with different roles.
- Instructors.
- Medical personnel.
- Engineers.
- Logistics personnel.
- Command personnel.
- Civilian characters where appropriate.
- Appropriate uniforms and equipment.
- Realistic animations.
- Walking, standing, sitting and working.
- Group interactions.
- Training activities.
- Camp activities.

Characters should have identifiable roles and appropriate behavior.

Do not use identical stationary characters throughout the environment.

---

# PART 7 — OPERATION SELECTION AND SCENARIO CONFIGURATION

Every scenario should have:

1. Scenario name.
2. Operation category.
3. Environment type.
4. Terrain.
5. Weather.
6. Time of day.
7. Exercise duration.
8. Personnel count.
9. Available resources.
10. Equipment readiness.
11. Communication status.
12. Environmental conditions.
13. Objectives.
14. Safety conditions.
15. Success criteria.
16. Assessment results.

Example scenario:

Name: Jungle Environmental Training

Environment: Dense tropical jungle.

Weather: Heavy rainfall.

Time: Early morning.

Personnel: Configurable training group.

Conditions: Reduced visibility, wet ground and limited communication availability.

Objectives: Environmental awareness, team coordination, resource management and safe navigation assessment.

Assessment: Team coordination, reporting quality, resource management and completion of safety requirements.

Another example:

Name: Isolated Camp Emergency

Environment: Remote mountainous training camp.

Weather: Severe rainfall.

Conditions: Communication interruption, delayed supplies and limited external support.

Objectives: Maintain personnel welfare, manage available resources, report incidents and coordinate restoration of essential services.

Assessment: Readiness, resource allocation, communication recovery and emergency coordination.

---

# PART 8 — USER INTERFACE

Create a comprehensive operations dashboard.

Include:
- Operations catalogue.
- Environment selection.
- Scenario selection.
- Soldier life module.
- Personnel management.
- Equipment management.
- Camp management.
- Weather controls.
- Training progress.
- Resource monitoring.
- Communications status.
- Exercise assessment.
- After-action reports.

Maintain the existing TacSim design language, dark/light themes and responsive layout.

The interface should be professional, modern and easy to navigate.

---

# PART 9 — TECHNICAL IMPLEMENTATION REQUIREMENTS

Before implementation:

1. Inspect the existing repository.
2. Read the technical roadmap.
3. Identify existing modules and reusable systems.
4. Identify existing environment assets.
5. Inspect the scene-loading architecture.
6. Inspect the character system.
7. Inspect the current database models.
8. Identify missing features.
9. Produce an implementation plan.

Do not replace existing working systems without a technical reason.

Build reusable environment components instead of creating unrelated copies.

Implement modular systems for:
- Environment loading.
- Scenario configuration.
- Weather.
- Day/night cycles.
- Character behavior.
- Soldier profiles.
- Equipment condition.
- Logistics.
- Communications.
- Exercise assessment.
- Scenario persistence.

Use optimized assets and level-of-detail techniques to protect performance on lower-end hardware.

Keep the existing performance budgets and automated tests.

---

# PART 10 — QUALITY REQUIREMENTS

The most important requirements are:

1. Each operation must use an appropriate environment.
2. A jungle scenario must load a convincing jungle.
3. A mountain scenario must load a convincing mountain environment.
4. An urban scenario must load an actual urban environment.
5. An isolated scenario must simulate real isolation consequences.
6. Soldier life must extend beyond the exercise itself.
7. Environmental conditions must affect simulation state.
8. Characters must have meaningful roles and activities.
9. Equipment must have condition and availability.
10. Scenarios must be repeatable and assessable.
11. The platform must remain responsive on the existing target hardware.
12. All features must integrate with the existing TacSim application.

Do not use placeholder scenes and label them as completed environments.

Do not use static screenshots in place of interactive 3D environments.

Do not mark a module complete merely because its menu item exists.

---

# PART 11 — SAFETY AND SCOPE

Keep this platform focused on professional training, environmental realism, emergency preparedness, peace support, humanitarian assistance, equipment familiarization, logistics, leadership and coordination.

Do not implement real-world attack instructions, weapon employment procedures, targeting guidance, tactical assault sequences or methods for harming people.

Use non-graphic representations for emergencies and incidents.

---

# PART 12 — IMPLEMENTATION WORKFLOW

Work incrementally.

PHASE 1: Repository audit and gap analysis.

PHASE 2: Operations catalogue and data architecture.

PHASE 3: Environment architecture and environment selection.

PHASE 4: Jungle, mountain, urban, rural and savannah environments.

PHASE 5: Weather, lighting and environmental simulation.

PHASE 6: Soldier life, camp and barracks.

PHASE 7: Personnel and character interactions.

PHASE 8: Equipment, logistics and readiness.

PHASE 9: Isolation, communications and emergency scenarios.

PHASE 10: Dashboard and assessment reports.

PHASE 11: Performance optimization.

PHASE 12: Automated tests and final verification.

For each phase:
- Inspect before modifying.
- Implement only the agreed scope.
- Run relevant tests.
- Capture screenshots.
- Record completed and incomplete features.
- Update the technical roadmap.
- Report changed files.
- Report performance impact.
- Do not commit or push without my review.

## FINAL INSTRUCTION

First, audit the current TacSim repository and compare its existing functionality against this specification.

Do not start implementing everything immediately.

Return:
1. Existing capabilities.
2. Missing capabilities.
3. Existing reusable assets.
4. Required new assets.
5. Architecture changes needed.
6. Performance risks.
7. A phased implementation plan.

Wait for my review before beginning implementation.

---

# Part C — TACSIM — MASTER DEVELOPMENT EXECUTION PROMPT

## Complete Phases 2–14 | Build the Integrated Platform Before Final Comprehensive Testing

You are the lead software architect, senior full-stack engineer, simulation engineer, 3D developer, database engineer, AI engineer and QA lead responsible for completing the existing TacSim project.

Your task is to continue developing the existing TacSim codebase through every remaining approved development phase, from Phase 2 to Phase 14.

**Do not restart the project. Do not replace its architecture unnecessarily. Do not stop after producing plans or prototypes. Build the actual integrated working platform.**

---

# 1. PROJECT LOCATION AND EXISTING ARCHITECTURE

Project root:

The repository root (the folder that contains `backend/`, `frontend/` and `docs/`)

Existing technology:
- Backend: Python, FastAPI, SQLAlchemy, Alembic and SQLite.
- Frontend: JavaScript, Three.js r187 and Vite.
- Testing: pytest, Playwright and browser-based tests.
- Simulation: existing fixed-step, deterministic simulation core.
- Authentication: existing account and permission architecture.
- Database: existing TacSim database and migration history.

Before development:

1. Inspect the complete repository.
2. Read:
   - `docs/MASTER_SPECIFICATION.md`
   - `docs/EXPANSION_PLAN.md`
   - `docs/TECHNICAL_PLAN.md`
   - `docs/COMPLETION_MATRIX.md`
   - `docs/perf/README.md`
   - `README.md`
3. Inspect existing backend models, API endpoints, migrations, services, frontend modules, simulation core, assets and tests.
4. Check the current Git branch, latest commit and working-tree status.
5. Identify all existing implemented functionality.
6. Identify unfinished work and architectural dependencies.

Preserve all existing work, including Phases 0 and 1.

Do not overwrite, remove or simplify existing functionality merely to make new development easier.

# 2. OVERALL OBJECTIVE

Build TacSim into a comprehensive, integrated institutional training and simulation platform.

It must go beyond a 3D simulator or administrative dashboard.

It should combine:

- Training and education.
- Personnel management.
- Institutional administration.
- Personnel welfare and readiness.
- Equipment and asset management.
- Logistics and inventory.
- Engineering and infrastructure.
- Medical coordination.
- Humanitarian assistance.
- Disaster-response training.
- Peace-support education.
- Communications and coordination.
- Environmental simulation.
- Scenario management.
- Performance evaluation.
- AI-assisted analysis.
- Reporting and institutional decision support.

The result must be one connected platform rather than unrelated modules.

All scenarios, personnel, facilities, locations, vehicles and equipment must use fictional training data.

Keep the system focused on education, readiness, safety, logistics, institutional management, humanitarian support and general coordination.

Do not implement real-world attack instructions, weapon employment guidance, targeting workflows or sensitive operational procedures.

# 3. DEVELOPMENT EXECUTION RULES

Follow these rules throughout Phases 2–14.

### Build first, comprehensive testing at the end

- Develop phases sequentially.
- Do not repeatedly interrupt development with lengthy full regression campaigns.
- Use lightweight checks when necessary to prevent obvious integration failures.
- Reserve comprehensive testing for Phase 14.
- Do not disable existing functionality or weaken acceptance criteria to make development appear complete.

### Integration

Every new module must connect to the existing architecture.

For example:
- Personnel must connect to departments, accounts and permissions.
- Training must connect to trainees, instructors, courses and assessments.
- Equipment must connect to inventory, maintenance and assignments.
- Scenarios must connect to the simulation engine, environment, events and assessments.
- AI must consume real stored information and explain its results.
- Dashboards must display actual API and database information.

### Database

- Use Alembic migrations for schema changes.
- Preserve existing records.
- Never silently reset or replace the real database.
- Use test databases for development checks.
- Record important changes in audit history.
- Maintain appropriate transaction handling.

### Security

- Enforce authentication and granular permissions.
- Apply department-level access restrictions where applicable.
- Validate API input.
- Protect sensitive records.
- Keep audit history append-only.
- Never expose passwords, tokens or secrets.
- Require independent authorization for important actions.

### Performance

Preserve the established targets:

| Metric | Target |
|---|---:|
| Median frame time | ≤20 ms |
| Total draw calls, including shadow passes | ≤250 |
| Triangles | ≤500,000 |
| Trainer build size | ≤12 MB |

Do not weaken these targets.

Use quality tiers suitable for the Intel HD 620 integrated GPU and 8 GB RAM development machine.

Use one environment at a time when appropriate to control memory consumption.

### Git

- Preserve the current Git history.
- Do not force-push.
- Do not commit or push without my explicit approval.
- Do not delete uncommitted work.
- Keep changes organized and reviewable.

# 4. REMAINING DEVELOPMENT PHASES

Execute the following phases in order.

---

# PHASE 2 — OPERATIONS AND TRAINING SYSTEM

Build the institutional training and operations management foundation.

### Required functionality

1. Training catalogue.
2. Course management.
3. Training categories.
4. Training objectives.
5. Instructor management.
6. Trainee enrollment.
7. Training schedules.
8. Training facilities.
9. Training sessions.
10. Attendance.
11. Assessment criteria.
12. Assessment records.
13. Certificates.
14. Training history.
15. Scenario catalogue.
16. Scenario creation and configuration.
17. Scenario objectives.
18. Scenario prerequisites.
19. Scenario difficulty.
20. Scenario assignments.
21. Scenario results.
22. Instructor review and approval.
23. Training progress dashboards.

### Assessment engine

Create an assessment engine that supports:
- Configurable assessment criteria.
- Objective scoring.
- Instructor feedback.
- Completion status.
- Historical performance.
- Competency tracking.
- Explainable results.

Do not generate fake assessment results.

Existing trainer functionality must remain available and become integrated with this system.

Deliverable: a working training and scenario management module connected to the existing TacSim database and simulation engine.

---

# PHASE 3 — ENVIRONMENT ENGINE

Build a reusable environment engine.

The engine must support:

- Environment creation.
- Environment loading and unloading.
- Terrain management.
- Vegetation.
- Buildings.
- Roads.
- Water bodies.
- Environmental objects.
- Lighting.
- Weather.
- Ambient audio.
- Collision.
- Navigation.
- Environmental zones.
- Interaction points.
- Save and restore.

Define a consistent environment interface so different environments can use the same simulation systems.

Ensure that environment loading, unloading and switching properly dispose of unused resources.

---

# PHASE 4 — ENVIRONMENT EXPANSION

Build three genuine 3D environments.

## A. Jungle environment

Include:
- Dense vegetation.
- Different tree species.
- Bushes and undergrowth.
- Natural terrain.
- Rocks.
- Streams.
- Muddy surfaces.
- Natural water bodies.
- Distinct vegetation density.
- Natural ambient sounds.
- Environmental lighting.

## B. Urban environment

Include:
- Streets.
- Residential buildings.
- Public buildings.
- Shops.
- Roads.
- Footpaths.
- Streetlights.
- Interior spaces where appropriate.
- Urban environmental objects.
- Ambient sounds.
- Different building materials.

## C. Desert environment

Include:
- Sand terrain.
- Rocky areas.
- Dry vegetation.
- Dunes.
- Desert structures.
- Different surface materials.
- Wind effects.
- Heat-related environmental conditions.
- Appropriate lighting and atmosphere.

Each environment must have its own identity.

Do not create three versions of the same flat ground with different textures.

Every environment must contain real geometry, meaningful interaction, distinct materials and functional environmental behavior.

Preserve existing environments and functionality, including FIBUA, ranges, drills, armoury and equipment viewer.

---

# PHASE 5 — ENVIRONMENTAL SIMULATION

Make environmental conditions affect actual simulation state.

Implement:

### Time
- Day.
- Night.
- Sunrise.
- Sunset.
- Time progression.
- Seasonal variations where appropriate.

### Weather
- Clear.
- Cloudy.
- Rain.
- Fog.
- Wind.
- Temperature variation.

### Environmental effects
- Wet ground.
- Mud.
- Flooding.
- Water levels.
- Visibility changes.
- Lighting changes.
- Environmental temperature.
- Surface conditions.
- Ambient sound changes.

Night must use real lighting systems rather than simply applying a dark screen overlay.

Weather must influence the simulation rather than only change the appearance.

Maintain deterministic behavior through the existing simulation core.

---

# PHASE 6 — PERSONNEL AND SOLDIER LIFE MANAGEMENT

Build a complete fictional personnel management system.

### Personnel
- Personnel profiles.
- Departments.
- Institutional roles.
- Training records.
- Qualifications.
- Attendance.
- Availability.
- Assignments.
- Performance history.
- Administrative records.

### Welfare and daily routines
- Accommodation.
- Meals.
- Hydration.
- Rest.
- Fitness.
- Equipment inspections.
- Maintenance requests.
- Welfare reporting.
- Daily schedules.
- General readiness records.

### Fitness and readiness
- Fitness assessment records.
- Training progression.
- Readiness history.
- Training recommendations.
- Instructor feedback.

Sensitive medical information must have restricted access and must not be displayed in general dashboards.

Use fictional identities only.

---

# PHASE 7 — CHARACTERS AND INTERACTION

Develop the character and interaction systems.

Include:
- Generic fictional characters.
- Civilian characters.
- Training personnel.
- Instructors.
- Institutional staff.
- Humanitarian workers.
- Medical personnel.
- Facility staff.

Implement:
- Character identities.
- Animation states.
- Walking.
- Idle behavior.
- Basic movement.
- Collision.
- Environmental interaction.
- Schedules.
- General navigation.
- Interaction prompts.
- Character activity status.

Improve character appearance and animation quality while respecting hardware limitations.

Characters must interact with the environment in meaningful ways rather than simply following repetitive fixed paths.

---

# PHASE 8 — EQUIPMENT, ASSETS AND LOGISTICS

Develop a connected logistics management system.

### Equipment
- Equipment catalogue.
- Asset identification.
- Equipment assignment.
- Equipment condition.
- Inspection records.
- Maintenance.
- Repair history.
- Availability.
- Lifecycle tracking.

### Inventory
- Warehouses.
- Storage locations.
- Stock levels.
- Consumable supplies.
- Equipment quantities.
- Requisitions.
- Transfers.
- Receipts.
- Issuance.
- Returns.
- Stock adjustments.

### Procurement
- Suppliers.
- Purchase requests.
- Procurement records.
- Approval workflows.
- Purchase history.
- Cost tracking.

### Vehicles
- Generic fictional vehicles.
- Vehicle records.
- Maintenance schedules.
- Fuel or energy records.
- Availability.
- Driver assignments.
- Transport schedules.
- Inspection records.

Every stock movement must be recorded permanently.

Important adjustments and requests must require appropriate approval.

---

# PHASE 9 — ENGINEERING, MEDICAL AND DISASTER RESPONSE

Develop institutional support modules.

### Engineering
- Infrastructure records.
- Building maintenance.
- Road and bridge inspection.
- Water infrastructure.
- Electricity infrastructure.
- Drainage.
- Maintenance requests.
- Engineering projects.
- Resource allocation.

### Medical coordination
- Medical facilities.
- Medical personnel scheduling.
- Medical supplies.
- First-aid education.
- Emergency incident records.
- Referral coordination.
- Transport requests.
- Medical equipment.
- Restricted health records.

### Disaster response
- Flood scenarios.
- Landslide scenarios.
- Earthquake scenarios.
- Fire scenarios.
- Severe weather.
- Infrastructure damage.
- Emergency coordination.
- Shelter management.
- Resource allocation.
- Recovery tracking.

Keep scenarios educational and non-graphic.

---

# PHASE 10 — PEACE SUPPORT AND HUMANITARIAN ASSISTANCE

Develop humanitarian and peace-support training systems.

Include:
- Civilian protection principles.
- Community engagement.
- Humanitarian coordination.
- Refugee support.
- Shelter management.
- Food distribution.
- Water distribution.
- Medical assistance coordination.
- Evacuation coordination.
- Civil-military cooperation.
- Community needs assessment.
- Resource allocation.
- Humanitarian reporting.

Create interactive training scenarios.

For example:

A fictional region experiences flooding. Participants must assess community needs, coordinate shelter availability, manage supplies, organize medical support and produce a recovery report.

The scenario should have measurable objectives and results.

---

# PHASE 11 — COMMUNICATIONS AND INSTITUTIONAL COORDINATION

Build an integrated communications and workflow system.

Include:
- Internal announcements.
- Notifications.
- Incident reports.
- Task assignment.
- Task tracking.
- Requests.
- Approval notifications.
- Emergency coordination.
- Meeting records.
- Briefings.
- Department communication.
- Message status.
- Delivery status.
- Communication history.

Simulate disconnected and delayed communications as educational scenarios.

Ensure users can see relevant task and notification statuses.

---

# PHASE 12 — AI AND ANALYTICS

Develop an explainable AI-assisted analysis system.

AI capabilities should include:

1. Training performance analysis.
2. Training recommendations.
3. Equipment maintenance forecasting.
4. Inventory demand forecasting.
5. Resource allocation analysis.
6. Scenario difficulty adjustment.
7. Anomaly detection.
8. Incident summarization.
9. Report generation.
10. Operational readiness summaries.
11. Historical trend analysis.
12. Decision-support explanations.

Important rules:

- Use actual stored information.
- Do not invent records or statistics.
- Distinguish measured facts from estimates.
- Explain the evidence behind recommendations.
- Keep deterministic calculations separate from AI-generated interpretation.
- Require human approval for important decisions.
- Provide useful fallback behavior if AI services are unavailable.

AI must support human decisions rather than automatically authorizing important institutional actions.

---

# PHASE 13 — DASHBOARD AND PLATFORM INTEGRATION

Integrate all modules into one coherent platform.

### Dashboard requirements

- Role-specific dashboards.
- Department-specific information.
- Operations overview.
- Training overview.
- Personnel overview.
- Equipment overview.
- Logistics overview.
- Engineering overview.
- Medical coordination.
- Humanitarian overview.
- Environmental simulation overview.
- AI analytics.
- Notifications.
- Reports.
- Maps.
- Scenario launcher.

### UI requirements

- Dark and light themes.
- Responsive layouts.
- Search.
- Filters.
- Interactive charts.
- Configurable widgets.
- Live updates.
- Notification center.
- Accessible navigation.
- Consistent component design.
- Clear loading and error states.

All controls must perform real actions.

Do not create buttons that merely look functional.

Every dashboard value must come from actual backend data or clearly identified simulation data.

### Maps

Integrate geographical and institutional maps using fictional locations.

Maps should represent:
- Facilities.
- Training environments.
- Warehouses.
- Medical facilities.
- Shelters.
- Infrastructure.
- Environmental conditions.
- Simulation events.

Use fictional map data and do not reproduce restricted real installations.

---

# PHASE 14 — FINAL INTEGRATION, OPTIMIZATION AND COMPREHENSIVE QA

This is the main comprehensive testing phase.

Do not declare the project finished before this phase is complete.

### Backend testing
- All API endpoints.
- Authentication.
- Authorization.
- Department restrictions.
- Database integrity.
- Migrations.
- Audit history.
- Events.
- Validation.
- Error handling.
- Approval workflows.
- Data persistence.

### Frontend testing
- Dashboard.
- Navigation.
- Role-specific access.
- Forms.
- Search.
- Filters.
- Charts.
- Maps.
- Notifications.
- Dark and light themes.
- Responsive layouts.
- Accessibility.

### Simulation testing
- Environment loading.
- Environment switching.
- Terrain.
- Weather.
- Day/night.
- Character behavior.
- Interactions.
- Collision.
- Simulation determinism.
- Save and restore.
- Resource disposal.

### Integration testing
Verify that the modules work together.

Examples:
- A training session updates trainee records.
- Assessment results appear in performance history.
- Equipment issuance updates inventory.
- Maintenance requests update equipment status.
- Humanitarian scenarios consume available resources.
- Notifications reflect actual workflow events.
- AI analysis uses actual historical records.
- Audit logs capture important actions.

### Performance testing

Measure:
- Frame time.
- Draw calls including shadow passes.
- Triangle count.
- Memory use.
- Startup time.
- Environment switching.
- Long-session stability.
- API response time.

Use the established performance targets without weakening them.

Test on the actual development machine and document its hardware and limitations.

### Security testing
- Permission enforcement.
- Privilege escalation prevention.
- Authentication.
- Session handling.
- Input validation.
- Sensitive record access.
- Audit immutability.
- Error information exposure.

### Regression testing

All existing functionality must continue working:

- Armoury.
- Standing ranges.
- Moving ranges.
- Bench drills.
- Assembly/disassembly drills.
- FIBUA.
- Equipment viewer.
- Keyboard.
- Mouse.
- Gamepad.
- Touch.
- Existing dashboard.
- Existing accounts and records.

### Final acceptance

Produce:
- Complete test report.
- Performance report.
- Security review.
- Integration report.
- Screenshots.
- API documentation.
- Updated README.
- Updated TECHNICAL_PLAN.
- Updated MASTER_SPECIFICATION if necessary.
- Updated COMPLETION_MATRIX.
- Known limitations.
- Deployment instructions.
- User guide.

Every feature must be classified honestly as:

- Not started.
- In progress.
- Implemented.
- Tested.
- Verified.

A feature must not be marked Verified without supporting evidence.

# 5. DEVELOPMENT ORDER AND MILESTONES

Execute phases sequentially:

Phase 2 → Phase 3 → Phase 4 → Phase 5 → Phase 6 → Phase 7 → Phase 8 → Phase 9 → Phase 10 → Phase 11 → Phase 12 → Phase 13 → Phase 14.

Do not skip a phase.

Do not start unrelated later phases while a phase's essential architecture is incomplete.

At the end of each phase:

1. Update the completion matrix.
2. Update the technical plan.
3. Document what was implemented.
4. Document what remains incomplete.
5. Record new database migrations.
6. Record integration dependencies.
7. Perform only essential lightweight checks.
8. Continue to the next phase.

Do not stop after merely describing what should be built.

Implement the actual functionality.

If a feature requires an external service, paid API, unavailable dataset or hardware device, build the appropriate modular interface and clearly document the dependency. Do not fake successful integration.

# 6. RESOURCE AND HARDWARE CONSTRAINTS

Development machine:
- Windows 11.
- Intel Core i5-7300U.
- Intel HD Graphics 620.
- 8 GB RAM.
- Python 3.11 and 3.13 environments available.

Design for this machine.

Use:
- Efficient geometry.
- Instancing.
- Merged meshes where appropriate.
- Shared materials.
- Texture reuse.
- Proper disposal.
- Level of detail.
- Quality settings.
- Efficient API queries.
- Database indexes.
- Pagination.
- Lazy loading.

Avoid:
- Unnecessary background processes.
- Repeatedly rebuilding the entire frontend.
- Keeping all 3D environments loaded simultaneously.
- Excessive browser memory usage.
- Unnecessary AI API calls.

# 7. PROJECT MANAGEMENT AND REPORTING

Maintain a development progress report.

For each phase record:

| Field | Description |
|---|---|
| Phase | Phase number and name |
| Status | Not started / In progress / Implemented / Tested / Verified |
| Backend | Implemented functionality |
| Frontend | Implemented functionality |
| Database | Models and migrations |
| Simulation | 3D and simulation functionality |
| Integration | Connected modules |
| Evidence | Files and relevant checks |
| Remaining | Outstanding work |

At the end of every phase, give a concise report.

Do not repeatedly ask me to approve routine implementation details already covered by the approved specification.

If a major architectural decision is genuinely necessary and not covered by the specification, explain the issue and wait for approval.

# 8. FINAL INSTRUCTION

Start by inspecting the current repository and Git status.

Confirm that Phases 0 and 1 are preserved.

Then execute Phase 2.

Continue through Phase 14 in the approved order.

**The objective is to deliver a complete, integrated, functional TacSim platform, not just documentation, mockups, isolated modules or a collection of unfinished features.**

Keep building until all remaining phases are implemented.

Reserve the comprehensive testing campaign for Phase 14, while performing only the lightweight checks needed to protect the integrity of ongoing development.

Do not commit or push without my explicit approval.

Do not claim completion without evidence.

Your priority is to finish the actual platform.

---

# Part D — 3D battlefield: forests, squad orders, vehicles (2026-12-16)

## The owner's request (word for word)

> remember all things which can help to have all system in 3d and controllable and also add more natural environment in different exercises so that you can see the jungle with forest and all type of jungle and different kind of tree as it is video taken of some real places and add some drones,helicopter and other vehicles of military moving so that soldier can be aware of the battle at 100% sometimes this vehicles might be used by AI and other by us where i can use one of them on battle and all units how they support each other and way of giving follower the orders please maximize them

## Decisions (owner, 2026-12-16)

| Question | Decision |
|---|---|
| Build order | (1) Forests, jungle types and tree variety; (2) orders to followers and units supporting each other; (3) AI-driven drones, helicopters and ground vehicles moving in the battle; (4) the trainee controlling them |
| Realism on the Intel HD 620 | Low stays within the budgets (Part A §19); denser, richer forests and more vehicles on Medium and High |
| Assets | A mix: shapes built in code, plus a few small downloaded CC0 photo textures where they make the biggest difference |
| What the trainee can control | All three: observation drone, ground vehicle and helicopter |

Constraints carried over: places, units and vehicles are generic and fictional (Part B); orders are game-level
commands (follow, hold, move to, take cover, regroup), not real attack procedures; every existing feature is kept.

## Follow-up request (owner, 2026-12-16, word for word)

> continue where you were please by adding more terrain, forrest and other online features which can make each and everything works well and logic to look as real remember to add all Aerial and unmanned vehicle as military do and all kind of vehicles we use in military like armour or anti-tank and ambulance and also on transport you know so go on and make them work so that everyone can be familiar with real life of soldier

## Progress (2026-12-16)

All four stages are built; the details are in [VEHICLES.md](VEHICLES.md).

| Stage | Status |
|---|---|
| 1. Forests and tree variety | Five forest types in the rainforest valley; a new savannah training area (acacia woodland, euphorbia hills, gallery forest, papyrus, tall grass, termite mounds) |
| 2. Orders and mutual support | Squad of four in Explore: follow/hold, move by bounds, take cover, regroup, mount/dismount; sector reports; the medic treats casualties |
| 3. AI vehicles | Quadcopter, surveillance UAV, utility, medevac and reconnaissance helicopters, tank, APC, anti-tank vehicle, ambulance, troop truck, tanker, patrol vehicle; convoys, overwatch, circuits, casualty evacuation |
| 4. Trainee control | Any vehicle or aircraft can be taken over (E), the trainee's own drone (U), the UAV from the ground control station; chase, seat and sensor views |

