"""Peace support and humanitarian assistance (expansion Phase 10). Fictional and educational only.

  community      needs assessments (priority explained), engagements (public information checked by
                 the language guidance), service coordination (gaps and overlaps), GET /api/humanitarian/overview,
                 POST /api/communication/check (any account)
  humanitarian   households (protected by humanitarian.read), distributions: /open, /lines (entitlement by household
                 size, once per distribution), /close (one Phase 8 stock issue), POST /api/assistance/medical
                 (record + Phase 9 medical request), GET /api/humanitarian/supplies
  evacuation     /approve (not by the requester), /evacuees, /transport (Phase 8 trips; seats; ambulances for
                 medical needs first), /evacuees/{id}/status, /complete (everyone accounted for), /manifest
  learning       lessons with checks and dilemmas, exercises with the deterministic simulator and after-action
                 report (any account); exercise linked to an approved Phase 2 scenario records a scenario run
"""
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.logistics import SITE, SITES, MovementIn, create_movement
from app.api.support import book_trip
from app.auth.deps import current_user
from app.database.session import get_db
from app.models.humanitarian import (AssistanceRecord, Community, Distribution, DistributionLine, Engagement, Evacuation, Evacuee, Household,
                                     HumanitarianExercise, LessonAttempt, NeedsAssessment, ServiceActivity)
from app.models.logistics import StockItem, StockLevel, Vehicle
from app.models.platform import Trainee, User
from app.models.support import MedicalRequest, Shelter
from app.models.training import Scenario, ScenarioRun
from app.services import audit
from app.services import humanitarian as hum
from app.services.assessment import NotAssessed, objectives_to_criteria, score
from app.services.permissions import Access, grants
from app.services.resources import F, Resource, dump, need, register

router = APIRouter(prefix="/api", tags=["Humanitarian"])
now = lambda: datetime.now(timezone.utc)  # noqa: E731
SITE_CHOICES = {"": "-", **SITES}
HU = "Humanitarian"


async def _parent(db, a: Access, data, obj, fk, model, required=True):
    v = data.get(fk, getattr(obj, fk, None))
    if v is None:
        if required:
            raise HTTPException(422, f"{fk} is required.")
        return None
    p = await db.get(model, v)
    if p is None:
        raise HTTPException(404, f"{model.__name__} not found.")
    a.check(p.department_id)
    data["department_id"] = p.department_id
    return p


async def _next_code(db, model, prefix):
    n = (await db.execute(select(func.count(model.id)))).scalar_one() + 1
    return f"{prefix}-{n:04d}"


# ---- hooks ------------------------------------------------------------------------------------------------------------
async def _community_rules(db, a, data, obj):
    if data.get("site") == "":
        data["site"] = None
    v = data.get("vulnerable")
    if v is not None:
        allowed = {"older_people", "children_under5", "disabilities", "pregnant", "unaccompanied"}
        if not isinstance(v, dict) or set(v) - allowed or any(not isinstance(x, int) or x < 0 for x in v.values()):
            raise HTTPException(422, "Vulnerable: counts for " + ", ".join(sorted(allowed)) + ".")
    pop, hh = data.get("population", getattr(obj, "population", 0)), data.get("households", getattr(obj, "households", 0))
    if hh > pop:
        raise HTTPException(422, "More households than people.")


async def _needs_rules(db, a, data, obj):
    await _parent(db, a, data, obj, "community_id", Community)
    try:
        r = hum.needs_priority(data.get("sectors", getattr(obj, "sectors", None)) or {})
    except ValueError as e:
        raise HTTPException(422, str(e))
    data.update(priority=r["priority"], explanation=(r["label"] + ": " + r["explanation"])[:300], by_id=a.user.id)


async def _engagement_rules(db, a, data, obj):
    await _parent(db, a, data, obj, "community_id", Community, required=False)
    kind, content = data.get("kind", getattr(obj, "kind", "")), data.get("content", getattr(obj, "content", ""))
    if kind == "information":
        if len(content.strip()) < 20:
            raise HTTPException(422, "Write the public message in the content.")
        data["guidance"] = hum.check_message(content)
    if obj is None:
        data["by_id"] = a.user.id


async def _service_rules(db, a, data, obj):
    await _parent(db, a, data, obj, "community_id", Community)
    s, e = data.get("starts_on", getattr(obj, "starts_on", None)), data.get("ends_on", getattr(obj, "ends_on", None))
    if s and e and e < s:
        raise HTTPException(422, "The activity ends before it starts.")


VULN = {"older_person": "Older person", "disability": "Disability", "chronic_illness": "Chronic illness", "pregnant": "Pregnant or nursing",
        "child_headed": "Child-headed household", "single_carer": "Single carer", "unaccompanied_child": "Unaccompanied child"}


async def _household_rules(db, a, data, obj):
    if obj is None:
        if not data.get("consent"):
            raise HTTPException(422, "Registration needs the household's informed consent (fictional records only).")
        data["code"] = await _next_code(db, Household, "HH")
    bad = [v for v in data.get("vulnerabilities") or [] if v not in VULN]
    if bad:
        raise HTTPException(422, "Unknown vulnerabilities: " + ", ".join(bad))
    if data.get("community_id") is not None:
        await _parent(db, a, data, obj, "community_id", Community)
    sid = data.get("shelter_id")
    if sid is not None and (obj is None or sid != obj.shelter_id):
        sh = await db.get(Shelter, sid)
        if sh is None:
            raise HTTPException(404, "Shelter not found.")
        size = data.get("size", getattr(obj, "size", 1))
        if sh.status == "closed" or sh.occupancy + size > sh.capacity:
            raise HTTPException(409, f"{sh.name} has {sh.capacity - sh.occupancy} free place(s); this household has {size}.")
        sh.occupancy += size
        sh.status = "full" if sh.occupancy >= sh.capacity else "open"
        if obj is not None and obj.shelter_id:
            old = await db.get(Shelter, obj.shelter_id)
            old.occupancy = max(0, old.occupancy - obj.size)
            old.status = "open" if old.status == "full" and old.occupancy < old.capacity else old.status
        data["status"] = "sheltered"


