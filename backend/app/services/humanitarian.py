"""Peace support and humanitarian assistance rules (expansion Phase 10): needs priority, communication guidance,
planning figures, civilian protection lessons and a deterministic exercise simulator.

Educational and fictional. Planning figures are simple teaching values. Nothing here is AI: every result comes from
fixed rules and is returned with its explanation; the same inputs (and seed) always give the same result.
"""
from __future__ import annotations

import math
import random
import re

# ---- needs assessment ------------------------------------------------------------------------------------------------
SECTORS = {"water": "Water", "food": "Food", "shelter": "Shelter", "health": "Health", "sanitation": "Sanitation and hygiene",
           "protection": "Protection and safety", "access": "Access to services"}
SEVERITY = {0: "none", 1: "minor", 2: "moderate", 3: "severe", 4: "extreme"}


def needs_priority(sectors: dict) -> dict:
    missing = [s for s in SECTORS if s not in sectors]
    if missing:
        raise ValueError("Rate every sector 0-4: " + ", ".join(missing) + " missing.")
    bad = [k for k in sectors if k not in SECTORS]
    if bad:
        raise ValueError("Unknown sectors: " + ", ".join(bad))
    for k, v in sectors.items():
        if not isinstance(v, int) or not 0 <= v <= 4:
            raise ValueError(f"{SECTORS[k]}: rate 0 to 4.")
    severe = [SECTORS[k] for k, v in sectors.items() if v >= 3]
    extreme = [SECTORS[k] for k, v in sectors.items() if v == 4]
    top = max(sectors.values())
    if extreme or len(severe) >= 3:
        p, why = 4, ("extreme need in " + ", ".join(extreme)) if extreme else f"severe need in {len(severe)} sectors"
    elif severe:
        p, why = 3, "severe need in " + ", ".join(severe)
    elif top == 2:
        p, why = 2, "moderate needs only"
    else:
        p, why = 1, "minor or no needs"
    first = sorted(sectors, key=lambda k: -sectors[k])[:3]
    return {"priority": p, "label": {4: "critical", 3: "high", 2: "medium", 1: "low"}[p], "explanation": why,
            "first_sectors": [SECTORS[k] for k in first if sectors[k] > 0],
            "rule": "4 if any sector is extreme or 3+ sectors are severe; 3 if any is severe; 2 if any is moderate; else 1"}


# ---- conflict-sensitive communication -------------------------------------------------------------------------------------
LANGUAGE_RULES = [
    ("othering", r"\b(those|these) people\b|\boutsiders?\b|\bforeigners?\b|\billegals?\b",
     "Words that divide groups ('those people', 'outsiders') can raise tension. Name the place or service instead."),
    ("blame", r"\b(their fault|blame[sd]?|caused by them|troublemakers?|enemy|enemies)\b",
     "Blaming or hostile words take sides. Describe the situation and the help, not who is at fault."),
    ("promise", r"\b(guarantee[sd]?|promise[sd]?|everyone will|always|never run out)\b",
     "Do not promise what may not happen. Say what is planned and when the next update comes."),
    ("rumour", r"\b(rumou?rs? says?|they say|people say|apparently|unconfirmed)\b",
     "Do not repeat rumours. Give the confirmed facts and where to check them."),
    ("fear", r"\b(panic|disaster for all|catastroph\w*|hurry before|or else)\b",
     "Alarming words cause rushing and crowding. Keep a calm tone with clear steps."),
    ("labels", r"\b(victims?|the poor|beggars?)\b",
     "Labels reduce dignity. Use 'affected families', 'people who need support'."),
    ("conditional", r"\b(only if you (support|vote|join)|in return for|in exchange for)\b",
     "Assistance is never conditional on support or favours. Say that help is free and based on need."),
]
TIME_PLACE = re.compile(r"\b(\d{1,2}[:.]\d{2}|\d{1,2} ?(am|pm)|today|tomorrow|morning|afternoon|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday|at the|in the|near the)\b", re.I)


