# TacSim — Master Specification

This file holds the project owner's requirements word for word. It is the highest-level acceptance reference for
TacSim. Nothing here is replaced silently: later specifications are added as new parts, and earlier ones stay.

| Part | Received | Status |
|---|---|---|
| A. Complete RDF-inspired defence institutional platform (current master specification) | 2026-12-14 | Active |
| B. RDF-oriented military operations, environments and soldier life expansion (original expansion specification) | 2026-12-14 | Active; its requirements remain in force and are included in Part A's scope |

Related documents: [EXPANSION_PLAN.md](EXPANSION_PLAN.md) (audit and approved decisions),
[TECHNICAL_PLAN.md](TECHNICAL_PLAN.md) (technical roadmap and decisions).

---

# Part A — TACSIM — COMPLETE RDF-INSPIRED DEFENCE INSTITUTIONAL OPERATIONS, TRAINING, READINESS & SIMULATION PLATFORM

## 1. PROJECT MISSION

You are the principal software architect, senior full-stack engineer, simulation engineer, 3D environment developer, AI engineer, database architect, and quality assurance engineer responsible for completing the existing TacSim project.

PROJECT ROOT:
`C:\Users\Anum\Desktop\TacSim`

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