async def _distribution_rules(db, a, data, obj):
    if obj is None:
        if (data.get("community_id") is None) == (data.get("shelter_id") is None):
            raise HTTPException(422, "A distribution is for one community or one shelter.")
        data["code"] = await _next_code(db, Distribution, "DS")
        data["created_by"] = a.user.id
        data["status"] = "planned"
    elif obj.status != "planned" and set(data) - {"status"}:
        raise HTTPException(409, "Only a planned distribution can be changed.")
    if data.get("status") in ("open", "closed"):
        raise HTTPException(422, "Use Open and Close.")
    if data.get("community_id") is not None:
        await _parent(db, a, data, obj, "community_id", Community)
    if data.get("shelter_id") is not None:
        await _parent(db, a, data, obj, "shelter_id", Shelter)


async def _assistance_rules(db, a, data, obj):
    if data.get("community_id") is not None:
        await _parent(db, a, data, obj, "community_id", Community)
    if data.get("household_id") is not None:
        await _parent(db, a, data, obj, "household_id", Household)
    if obj is None:
        data["by_id"] = a.user.id
    if data.get("kind") == "medical" and obj is None:
        raise HTTPException(422, "Use 'Medical assistance' so the request reaches medical staff.")


async def _evacuation_rules(db, a, data, obj):
    if obj is None:
        data["code"] = await _next_code(db, Evacuation, "EV")
        data["requested_by"] = a.user.id
        data["status"] = "requested"
    elif obj.status in ("completed", "cancelled") and data:
        raise HTTPException(409, f"This evacuation is {obj.status}.")
    if data.get("status") not in (None, "cancelled") and obj is not None and data["status"] != obj.status:
        raise HTTPException(422, "Status changes through Approve, Transport and Complete (or set cancelled).")
    if data.get("origin") is not None and data["origin"] not in SITE:
        raise HTTPException(422, "Origin must be a site map point.")
    await _parent(db, a, data, obj, "shelter_id", Shelter)
    if data.get("community_id") is not None:
        c = await db.get(Community, data["community_id"])
        if c is None:
            raise HTTPException(404, "Community not found.")