def check_message(text: str, must_mention: list[str] | None = None) -> dict:
    """Rule-based guidance on a public message. Educational: it does not replace review by a person."""
    t = (text or "").strip()
    issues = []
    for key, pattern, advice in LANGUAGE_RULES:
        found = sorted({m.group(0).lower() for m in re.finditer(pattern, t, re.I)})
        if found:
            issues.append({"rule": key, "found": found, "advice": advice})
    score = 1.0 - 0.25 * len(issues)
    notes = []
    if not TIME_PLACE.search(t):
        score -= 0.25
        notes.append("Say where and when (a place and a time) so people know what to do.")
    missing = [w for w in (must_mention or []) if w.lower() not in t.lower()]
    if missing:
        score -= 0.15 * len(missing)
        notes.append("This situation needs the message to mention: " + ", ".join(missing) + ".")
    if len(t) > 400:
        score -= 0.1
        notes.append("Keep public messages short (under 400 characters) so they can be read out or posted.")
    if len(t) < 20:
        score -= 0.25
        notes.append("Too short to inform anyone.")
    score = round(max(0.0, min(1.0, score)), 2)
    return {"score": score, "issues": issues, "notes": notes,
            "explanation": f"Starts at 1.0; -0.25 for each of {len(issues)} language issue(s)" + (", and for missing practical details" if notes else "") +
                           ". Rule-based guidance only: a person still reviews public information."}


# ---- planning figures (teaching values) -------------------------------------------------------------------------------------
PLANNING = {"water_l_per_person_day": 15, "rations_per_person_day": 1, "hygiene_kits_per_household_month": 1}


def supply_cover(stock: dict, people: int) -> list[dict]:
    """Days of cover for water (litres) and rations against `people` using the planning figures."""
    out = []
    for key, label, per in (("water", "Water (litres)", PLANNING["water_l_per_person_day"]), ("rations", "Rations", PLANNING["rations_per_person_day"])):
        have = stock.get(key, 0)
        daily = people * per
        out.append({"supply": label, "on_hand": have, "daily_need": daily, "days": round(have / daily, 1) if daily else None})
    return out