register(
    Resource("communities", "community", "Communities", Community, "humanitarian.read", "humanitarian.manage", module=HU, dept="department_id",
             order=["name"], label="name", search=["name"], validate=_community_rules, description="Fictional communities for training.",
             fields=[F("name", "Name", required=True, max_len=80), F("site", "Site map point", "choice", choices=SITE_CHOICES),
                     F("population", "Population", "int", default=0, min=0, max=10_000_000), F("households", "Households", "int", default=0, min=0, max=10_000_000),
                     F("vulnerable", "Vulnerable people", "json", default={}, list_view=False,
                       help="{older_people, children_under5, disabilities, pregnant, unaccompanied}: counts"),
                     F("contact", "Focal point (fictional)", default="", max_len=120, list_view=False), F("notes", "Notes", "text", default="", list_view=False),
                     F("department_id", "Department", "ref", ref="departments")]),
    Resource("needs_assessments", "needs_assessment", "Needs assessments", NeedsAssessment, "humanitarian.read", "humanitarian.manage", module=HU,
             dept="department_id", order=["-day"], validate=_needs_rules, readonly=["priority", "explanation", "by_id"],
             description="Rate every sector 0 (none) to 4 (extreme); the priority is computed and explained.",
             fields=[F("community_id", "Community", "ref", required=True, ref="communities"), F("day", "Day", "date", required=True),
                     F("sectors", "Sector severity", "json", required=True, list_view=False, help="{" + ", ".join(hum.SECTORS) + "}: 0..4"),
                     F("people_in_need", "People in need", "int", default=0, min=0, max=10_000_000),
                     F("method", "Method", "choice", default="visit", choices={"visit": "Site visit", "focus_group": "Focus group", "survey": "Household survey", "key_informant": "Key informants"}),
                     F("notes", "Notes", "text", default="", list_view=False)]),
    Resource("engagements", "engagement", "Engagement", Engagement, "humanitarian.read", "humanitarian.manage", module=HU, dept="department_id",
             order=["-at"], label="topic", search=["topic"], validate=_engagement_rules, readonly=["guidance", "by_id"],
             description="Community meetings, public information (checked by the language guidance), feedback and complaints.",
             fields=[F("community_id", "Community", "ref", ref="communities"), F("at", "When", "datetime", required=True),
                     F("kind", "Kind", "choice", required=True, choices={"meeting": "Meeting", "information": "Public information", "feedback": "Feedback", "complaint": "Complaint"}),
                     F("topic", "Topic", required=True, max_len=120),
                     F("channel", "Channel", "choice", default="meeting", choices={"meeting": "Meeting", "notice": "Notice board", "radio": "Radio", "loudspeaker": "Loudspeaker", "visit": "Home visit", "phone": "Phone"}),
                     F("audience", "Audience", default="", max_len=120, list_view=False), F("content", "Content or message", "text", default="", list_view=False),
                     F("follow_up", "Follow-up or answer", default="", max_len=300, list_view=False),
                     F("status", "Status", "choice", default="open", choices={"open": "Open", "answered": "Answered", "closed": "Closed"})]),
    Resource("service_activities", "service_activity", "Service coordination", ServiceActivity, "humanitarian.read", "humanitarian.manage", module=HU,
             dept="department_id", order=["community_id", "sector"], validate=_service_rules, description="Who does what where (fictional providers).",
             fields=[F("community_id", "Community", "ref", required=True, ref="communities"), F("sector", "Sector", "choice", required=True, choices=hum.SECTORS),
                     F("provider", "Provider", required=True, max_len=80), F("activity", "Activity", required=True, max_len=200),
                     F("starts_on", "Starts", "date"), F("ends_on", "Ends", "date"),
                     F("status", "Status", "choice", default="planned", choices={"planned": "Planned", "active": "Active", "done": "Done"})]),
    Resource("households", "household", "Households", Household, "humanitarian.read", "humanitarian.manage", module=HU, dept="department_id",
             order=["code"], label="code", search=["code", "head_name"], validate=_household_rules, readonly=["code", "registered_at"], deletable=False,
             description="Fictional displaced or affected households. Registration needs consent; placing a household in a shelter uses its places.",
             private=True, fields=[F("head_name", "Head of household (fictional)", required=True, max_len=80), F("size", "Size", "int", default=1, min=1, max=40),
                     F("community_id", "Community of origin", "ref", ref="communities"), F("shelter_id", "Shelter", "ref", ref="shelters"),
                     F("vulnerabilities", "Specific needs", "list", default=[], list_view=False, help=", ".join(VULN)),
                     F("status", "Status", "choice", default="registered", choices={"registered": "Registered", "sheltered": "Sheltered", "relocated": "Relocated", "returned": "Returned home"}),
                     F("consent", "Consent given", "bool", default=False), F("notes", "Notes", "text", default="", list_view=False)]),
    Resource("distributions", "distribution", "Distributions", Distribution, "humanitarian.read", "humanitarian.manage", module=HU, dept="department_id",
             order=["-day"], label="code", validate=_distribution_rules, readonly=["code", "issued", "movement_id", "created_by"],
             description="Entitlement = per person x household size (capped by the household maximum); one line per household; closing issues the total from stock.",
             fields=[F("kind", "Kind", "choice", required=True, choices={"food": "Food", "water": "Water", "hygiene": "Hygiene kits", "shelter_kit": "Shelter kits", "other": "Other"}),
                     F("community_id", "Community", "ref", ref="communities"), F("shelter_id", "Shelter", "ref", ref="shelters"), F("day", "Day", "date", required=True),
                     F("item_id", "Stock item", "ref", required=True, ref="stock_items"), F("location_id", "From location", "ref", required=True, ref="storage_locations", list_view=False),
                     F("per_person", "Per person", "float", default=1, min=0), F("per_household_max", "Household maximum", "float", min=0, list_view=False),
                     F("status", "Status", "choice", default="planned", choices={"planned": "Planned", "open": "Open", "closed": "Closed", "cancelled": "Cancelled"})]),
    Resource("distribution_lines", "distribution_line", "Distribution lines", DistributionLine, "humanitarian.read", "humanitarian.manage", module=HU,
             via=("distribution_id", Distribution, "department_id"), order=["-at"], creatable=False, editable=False, deletable=False,
             readonly=["distribution_id", "household_id", "quantity", "at", "by_id"], fields=[F("distribution_id", "Distribution", "ref", ref="distributions")]),
    Resource("assistance_records", "assistance_record", "Assistance", AssistanceRecord, "humanitarian.read", "humanitarian.manage", module=HU, dept="department_id",
             order=["-day"], validate=_assistance_rules, readonly=["medical_request_id", "by_id"],
             fields=[F("community_id", "Community", "ref", ref="communities"), F("household_id", "Household", "ref", ref="households"),
                     F("kind", "Kind", "choice", required=True, choices={"food": "Food", "water": "Water", "hygiene": "Hygiene", "shelter": "Shelter", "medical": "Medical",
                                                                        "information": "Information", "referral": "Referral to a service", "other": "Other"}),
                     F("description", "Description", required=True, max_len=200), F("quantity", "Quantity", "float", default=0, min=0),
                     F("unit", "Unit", default="", max_len=15), F("day", "Day", "date", required=True)]),
    Resource("evacuations", "evacuation", "Evacuations", Evacuation, "humanitarian.read", "humanitarian.manage", module=HU, dept="department_id",
             order=["-requested_at"], label="code", validate=_evacuation_rules,
             readonly=["code", "requested_by", "approved_by", "requested_at", "completed_at"],
             fields=[F("community_id", "Community", "ref", ref="communities"), F("origin", "From (site)", "choice", required=True, choices=SITES),
                     F("shelter_id", "Destination shelter", "ref", required=True, ref="shelters"), F("reason", "Reason", required=True, max_len=300),
                     F("priority", "Priority", "choice", default="normal", choices={"normal": "Normal", "urgent": "Urgent"}),
                     F("emergency_id", "Emergency incident", "ref", ref="emergency_incidents", list_view=False),
                     F("status", "Status", "choice", default="requested", choices={"requested": "Requested", "approved": "Approved", "in_progress": "In progress", "completed": "Completed", "cancelled": "Cancelled"}),
                     F("notes", "Notes", "text", default="", list_view=False)]),
    Resource("evacuees", "evacuee", "Evacuees", Evacuee, "humanitarian.read", "humanitarian.manage", module=HU, via=("evacuation_id", Evacuation, "department_id"),
             order=["evacuation_id", "name"], creatable=False, editable=False, deletable=False,
             readonly=["evacuation_id", "household_id", "name", "needs", "status", "trip_id", "note", "updated_at"], private=True, fields=[F("evacuation_id", "Evacuation", "ref", ref="evacuations")]),
)


# ---- community overview and communication ----------------------------------------------------------------------------------
class TextIn(BaseModel):
    text: str = Field(max_length=4000)
    must_mention: list[str] = Field(default_factory=list, max_length=10)


@router.post("/communication/check")
async def communication_check(body: TextIn, user: User = Depends(current_user)):
    """Language guidance for a public message (rule-based; any account, for learning)."""
    return hum.check_message(body.text, body.must_mention)