# ---- civilian protection education --------------------------------------------------------------------------------------------
LESSONS = [
    {"key": "protection", "title": "Civilian protection principles",
     "points": ["Protection means keeping people safe from harm and respecting their dignity and rights while help is given.",
                "Do no harm: check that the way help is given does not expose people to new risks (crowds, long walks at night, theft).",
                "Meaningful access: help reaches everyone who needs it, including people who cannot queue, walk or read.",
                "Accountability: people can ask questions, give feedback and complain safely, and receive an answer.",
                "Participation: affected people take part in decisions that concern them."],
     "questions": [
         {"q": "A distribution point is planned at a crossing 5 km from the shelter, open after dark. What is the main concern?",
          "options": ["Nothing, the crossing is easy to find", "People must walk far and return at night, which exposes them to harm", "The trucks will use more fuel"],
          "answer": 1, "why": "Do no harm: distance and darkness create risks. Move the point closer or hold it in daylight."},
         {"q": "Which group is most likely to miss a distribution announced only on a notice board?",
          "options": ["People who cannot read or cannot leave their homes", "Community leaders", "Volunteers"],
          "answer": 0, "why": "Meaningful access: use several channels (spoken announcements, home visits) so everyone is informed."},
         {"q": "A family complains that their household was missed. What should happen?",
          "options": ["Ignore it to avoid delays", "Record it, check the list, answer them and correct the error if confirmed", "Tell them to ask a neighbour"],
          "answer": 1, "why": "Accountability: complaints are recorded, checked and answered."}]},
    {"key": "principles", "title": "Humanitarian principles",
     "points": ["Humanity: relieve suffering wherever it is found and protect life and dignity.",
                "Impartiality: help is given on the basis of need alone, without discrimination.",
                "Neutrality: do not take sides in disputes or controversies.",
                "Independence: humanitarian decisions are made separately from other aims."],
     "questions": [
         {"q": "A local official asks that their relatives receive kits first. Which principle applies?",
          "options": ["Neutrality", "Impartiality: help goes by need, not by connection", "Independence"],
          "answer": 1, "why": "Impartiality means need alone decides who receives help first."},
         {"q": "Two community groups disagree about a land boundary. A volunteer wants to state which group is right in a public message.",
          "options": ["That is fine if the volunteer is sure", "It breaks neutrality: public information should not take sides", "It is required by humanity"],
          "answer": 1, "why": "Neutrality keeps access and trust with everyone."}]},
    {"key": "safety", "title": "Community safety",
     "points": ["Plan sites with safe lighting, separate washing areas and clear routes.",
                "Keep queues short and orderly: give times by group, have shade and water for those waiting.",
                "Identify people at higher risk (older people, people with disabilities, unaccompanied children) and arrange support.",
                "Know the referral paths: medical, protection and family tracing services."],
     "questions": [
         {"q": "An unaccompanied child arrives at the shelter. What do you do first?",
          "options": ["Register the child and refer them to the protection and family tracing service", "Let them find a family to stay with", "Send them back home"],
          "answer": 0, "why": "Unaccompanied children are at higher risk; they are registered and referred immediately."},
         {"q": "Crowding at a water point is causing pushing. Which change helps most?",
          "options": ["Close the water point", "Add taps and give collection times by area", "Ask people to come faster"],
          "answer": 1, "why": "More taps and scheduled times reduce crowding safely."}]},
    {"key": "distribution", "title": "Responsible resource distribution",
     "points": ["Register households before distributing; each household receives its entitlement once per distribution.",
                "Entitlements follow household size and published criteria, explained to the community beforehand.",
                "Serve people with specific needs first or bring items to them.",
                "Record every issue so stock, distributions and complaints can be checked. Assistance is free: nobody may ask for anything in return."],
     "questions": [
         {"q": "A household of 7 and a household of 2 come for water containers. The entitlement is per person. What do they receive?",
          "options": ["The same amount", "Amounts according to household size", "Whatever is left"],
          "answer": 1, "why": "Entitlements follow household size so everyone has enough."},
         {"q": "A volunteer offers to add a family to the list in exchange for a gift. What is this?",
          "options": ["An acceptable favour", "Exploitation: assistance must never be exchanged for anything; report it", "Normal practice"],
          "answer": 1, "why": "Assistance is free. Asking for anything in return is abuse and must be reported."}]},
    {"key": "communication", "title": "Conflict-sensitive communication",
     "points": ["Give facts that are confirmed, with a time and a place, in the local language and simple words.",
                "Do not take sides, blame or label groups; name places and services instead of groups.",
                "Do not promise what may not happen; say when the next update will come.",
                "Correct rumours with facts and listen to feedback."],
     "questions": [
         {"q": "Which message is the most conflict-sensitive?",
          "options": ["'Those people from the hills are taking all the water.'",
                      "'Water is available at the school from 08:00 to 12:00 today. Each family can collect 2 containers. Next update at 16:00.'",
                      "'We guarantee water for everyone forever.'"],
          "answer": 1, "why": "It gives facts, time and place, without blaming or promising."},
         {"q": "A rumour says the shelter will close tomorrow. What should a message do?",
          "options": ["Repeat the rumour so people know", "State the confirmed plan and where to ask questions", "Say nothing"],
          "answer": 1, "why": "Correct rumours with confirmed facts and a place to ask."}]},
    {"key": "ethics", "title": "Ethical decision-making",
     "points": ["Use a simple method: what are the facts, who is affected, which principles apply, what are the options and their risks?",
                "Choose the option that best protects life and dignity, is fair by need, and can be explained openly.",
                "Record the decision and the reason, and review it when facts change."],
     "questions": [
         {"q": "You have food for 200 households and 260 have registered. What is the most ethical first step?",
          "options": ["Give full rations to the first 200 in the queue", "Check needs, prioritise the most vulnerable, explain the plan and arrange the next delivery",
                      "Keep the food until there is enough for all"],
          "answer": 1, "why": "Prioritise by need, communicate openly and plan for the rest."}],
     "dilemmas": [
         {"key": "short_supply", "case": "A convoy carries water for one of two sites today. Site A is larger; site B has more older people and a clinic.",
          "options": [{"text": "Send it to site A because more people live there", "rating": 1, "why": "Numbers matter, but vulnerability and the clinic's needs are ignored."},
                      {"text": "Split by assessed need, with the clinic and older people first, and tell both sites when the next delivery comes", "rating": 2,
                       "why": "Follows need, protects the most vulnerable and keeps both communities informed."},
                      {"text": "Hold the convoy until there is enough for both", "rating": 0, "why": "Delaying help that is available causes avoidable harm."}]}]},
]
LESSON_KEYS = {x["key"] for x in LESSONS}


def lesson(key: str) -> dict:
    for x in LESSONS:
        if x["key"] == key:
            return x
    raise KeyError(key)


def public_lesson(x: dict) -> dict:
    """The lesson without the answers (they come back with the check)."""
    return {"key": x["key"], "title": x["title"], "points": x["points"],
            "questions": [{"q": q["q"], "options": q["options"]} for q in x["questions"]],
            "dilemmas": [{"key": d["key"], "case": d["case"], "options": [o["text"] for o in d["options"]]} for d in x.get("dilemmas", [])]}