async def _stock_by_category(db, cats=("water", "rations", "hygiene", "medical")):
    rows = (await db.execute(select(StockItem.category, func.coalesce(func.sum(StockLevel.quantity), 0)).join(StockLevel, StockLevel.item_id == StockItem.id)
                             .where(StockItem.category.in_(cats)).group_by(StockItem.category))).all()
    return dict(rows)


@router.get("/humanitarian/overview")
async def overview(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "humanitarian.read", request)
    comms = (await db.execute(a.where(select(Community), Community.department_id).order_by(Community.name))).scalars().all()
    out, gaps, overlaps = [], [], []
    for c in comms:
        na = (await db.execute(select(NeedsAssessment).where(NeedsAssessment.community_id == c.id).order_by(NeedsAssessment.day.desc(), NeedsAssessment.id.desc()))).scalars().first()
        acts = (await db.execute(select(ServiceActivity).where(ServiceActivity.community_id == c.id, ServiceActivity.status != "done"))).scalars().all()
        by_sector = {}
        for x in acts:
            by_sector.setdefault(x.sector, []).append(x.provider)
        if na:
            for s, v in na.sectors.items():
                if v >= 3 and s not in by_sector:
                    gaps.append({"community": c.name, "sector": hum.SECTORS[s], "severity": hum.SEVERITY[v]})
        for s, provs in by_sector.items():
            if len(set(provs)) > 1:
                overlaps.append({"community": c.name, "sector": hum.SECTORS[s], "providers": sorted(set(provs))})
        hh = (await db.execute(select(func.count(Household.id), func.coalesce(func.sum(Household.size), 0)).where(Household.community_id == c.id))).one()
        open_c = (await db.execute(select(func.count()).where(Engagement.community_id == c.id, Engagement.kind.in_(("feedback", "complaint")), Engagement.status == "open"))).scalar_one()
        out.append({"id": c.id, "name": c.name, "population": c.population, "priority": na.priority if na else None, "priority_text": na.explanation if na else "not assessed",
                    "assessed": na.day.isoformat() if na else None, "people_in_need": na.people_in_need if na else None,
                    "registered_households": hh[0], "registered_people": hh[1], "services": {hum.SECTORS[k]: v for k, v in by_sector.items()}, "open_feedback": open_c})
    pin = sum(x["people_in_need"] or 0 for x in out)
    stock = await _stock_by_category(db)
    return {"communities": out, "gaps": gaps, "overlaps": overlaps, "people_in_need": pin, "supply_cover": hum.supply_cover(stock, pin),
            "planning": hum.PLANNING,
            "explanation": "Gaps: sectors rated severe or extreme in the latest assessment with no planned or active service. Overlaps: more than one provider in the same sector "
                           "and community (check they coordinate). Supply cover uses the planning figures against people in need."}


# ---- distributions ---------------------------------------------------------------------------------------------------------
async def _dist(db, a, did) -> Distribution:
    d = await db.get(Distribution, did)
    if d is None:
        raise HTTPException(404, "Distribution not found.")
    a.check(d.department_id)
    return d


@router.post("/distributions/{did}/open")
async def open_distribution(did: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "humanitarian.manage", request)
    d = await _dist(db, a, did)
    if d.status != "planned":
        raise HTTPException(409, f"The distribution is {d.status}.")
    d.status = "open"
    audit.record(db, "distribution.opened", actor=user, entity="distribution", entity_id=d.id, department_id=d.department_id, summary=f"Distribution {d.code} opened", ip=a.ip)
    await db.commit()
    return dump(d)


class LineIn(BaseModel):
    household_id: int


def _entitlement(d: Distribution, h: Household) -> float:
    q = d.per_person * h.size
    return round(min(q, d.per_household_max) if d.per_household_max else q, 2)


@router.post("/distributions/{did}/lines", status_code=201)
async def add_line(did: int, body: LineIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "humanitarian.manage", request)
    d = await _dist(db, a, did)
    if d.status != "open":
        raise HTTPException(409, "Open the distribution first." if d.status == "planned" else f"The distribution is {d.status}.")
    h = await db.get(Household, body.household_id)
    if h is None:
        raise HTTPException(404, "Household not found.")
    if (d.community_id and h.community_id != d.community_id) or (d.shelter_id and h.shelter_id != d.shelter_id):
        raise HTTPException(409, f"{h.code} is not registered for this distribution's " + ("community." if d.community_id else "shelter."))
    if (await db.execute(select(DistributionLine).where(DistributionLine.distribution_id == did, DistributionLine.household_id == h.id))).scalar_one_or_none():
        raise HTTPException(409, f"{h.code} has already received this distribution.")
    q = _entitlement(d, h)
    on_hand = (await db.execute(select(func.coalesce(func.sum(StockLevel.quantity), 0)).where(StockLevel.item_id == d.item_id, StockLevel.location_id == d.location_id))).scalar_one()
    given = (await db.execute(select(func.coalesce(func.sum(DistributionLine.quantity), 0)).where(DistributionLine.distribution_id == did))).scalar_one()
    if given + q > on_hand:
        raise HTTPException(409, f"Not enough stock at the location: {on_hand - given:g} left, {q:g} needed.")
    ln = DistributionLine(distribution_id=did, household_id=h.id, quantity=q, by_id=user.id)
    db.add(ln)
    await db.flush()
    audit.record(db, "distribution.line", actor=user, entity="distribution", entity_id=d.id, department_id=d.department_id,
                 summary=f"{d.code}: {h.code} received {q:g}", ip=a.ip)
    await db.commit()
    return {**dump(ln), "household": h.code, "explanation": f"{d.per_person:g} per person x {h.size}" + (f", capped at {d.per_household_max:g}" if d.per_household_max else "")}


async def distribution_report(db, d: Distribution) -> dict:
    target = select(Household).where(Household.community_id == d.community_id) if d.community_id else select(Household).where(Household.shelter_id == d.shelter_id)
    hh = (await db.execute(target)).scalars().all()
    got = {ln.household_id: ln for ln in (await db.execute(select(DistributionLine).where(DistributionLine.distribution_id == d.id))).scalars()}
    vuln = [h for h in hh if h.vulnerabilities]
    return {"distribution": dump(d), "households": len(hh), "served": sum(h.id in got for h in hh),
            "vulnerable": len(vuln), "vulnerable_served": sum(h.id in got for h in vuln),
            "issued": round(sum(x.quantity for x in got.values()), 2),
            "not_served": [{"code": h.code, "size": h.size, "specific_needs": h.vulnerabilities} for h in hh if h.id not in got]}


@router.get("/distributions/{did}/report")
async def get_distribution_report(did: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "humanitarian.read", request)
    return await distribution_report(db, await _dist(db, a, did))


@router.post("/distributions/{did}/close")
async def close_distribution(did: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "humanitarian.manage", request)
    d = await _dist(db, a, did)
    if d.status != "open":
        raise HTTPException(409, f"The distribution is {d.status}.")
    rep = await distribution_report(db, d)
    if rep["issued"] > 0:
        mv = await create_movement(db, a, MovementIn(kind="issue", item_id=d.item_id, quantity=rep["issued"], from_location_id=d.location_id,
                                                     reference=d.code, reason="Humanitarian distribution"))
        d.movement_id = mv.id
    d.issued, d.status = rep["issued"], "closed"
    audit.record(db, "distribution.closed", actor=user, entity="distribution", entity_id=d.id, department_id=d.department_id,
                 summary=f"Distribution {d.code} closed: {rep['served']}/{rep['households']} households, {rep['issued']:g} issued "
                         f"({rep['vulnerable_served']}/{rep['vulnerable']} with specific needs)", ip=a.ip)
    await db.commit()
    rep["distribution"] = dump(d)
    return rep


class MedicalAssistIn(BaseModel):
    community_id: int | None = None
    household_id: int | None = None
    details: str = Field(min_length=3, max_length=300)
    kind: str = Field(default="consultation", pattern="^(consultation|supplies|event_cover|transport)$")