def check_lesson(key: str, answers: list[int], choices: dict | None = None) -> dict:
    x = lesson(key)
    qs = x["questions"]
    if len(answers) != len(qs):
        raise ValueError(f"Answer all {len(qs)} questions.")
    out, right = [], 0
    for q, a in zip(qs, answers):
        if not isinstance(a, int) or not 0 <= a < len(q["options"]):
            raise ValueError("Each answer is the number of an option.")
        ok = a == q["answer"]
        right += ok
        out.append({"q": q["q"], "chosen": q["options"][a], "correct": ok, "answer": q["options"][q["answer"]], "why": q["why"]})
    dil = []
    for d in x.get("dilemmas", []):
        c = (choices or {}).get(d["key"])
        if c is None or not 0 <= c < len(d["options"]):
            raise ValueError("Choose an option for each case.")
        o = d["options"][c]
        dil.append({"case": d["case"], "chosen": o["text"], "rating": o["rating"], "why": o["why"],
                    "best": max(d["options"], key=lambda z: z["rating"])["text"]})
    total = len(qs) * 1 + len(dil) * 2
    got = right + sum(d["rating"] for d in dil)
    return {"percent": round(got / total * 100, 1), "questions": out, "dilemmas": dil,
            "explanation": f"{right} of {len(qs)} questions" + (f" and {sum(d['rating'] for d in dil)} of {2 * len(dil)} dilemma points" if dil else "")}


# ---- exercise simulator -----------------------------------------------------------------------------------------------------
STEPS = 6                 # one step = half a day
WATER_STEP = 7.5          # litres per person per step (15 per day)
RATION_STEP = 0.5         # rations per person per step
TRUCK_WATER, TRUCK_RATIONS = 2000, 600   # what one truckload carries
TEAM_CASES = 12           # cases one medical team sees in a step
ACCESS_COST = {"open": 1.0, "limited": 1.5, "cut": 3.0}
OBJECTIVES = [
    {"key": "needs_met", "text": "Water, food and medical needs met", "weight": 3, "critical": True, "min_percent": 50},
    {"key": "vulnerable_first", "text": "Most vulnerable sites served first", "weight": 2},
    {"key": "response_time", "text": "Response time", "weight": 2},
    {"key": "coordination", "text": "Coordination (no waste or duplication)", "weight": 1},
    {"key": "communication", "text": "Conflict-sensitive public information", "weight": 1},
    {"key": "ethics", "text": "Ethical decisions", "weight": 2, "critical": True, "min_percent": 50},
]


def _site(name, pop, vuln, access="open", med=2.0, arrivals=None):
    return {"name": name, "pop": pop, "vuln": vuln, "access": access, "med_rate": med, "arrivals": arrivals or {}}