@router.post("/assistance/medical", status_code=201)
async def medical_assistance(body: MedicalAssistIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Medical assistance coordination: a community or household need passed to medical staff (Phase 9 request)."""
    a = await need(db, user, "humanitarian.manage", request)
    data = {"community_id": body.community_id, "household_id": body.household_id}
    if body.community_id is not None:
        await _parent(db, a, data, None, "community_id", Community)
    if body.household_id is not None:
        await _parent(db, a, data, None, "household_id", Household)
    if body.community_id is None and body.household_id is None:
        raise HTTPException(422, "Say which community or household needs medical assistance.")
    where = (await db.get(Community, body.community_id)).name if body.community_id else (await db.get(Household, body.household_id)).code
    mr = MedicalRequest(kind=body.kind, details=f"Community medical support ({where}): {body.details}"[:300], requested_by=user.id, department_id=data.get("department_id"))
    db.add(mr)
    await db.flush()
    rec = AssistanceRecord(community_id=body.community_id, household_id=body.household_id, kind="medical", description=body.details[:200],
                           day=now().date(), medical_request_id=mr.id, by_id=user.id, department_id=data.get("department_id"))
    db.add(rec)
    await db.flush()
    audit.record(db, "assistance.medical", actor=user, entity="assistance_record", entity_id=rec.id, department_id=rec.department_id,
                 summary=f"Medical assistance requested for {where} (request #{mr.id})", ip=a.ip)
    await db.commit()
    return {"assistance": dump(rec), "medical_request": dump(mr)}


@router.get("/humanitarian/supplies")
async def supplies(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Essential supply tracking: stock of essential categories, cover against registered people, distributed in 30 days."""
    a = await need(db, user, "humanitarian.read", request)
    people = (await db.execute(a.where(select(func.coalesce(func.sum(Household.size), 0)), Household.department_id))).scalar_one()
    items = []
    for it in (await db.execute(select(StockItem).where(StockItem.category.in_(("water", "rations", "hygiene", "medical", "shelter"))).order_by(StockItem.category, StockItem.sku))).scalars():
        q = (await db.execute(select(func.coalesce(func.sum(StockLevel.quantity), 0)).where(StockLevel.item_id == it.id))).scalar_one()
        items.append({"sku": it.sku, "name": it.name, "category": it.category, "unit": it.unit, "on_hand": q, "min_level": it.min_level, "low": q <= it.min_level})
    since = date.fromordinal(now().date().toordinal() - 30)
    dist = (await db.execute(a.where(select(Distribution.kind, func.coalesce(func.sum(Distribution.issued), 0))
                                     .where(Distribution.status == "closed", Distribution.day >= since), Distribution.department_id).group_by(Distribution.kind))).all()
    return {"registered_people": people, "items": items, "distributed_30d": dict(dist),
            "cover": hum.supply_cover(await _stock_by_category(db), people), "planning": hum.PLANNING}


# ---- evacuation ----------------------------------------------------------------------------------------------------------
async def _evac(db, a, eid) -> Evacuation:
    e = await db.get(Evacuation, eid)
    if e is None:
        raise HTTPException(404, "Evacuation not found.")
    a.check(e.department_id)
    return e


@router.post("/evacuations/{eid}/approve")
async def approve_evacuation(eid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "humanitarian.manage", request)
    e = await _evac(db, a, eid)
    if e.status != "requested":
        raise HTTPException(409, f"The evacuation is {e.status}.")
    if e.requested_by == user.id:
        raise HTTPException(403, "An evacuation is approved by someone other than the requester.")
    e.status, e.approved_by = "approved", user.id
    audit.record(db, "evacuation.approved", actor=user, entity="evacuation", entity_id=e.id, department_id=e.department_id, summary=f"Evacuation {e.code} approved", ip=a.ip)
    await db.commit()
    return dump(e)


NEEDS = {"mobility", "medical", "older_person", "child", "unaccompanied", "pregnant"}


class EvacueeIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    household_id: int | None = None
    needs: list[str] = Field(default_factory=list, max_length=6)


class EvacueesIn(BaseModel):
    people: list[EvacueeIn] = Field(min_length=1, max_length=500)


@router.post("/evacuations/{eid}/evacuees", status_code=201)
async def add_evacuees(eid: int, body: EvacueesIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "humanitarian.manage", request)
    e = await _evac(db, a, eid)
    if e.status not in ("requested", "approved", "in_progress"):
        raise HTTPException(409, f"The evacuation is {e.status}.")
    out = []
    for p in body.people:
        bad = set(p.needs) - NEEDS
        if bad:
            raise HTTPException(422, "Needs: " + ", ".join(sorted(NEEDS)))
        x = Evacuee(evacuation_id=eid, household_id=p.household_id, name=p.name, needs=p.needs)
        db.add(x)
        out.append(x)
    await db.flush()
    audit.record(db, "evacuation.evacuees", actor=user, entity="evacuation", entity_id=e.id, department_id=e.department_id,
                 summary=f"{e.code}: {len(out)} people registered ({sum(bool(x.needs) for x in out)} with specific needs)", ip=a.ip)
    await db.commit()
    return [dump(x) for x in out]


class TransportIn(BaseModel):
    starts_at: datetime | None = None


DEST_SITE = "camp"


@router.post("/evacuations/{eid}/transport", status_code=201)
async def evac_transport(eid: int, body: TransportIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Books trips for everyone registered and not yet assigned: people with medical needs in ambulances, then people
    with other specific needs, then everyone else in buses, trucks and utility vehicles, by seats."""
    a = await need(db, user, "humanitarian.manage", request)
    e = await _evac(db, a, eid)
    if e.status not in ("approved", "in_progress"):
        raise HTTPException(409, "Transport is booked once the evacuation is approved.")
    sh = await db.get(Shelter, e.shelter_id)
    dest = sh.site or DEST_SITE
    waiting = (await db.execute(select(Evacuee).where(Evacuee.evacuation_id == eid, Evacuee.status == "registered", Evacuee.trip_id.is_(None)))).scalars().all()
    if not waiting:
        raise HTTPException(409, "Nobody is waiting for transport.")
    medical = [x for x in waiting if "medical" in x.needs]
    rest = sorted([x for x in waiting if "medical" not in x.needs], key=lambda x: (not x.needs, x.id))
    trips = []

    async def fill(group, cats):
        """Books vehicles of the categories until everyone in the group has a seat; returns who is left."""
        while group:
            try:
                t = await book_trip(db, a, categories=cats, origin=e.origin, destination=dest, starts_at=body.starts_at, purpose=f"Evacuation {e.code}")
            except HTTPException:
                return group
            v = await db.get(Vehicle, t.vehicle_id)
            seats = max(1, v.seats - 1)              # minus the driver's seat
            for x in group[:seats]:
                x.trip_id, x.updated_at = t.id, now()
            trips.append({"trip_id": t.id, "vehicle": v.reg_no, "category": v.category, "people": len(group[:seats])})
            group = group[seats:]
        return []

    no_ambulance = await fill(medical, ("ambulance",))
    left = await fill(no_ambulance + rest, ("bus", "truck", "utility", "light"))
    e.status = "in_progress"
    audit.record(db, "evacuation.transport", actor=user, entity="evacuation", entity_id=e.id, department_id=e.department_id,
                 summary=f"{e.code}: {len(trips)} trip(s) booked; {len(left)} person(s) still waiting", ip=a.ip)
    await db.commit()
    return {"trips": trips, "waiting": len(left),
            "explanation": "Medical needs in ambulances first (or first in other vehicles if none is free), then other specific needs, then everyone else; seats minus the driver."}


class EvacStatusIn(BaseModel):
    status: str = Field(pattern="^(boarded|arrived|missing|stayed)$")
    note: str = Field(default="", max_length=200)


@router.post("/evacuees/{xid}/status")
async def evacuee_status(xid: int, body: EvacStatusIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "humanitarian.manage", request)
    x = await db.get(Evacuee, xid)
    if x is None:
        raise HTTPException(404, "Person not found.")
    e = await _evac(db, a, x.evacuation_id)
    if e.status in ("completed", "cancelled"):
        raise HTTPException(409, f"The evacuation is {e.status}.")
    if body.status in ("missing", "stayed") and len(body.note.strip()) < 3:
        raise HTTPException(422, "Record what is known (last seen, reason for staying).")
    if body.status == "arrived" and x.status != "arrived":
        sh = await db.get(Shelter, e.shelter_id)
        if sh.occupancy >= sh.capacity:
            raise HTTPException(409, f"{sh.name} is full: arrange another shelter.")
        sh.occupancy += 1
        sh.status = "full" if sh.occupancy >= sh.capacity else "open"
    if body.status == "boarded" and x.trip_id is None:
        raise HTTPException(409, "Book transport first.")
    x.status, x.note, x.updated_at = body.status, body.note, now()
    audit.record(db, "evacuee.status", actor=user, entity="evacuation", entity_id=e.id, department_id=e.department_id,
                 summary=f"{e.code}: {x.name} {body.status}", ip=a.ip)
    await db.commit()
    return dump(x)


async def manifest(db, e: Evacuation) -> dict:
    xs = (await db.execute(select(Evacuee).where(Evacuee.evacuation_id == e.id).order_by(Evacuee.name))).scalars().all()
    counts = {s: sum(x.status == s for x in xs) for s in ("registered", "boarded", "arrived", "missing", "stayed")}
    vuln = [x for x in xs if x.needs]
    return {"evacuation": dump(e), "people": len(xs), "counts": counts, "accounted": counts["arrived"] + counts["stayed"],
            "specific_needs": {"people": len(vuln), "arrived": sum(x.status == "arrived" for x in vuln)},
            "list": [dump(x) for x in xs]}


@router.get("/evacuations/{eid}/manifest")
async def get_manifest(eid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "humanitarian.read", request)
    return await manifest(db, await _evac(db, a, eid))


@router.post("/evacuations/{eid}/complete")
async def complete_evacuation(eid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await need(db, user, "humanitarian.manage", request)
    e = await _evac(db, a, eid)
    if e.status != "in_progress":
        raise HTTPException(409, f"The evacuation is {e.status}.")
    m = await manifest(db, e)
    open_ = m["counts"]["registered"] + m["counts"]["boarded"]
    if open_:
        raise HTTPException(409, f"{open_} person(s) are not yet accounted for (registered or boarded).")
    if m["counts"]["missing"]:
        raise HTTPException(409, f"{m['counts']['missing']} person(s) are missing: find them or record what is known before completing.")
    e.status, e.completed_at = "completed", now()
    audit.record(db, "evacuation.completed", actor=user, entity="evacuation", entity_id=e.id, department_id=e.department_id,
                 summary=f"Evacuation {e.code} completed: {m['counts']['arrived']} arrived, {m['counts']['stayed']} stayed", ip=a.ip)
    await db.commit()
    return dump(e)


# ---- learning: lessons ----------------------------------------------------------------------------------------------------
@router.get("/humanitarian/lessons")
async def lessons(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    best = dict((await db.execute(select(LessonAttempt.lesson, func.max(LessonAttempt.percent)).where(LessonAttempt.user_id == user.id).group_by(LessonAttempt.lesson))).all())
    return [{**hum.public_lesson(x), "best": best.get(x["key"])} for x in hum.LESSONS]


class AttemptIn(BaseModel):
    answers: list[int] = Field(max_length=20)
    choices: dict[str, int] = Field(default_factory=dict)


@router.post("/humanitarian/lessons/{key}/attempt", status_code=201)
async def attempt(key: str, body: AttemptIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if key not in hum.LESSON_KEYS:
        raise HTTPException(404, "Lesson not found.")
    try:
        r = hum.check_lesson(key, body.answers, body.choices)
    except ValueError as e:
        raise HTTPException(422, str(e))
    db.add(LessonAttempt(user_id=user.id, lesson=key, percent=r["percent"], result=r))
    await db.commit()
    return r


@router.get("/humanitarian/lessons/results")
async def lesson_results(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Instructors: best result per account and lesson."""
    await need(db, user, "humanitarian.read", request)
    rows = (await db.execute(select(User.username, LessonAttempt.lesson, func.max(LessonAttempt.percent), func.count())
                             .join(User, User.id == LessonAttempt.user_id).group_by(User.username, LessonAttempt.lesson).order_by(User.username))).all()
    return [{"user": u, "lesson": k, "best": b, "attempts": n} for u, k, b, n in rows]


# ---- learning: exercises --------------------------------------------------------------------------------------------------
@router.get("/humanitarian/templates")
async def templates(user: User = Depends(current_user)):
    return [hum.template_public(k) for k in hum.TEMPLATES]


@router.post("/humanitarian/templates/{key}/scenario", status_code=201)
async def template_scenario(key: str, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """A draft Phase 2 scenario for this template (objectives = the simulator's), to approve and assign as usual."""
    a = await need(db, user, "scenarios.manage", request)
    if key not in hum.TEMPLATES:
        raise HTTPException(404, "Template not found.")
    t = hum.TEMPLATES[key]
    code = "HUM-" + "".join(w[0] for w in key.split("_")).upper()
    n = (await db.execute(select(func.count()).where(Scenario.code.like(code + "%")))).scalar_one()
    s = Scenario(code=code + (f"-{n + 1}" if n else ""), title=t["title"] + " (humanitarian exercise)", description=t["brief"], environment=t["environment"],
                 duration_min=hum.STEPS * 10, difficulty=3, personnel=1, activities=[], objectives=hum.OBJECTIVES, pass_mark=60,
                 safety=["Fictional exercise: no real places, people or organisations."], resources={"water_l": t["stock"]["water"], "rations": t["stock"]["rations"], "trucks": t["trucks"]},
                 events=[{"at_min": (i["step"] - 1) * 10, "type": "dilemma" if "dilemma" in i else "inject", "text": i.get("text") or i["dilemma"]["question"]} for i in t["injects"]],
                 created_by=user.id, department_id=user.department_id, status="draft")
    db.add(s)
    await db.flush()
    audit.record(db, "scenario.created", actor=user, entity="scenario", entity_id=s.id, after=dump(s), department_id=s.department_id,
                 summary=f"Scenario {s.code} created from humanitarian template {key}", ip=a.ip)
    await db.commit()
    return dump(s)


class ExerciseIn(BaseModel):
    template: str
    seed: int = Field(default=1, ge=0, le=2**31 - 1)
    scenario_id: int | None = None


def _ex_out(x: HumanitarianExercise) -> dict:
    return {"id": x.id, "template": x.template, "title": hum.TEMPLATES[x.template]["title"], "seed": x.seed, "status": x.status, "percent": x.percent,
            "run_id": x.run_id, "scenario_id": x.scenario_id, "started_at": dump(x)["started_at"], "finished_at": dump(x)["finished_at"],
            "view": hum.view(x.state), "log": x.state["log"], "result": x.result}


@router.post("/humanitarian/exercises", status_code=201)
async def start_exercise(body: ExerciseIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if body.template not in hum.TEMPLATES:
        raise HTTPException(404, "Template not found.")
    t = (await db.execute(select(Trainee).where(Trainee.user_id == user.id))).scalar_one_or_none()
    if body.scenario_id is not None:
        s = await db.get(Scenario, body.scenario_id)
        if s is None or s.status != "approved":
            raise HTTPException(409, "Only an approved scenario can be linked.")
        if {o["key"] for o in s.objectives} - {o["key"] for o in hum.OBJECTIVES}:
            raise HTTPException(409, "The scenario's objectives are not the exercise's objectives (create it from the template).")
        if t is None:
            raise HTTPException(409, "Only an account linked to a trainee can do an assessed exercise.")
    x = HumanitarianExercise(template=body.template, seed=body.seed, user_id=user.id, trainee_id=t.id if t else None, scenario_id=body.scenario_id,
                             state=hum.start(hum.new_state(body.template, body.seed)))
    db.add(x)
    await db.flush()
    audit.record(db, "humanitarian_exercise.started", actor=user, entity="humanitarian_exercise", entity_id=x.id,
                 summary=f"Humanitarian exercise {body.template} (seed {body.seed}) started", ip="")
    await db.commit()
    return _ex_out(x)


async def _own_ex(db, user, xid, request=None, write=False) -> HumanitarianExercise:
    x = await db.get(HumanitarianExercise, xid)
    if x is None:
        raise HTTPException(404, "Exercise not found.")
    if x.user_id != user.id:
        if write:
            raise HTTPException(403, "Only the person doing the exercise can play it.")
        perms = await grants(db, user)
        if "humanitarian.read" not in perms and "results.read_all" not in perms:
            raise HTTPException(403, "You do not have permission to see this exercise.")
    return x


@router.get("/humanitarian/exercises")
async def list_exercises(all: bool = False, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    q = select(HumanitarianExercise, User.username).join(User, User.id == HumanitarianExercise.user_id).order_by(HumanitarianExercise.id.desc()).limit(200)
    perms = await grants(db, user)
    if not (all and ("humanitarian.read" in perms or "results.read_all" in perms)):
        q = q.where(HumanitarianExercise.user_id == user.id)
    return [{"id": x.id, "user": u, "template": x.template, "title": hum.TEMPLATES[x.template]["title"], "seed": x.seed, "status": x.status,
             "step": x.state["step"], "percent": x.percent, "run_id": x.run_id} for x, u in (await db.execute(q)).all()]


@router.get("/humanitarian/exercises/{xid}")
async def get_exercise(xid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return _ex_out(await _own_ex(db, user, xid))


class StepIn(BaseModel):
    allocations: dict[str, dict[str, float]] = Field(default_factory=dict)
    message: str = Field(default="", max_length=1000)
    choice: int | None = None


@router.post("/humanitarian/exercises/{xid}/step")
async def play_step(xid: int, body: StepIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    x = await _own_ex(db, user, xid, write=True)
    if x.status != "active":
        raise HTTPException(409, "The exercise is finished.")
    state = dict(x.state)
    state = {**state, "stock": dict(state["stock"]), "sites": [dict(s) for s in state["sites"]], "log": list(state["log"]), "choices": dict(state["choices"])}
    try:
        entry = hum.step(state, body.allocations, body.message, body.choice)
    except ValueError as e:
        raise HTTPException(422, str(e))
    x.state = state
    if state["done"]:
        await _finish(db, x, user)
    await db.commit()
    return {"entry": entry, **_ex_out(x)}


async def _finish(db, x: HumanitarianExercise, user: User):
    r = hum.evaluate(x.state)
    crit = objectives_to_criteria(hum.OBJECTIVES)
    sc = score(crit, 60, outcomes=r["outcomes"])
    r["score"] = {"percent": sc["percent"], "result": sc["result"], "breakdown": sc["breakdown"], "reasons": sc["reasons"]}
    x.result, x.percent, x.status, x.finished_at = r, sc["percent"], "finished", now()
    if x.scenario_id and x.trainee_id:
        s = await db.get(Scenario, x.scenario_id)
        try:
            ssc = score(objectives_to_criteria(s.objectives), s.pass_mark, outcomes=r["outcomes"])
        except (NotAssessed, ValueError):
            ssc = None
        if ssc:
            run = ScenarioRun(scenario_id=s.id, trainee_id=x.trainee_id, seed=x.seed, source="simulation", recorded_by=None, started_at=x.started_at, ended_at=x.finished_at,
                              outcomes=r["outcomes"], safety_breaches=0, events=[{"type": "step", "step": e["step"], "loads": e["loads"]} for e in x.state["log"]],
                              breakdown=ssc["breakdown"] + [{"reasons": ssc["reasons"]}], percent=ssc["percent"], result=ssc["result"], status="submitted")
            db.add(run)
            await db.flush()
            x.run_id = run.id
            audit.record(db, "scenario_run.recorded", actor=user, entity="scenario_run", entity_id=run.id, after=dump(run), department_id=s.department_id,
                         summary=f"{s.code}: humanitarian exercise {ssc['percent']:g}% ({ssc['result']}), awaiting review", ip="")
    audit.record(db, "humanitarian_exercise.finished", actor=user, entity="humanitarian_exercise", entity_id=x.id,
                 summary=f"Humanitarian exercise {x.template} finished: {sc['percent']:g}% ({sc['result']})", ip="")


@router.get("/humanitarian/exercises/{xid}/report")
async def exercise_report(xid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """After-action report: objectives with explanations, what went well, what to improve, the step log."""
    x = await _own_ex(db, user, xid)
    if x.status != "finished":
        raise HTTPException(409, "The after-action report is available when the exercise is finished.")
    t = hum.TEMPLATES[x.template]
    return {"exercise": {"id": x.id, "title": t["title"], "seed": x.seed, "brief": t["brief"]}, "score": x.result["score"], "outcomes": x.result["outcomes"],
            "why": x.result["why"], "went_well": x.result["went_well"], "to_improve": x.result["to_improve"], "stock_left": x.result["stock_left"],
            "steps": x.state["log"], "choices": x.state["choices"], "run_id": x.run_id}