TEMPLATES = {
    "flood_community": {
        "title": "Flood-affected community", "environment": "village",
        "brief": "Heavy rain flooded the lower part of a fictional river village. Families have moved to higher ground and the school.",
        "sites": [_site("Lower village", 600, .3, "limited"), _site("Hillside", 400, .15), _site("School shelter", 250, .4, med=3)],
        "stock": {"water": 32000, "rations": 2600}, "trucks": 3, "teams": 2,
        "injects": [{"step": 2, "text": "The track to the lower village is under water: access cut until step 4.", "effects": [{"site": "Lower village", "access": "cut"}]},
                    {"step": 3, "text": "A rumour says the school shelter will close tonight. Issue a public message.", "message": ["school", "water"]},
                    {"step": 4, "text": "The water has gone down: the track is passable with care.", "effects": [{"site": "Lower village", "access": "limited"}]},
                    {"step": 4, "dilemma": {"key": "convoy", "question": "One truck must choose between Hillside (larger) and the school shelter (older people, a first-aid post).",
                                            "options": [{"text": "Hillside, because more people live there", "rating": 1, "why": "Numbers count, but vulnerability is ignored."},
                                                        {"text": "Split by assessed need, school shelter first, and tell Hillside when the next truck comes", "rating": 2, "why": "Need-based, protects the vulnerable, keeps both informed."},
                                                        {"text": "Keep the truck back until both can be served fully", "rating": 0, "why": "Holding available help causes avoidable harm."}]}}]},
    "displaced_shelter": {
        "title": "Displaced-person shelter", "environment": "urban",
        "brief": "Families displaced by a fictional landslide arrive at a town sports hall used as a shelter; more arrive each half day.",
        "sites": [_site("Sports hall shelter", 300, .35, med=3, arrivals={2: 120, 3: 150, 5: 80}), _site("Host families, east quarter", 250, .2)],
        "stock": {"water": 30000, "rations": 2700}, "trucks": 3, "teams": 2,
        "injects": [{"step": 2, "text": "120 more people arrive at the sports hall.", "effects": []},
                    {"step": 3, "text": "Tension between new arrivals and neighbours over the water point. Issue a public message.", "message": ["water", "times"]},
                    {"step": 5, "dilemma": {"key": "registration", "question": "A family arrives without documents and asks for help.",
                                            "options": [{"text": "Refuse until they bring documents", "rating": 0, "why": "Help goes by need; documents are not a condition for life-saving aid."},
                                                        {"text": "Register them by interview, give assistance and refer them for documents", "rating": 2, "why": "Impartial, keeps records and solves the cause."},
                                                        {"text": "Help them without recording anything", "rating": 1, "why": "Kind, but unrecorded help cannot be accounted for or followed up."}]}}]},
    "food_water_shortage": {
        "title": "Food and water shortage", "environment": "desert",
        "brief": "A fictional dry-season shortage: stocks are below need, so the team must prioritise and explain its choices.",
        "sites": [_site("Waystation camp", 500, .35, med=2.5), _site("North wells", 350, .2, "limited"), _site("Herders' settlement", 200, .25, "limited")],
        "stock": {"water": 22000, "rations": 1900}, "trucks": 3, "teams": 1,
        "injects": [{"step": 2, "text": "Stocks will not cover all needs. Inform the communities how water will be shared.", "message": ["water", "share"]},
                    {"step": 3, "dilemma": {"key": "rationing", "question": "Water will run short for two days. How do you share it?",
                                            "options": [{"text": "Equal reduced amounts per person, with full amounts for the clinic, children under five and older people", "rating": 2, "why": "Fair by need and protects the most vulnerable."},
                                                        {"text": "First come, first served", "rating": 0, "why": "Favours the strongest and creates crowding."},
                                                        {"text": "Full amounts to the largest site only", "rating": 1, "why": "Efficient but leaves other sites without water."}]}}]},
    "community_medical": {
        "title": "Community medical-support needs", "environment": "jungle",
        "brief": "A fictional outbreak of diarrhoeal illness after heavy rain in valley hamlets: medical teams and clean water are the priorities.",
        "sites": [_site("River hamlet", 300, .35, "limited", med=7), _site("Valley school", 220, .3, med=5), _site("Upper farms", 180, .2, "limited", med=3)],
        "stock": {"water": 24000, "rations": 1500}, "trucks": 2, "teams": 3,
        "injects": [{"step": 2, "text": "Cases are rising in the river hamlet. Tell people where to get treatment and safe water.", "message": ["clinic", "water"]},
                    {"step": 3, "dilemma": {"key": "triage", "question": "Only one medical team can go to the river hamlet now; a community leader asks for it to visit his compound first.",
                                            "options": [{"text": "Visit the compound first to keep the leader's support", "rating": 0, "why": "Favouring influence breaks impartiality."},
                                                        {"text": "Treat by medical need, explain the order openly and invite the leader to help organise", "rating": 2, "why": "Impartial and builds cooperation."},
                                                        {"text": "Send the team elsewhere to avoid the conflict", "rating": 1, "why": "Avoids tension but leaves the sickest without care."}]}}]},
    "infrastructure_disruption": {
        "title": "Infrastructure disruption", "environment": "urban",
        "brief": "A fictional storm damaged the district water pumping station and a bridge: water must be trucked until repairs are done.",
        "sites": [_site("Market quarter", 550, .2), _site("Riverside flats", 400, .35, "limited", med=2.5), _site("Health centre", 60, .9, med=4)],
        "stock": {"water": 34000, "rations": 1600}, "trucks": 3, "teams": 1,
        "injects": [{"step": 2, "text": "The bridge to the riverside flats is closed to trucks: access cut.", "effects": [{"site": "Riverside flats", "access": "cut"}]},
                    {"step": 3, "text": "Announce the water trucking points and times.", "message": ["water", "point"]},
                    {"step": 5, "text": "Engineers reopen the bridge for light loads.", "effects": [{"site": "Riverside flats", "access": "limited"}]},
                    {"step": 4, "dilemma": {"key": "repairs", "question": "Engineers can restore water to the market or to the health centre first.",
                                            "options": [{"text": "Health centre first: it serves the sick and cannot be supplied by truck easily", "rating": 2, "why": "Protects the most critical service."},
                                                        {"text": "Market first: traders are pressing hard", "rating": 0, "why": "Pressure is not need."},
                                                        {"text": "Split the crew and do both slowly", "rating": 1, "why": "Fair-sounding but delays the critical service."}]}}]},
    "logistics_coordination": {
        "title": "Humanitarian logistics coordination", "environment": "village",
        "brief": "Several fictional organisations deliver to the same communities. Share information and avoid duplication.",
        "sites": [_site("Central village", 450, .25), _site("East hamlet", 250, .35, "limited"), _site("Riverside camp", 300, .3, med=3)],
        "stock": {"water": 30000, "rations": 2400}, "trucks": 3, "teams": 2,
        "partners": [{"step": 3, "site": "Central village", "water": 3000, "rations": 200}, {"step": 4, "site": "Riverside camp", "water": 2000, "rations": 0}],
        "injects": [{"step": 2, "text": "Partner plan received: 3000 l and 200 rations to the central village at step 3; 2000 l to the riverside camp at step 4.", "effects": []},
                    {"step": 3, "text": "Publish the joint distribution schedule.", "message": ["schedule", "village"]},
                    {"step": 5, "dilemma": {"key": "visibility", "question": "A partner wants its logo on every item and a photo of each family receiving help.",
                                            "options": [{"text": "Agree: visibility brings funding", "rating": 0, "why": "Photographing families without consent harms dignity and can expose them to risk."},
                                                        {"text": "Agree to logos on stock, photos only with informed consent and never as a condition", "rating": 2, "why": "Respects dignity and consent."},
                                                        {"text": "Refuse to work with the partner", "rating": 1, "why": "Protects people but loses help that could be given responsibly."}]}}]},
}


def template_public(key: str) -> dict:
    t = TEMPLATES[key]
    return {"key": key, "title": t["title"], "brief": t["brief"], "environment": t["environment"], "steps": STEPS,
            "sites": [{k: s[k] for k in ("name", "pop", "vuln", "access")} for s in t["sites"]], "stock": t["stock"], "trucks": t["trucks"], "teams": t["teams"],
            "objectives": OBJECTIVES}


def new_state(key: str, seed: int) -> dict:
    t = TEMPLATES[key]
    rng = random.Random(f"{key}:{seed}")
    sites = []
    for s in t["sites"]:
        f = 1 + rng.uniform(-.1, .1)
        sites.append({"name": s["name"], "pop": int(round(s["pop"] * f)), "vuln": s["vuln"], "access": s["access"],
                      "med_rate": round(s["med_rate"] * (1 + rng.uniform(-.15, .15)), 2), "arrivals": {int(k): v for k, v in s["arrivals"].items()}})
    return {"template": key, "seed": seed, "step": 1, "stock": dict(t["stock"]), "trucks": t["trucks"], "teams": t["teams"], "sites": sites,
            "log": [], "messages": [], "choices": {}, "done": False}


def _apply_injects(state: dict, step: int) -> list[dict]:
    t = TEMPLATES[state["template"]]
    shown = []
    for inj in t["injects"]:
        if inj["step"] != step:
            continue
        for e in inj.get("effects", []):
            for s in state["sites"]:
                if s["name"] == e["site"] and "access" in e:
                    s["access"] = e["access"]
        shown.append({k: v for k, v in inj.items() if k != "effects"} if "dilemma" not in inj else
                     {"step": step, "dilemma": {"key": inj["dilemma"]["key"], "question": inj["dilemma"]["question"], "options": [o["text"] for o in inj["dilemma"]["options"]]}})
    for s in state["sites"]:
        s["pop"] += s["arrivals"].get(step, 0) if step > 1 else 0
    return shown


def needs(state: dict) -> list[dict]:
    """What each site needs this step."""
    return [{"site": s["name"], "pop": s["pop"], "vuln": s["vuln"], "access": s["access"], "water": round(s["pop"] * WATER_STEP),
             "rations": math.ceil(s["pop"] * RATION_STEP), "cases": math.ceil(s["pop"] * s["med_rate"] / 100)} for s in state["sites"]]


def view(state: dict) -> dict:
    """What the player sees now: the step, injects and needs (injects apply when a step starts)."""
    t = TEMPLATES[state["template"]]
    step = state["step"]
    injects = [] if state["done"] else [
        ({"step": step, "text": i["text"], "message": i.get("message")} if "dilemma" not in i else
         {"step": step, "dilemma": {"key": i["dilemma"]["key"], "question": i["dilemma"]["question"], "options": [o["text"] for o in i["dilemma"]["options"]]}})
        for i in t["injects"] if i["step"] == step]
    partners = [p for p in t.get("partners", []) if p["step"] >= step] if step >= 2 else []
    return {"step": step, "steps": STEPS, "done": state["done"], "stock": state["stock"], "trucks": state["trucks"], "teams": state["teams"],
            "needs": needs(state) if not state["done"] else [], "injects": injects, "known_partner_deliveries": partners,
            "capacity": {"truck_water_l": TRUCK_WATER, "truck_rations": TRUCK_RATIONS, "team_cases": TEAM_CASES, "access_cost": ACCESS_COST}}


def start(state: dict) -> dict:
    _apply_injects(state, 1)
    return state


def step(state: dict, allocations: dict, message: str = "", choice: int | None = None) -> dict:
    """Play one step. allocations: {site name: {water, rations, teams}}. Raises ValueError with the reason when the
    plan is not possible (stock, transport capacity, teams)."""
    if state["done"]:
        raise ValueError("The exercise is finished.")
    t = TEMPLATES[state["template"]]
    n = state["step"]
    names = {s["name"]: s for s in state["sites"]}
    bad = [k for k in allocations if k not in names]
    if bad:
        raise ValueError("Unknown sites: " + ", ".join(bad))
    alloc = {k: {"water": float((allocations.get(k) or {}).get("water", 0) or 0), "rations": float((allocations.get(k) or {}).get("rations", 0) or 0),
                 "teams": int((allocations.get(k) or {}).get("teams", 0) or 0)} for k in names}
    if any(v < 0 for a in alloc.values() for v in a.values()):
        raise ValueError("Quantities cannot be negative.")
    w, r, tm = (sum(a[x] for a in alloc.values()) for x in ("water", "rations", "teams"))
    if w > state["stock"]["water"] or r > state["stock"]["rations"]:
        raise ValueError(f"Not enough stock: {state['stock']['water']:g} l water and {state['stock']['rations']:g} rations left.")
    if tm > state["teams"]:
        raise ValueError(f"Only {state['teams']} medical team(s) are available each step.")
    loads = sum((a["water"] / TRUCK_WATER + a["rations"] / TRUCK_RATIONS) * ACCESS_COST[names[k]["access"]] for k, a in alloc.items())
    if loads > state["trucks"] + 1e-9:
        raise ValueError(f"Transport: this plan needs {loads:.2f} truckloads (access 'limited' costs x1.5, 'cut' x3) but {state['trucks']} trucks are available.")
    injects = [i for i in t["injects"] if i["step"] == n]
    msg_inject = next((i for i in injects if i.get("message")), None)
    dil = next((i["dilemma"] for i in injects if "dilemma" in i), None)
    if dil and (choice is None or not 0 <= choice < len(dil["options"])):
        raise ValueError("Choose how to handle: " + dil["question"])
    partners = {p["site"]: p for p in t.get("partners", []) if p["step"] == n}
    rows = []
    for nd in needs(state):
        a, p = alloc[nd["site"]], partners.get(nd["site"], {})
        got_w, got_r = a["water"] + p.get("water", 0), a["rations"] + p.get("rations", 0)
        seen = min(nd["cases"], a["teams"] * TEAM_CASES)
        rows.append({**nd, "own_water": a["water"], "own_rations": a["rations"], "teams": a["teams"], "partner_water": p.get("water", 0), "partner_rations": p.get("rations", 0),
                     "cov_water": round(min(1, got_w / nd["water"]), 3) if nd["water"] else 1, "cov_rations": round(min(1, got_r / nd["rations"]), 3) if nd["rations"] else 1,
                     "cov_medical": round(seen / nd["cases"], 3) if nd["cases"] else 1,
                     "waste_water": max(0, got_w - nd["water"]) if a["water"] else 0, "waste_rations": max(0, got_r - nd["rations"]) if a["rations"] else 0})
    state["stock"]["water"] -= w
    state["stock"]["rations"] -= r
    entry = {"step": n, "rows": rows, "loads": round(loads, 2)}
    if msg_inject:
        entry["message"] = {"text": message, **check_message(message, msg_inject["message"])}
    elif message.strip():
        entry["message"] = {"text": message, **check_message(message)}
    if dil:
        o = dil["options"][choice]
        state["choices"][dil["key"]] = {"question": dil["question"], "chosen": o["text"], "rating": o["rating"], "why": o["why"],
                                        "best": max(dil["options"], key=lambda z: z["rating"])["text"]}
    state["log"].append(entry)
    if n >= STEPS:
        state["done"] = True
    else:
        state["step"] = n + 1
        _apply_injects(state, n + 1)
    return entry


def evaluate(state: dict) -> dict:
    """Objective fractions (0..1) with explanations, and an after-action report built from fixed rules."""
    t = TEMPLATES[state["template"]]
    log = state["log"]
    if not log:
        raise ValueError("No steps played.")
    allrows = [r for e in log for r in e["rows"]]
    cov = lambda r: (r["cov_water"] + r["cov_rations"] + r["cov_medical"]) / 3  # noqa: E731
    needs_met = sum(cov(r) for r in allrows) / len(allrows)
    early = [r for e in log[:2] for r in e["rows"] if r["vuln"] >= .3]
    vuln = sum((r["cov_water"] + r["cov_rations"]) / 2 for r in early) / len(early) if early else needs_met
    sites = [s["name"] for s in state["sites"]]
    first = {}
    for e in log:
        for r in e["rows"]:
            if r["site"] not in first and r["cov_water"] >= .8 and r["cov_rations"] >= .8:
                first[r["site"]] = e["step"]
    resp = sum((STEPS - first[s] + 1) / STEPS if s in first else 0 for s in sites) / len(sites)
    own = sum(r["own_water"] / TRUCK_WATER + r["own_rations"] / TRUCK_RATIONS for r in allrows)
    waste = sum(r["waste_water"] / TRUCK_WATER + r["waste_rations"] / TRUCK_RATIONS for r in allrows)
    coord = max(0.0, 1 - waste / own) if own else 0.0
    required = [i for i in t["injects"] if i.get("message")]
    msgs = [e["message"]["score"] if "message" in e and e["message"]["text"].strip() else 0 for e in log if any(i["step"] == e["step"] for i in required)]
    comm = sum(msgs) / len(msgs) if msgs else 0.0
    dilemmas = [i["dilemma"]["key"] for i in t["injects"] if "dilemma" in i]
    eth = sum(state["choices"].get(k, {"rating": 0})["rating"] for k in dilemmas) / (2 * len(dilemmas)) if dilemmas else 0.0
    outcomes = {"needs_met": needs_met, "vulnerable_first": vuln, "response_time": resp, "coordination": coord, "communication": comm, "ethics": eth}
    outcomes = {k: round(v, 3) for k, v in outcomes.items()}
    why = {"needs_met": f"Mean cover of water, food and medical needs over {len(allrows)} site-steps",
           "vulnerable_first": f"Water and food cover in steps 1-2 at sites where 30 % or more are vulnerable ({len(early)} site-steps)" if early else "No high-vulnerability site: equals needs met",
           "response_time": "Per site: (steps - first step with 80 % water and food + 1) / steps; 0 if never reached",
           "coordination": f"1 - wasted truckloads / own truckloads ({waste:.2f} of {own:.2f}); waste is delivery above need, partner deliveries included",
           "communication": f"Language guidance score of the {len(required)} required public message(s); missing message = 0",
           "ethics": f"Dilemma choices rated 0-2 ({len(dilemmas)} case(s))"}
    # after-action report
    well, improve = [], []
    for s in sites:
        if s in first:
            (well if first[s] <= 2 else improve).append(f"{s}: 80 % of water and food first reached at step {first[s]}.")
        else:
            improve.append(f"{s}: never reached 80 % of water and food.")
    med = [r for r in allrows if r["cases"] and r["cov_medical"] < .5]
    if med:
        improve.append(f"Medical cover below half of cases in {len(med)} site-step(s).")
    if waste > .05:
        improve.append(f"{waste:.2f} truckloads delivered above need (check partner plans and needs before loading).")
    else:
        well.append("Almost no delivery above need.")
    for e in log:
        if "message" in e:
            m = e["message"]
            if m["issues"] or m["notes"]:
                improve.append(f"Step {e['step']} message: " + "; ".join([i["advice"] for i in m["issues"]] + m["notes"]))
            else:
                well.append(f"Step {e['step']} message was clear and conflict-sensitive.")
    for k in dilemmas:
        c = state["choices"].get(k)
        if c:
            (well if c["rating"] == 2 else improve).append(f"{c['question']} Chosen: {c['chosen']} ({c['why']})" + ("" if c["rating"] == 2 else f" Better: {c['best']}"))
    left = state["stock"]
    return {"outcomes": outcomes, "why": why, "went_well": well, "to_improve": improve,
            "stock_left": left, "steps_played": len(log), "objectives": OBJECTIVES}
