"""Equipment, assets and logistics (expansion Phase 8).

Assets are the Phase 1 equipment items (inventory number = asset identifier), which gain a category, a condition
and a storage location (columns added by migration 0006); assignment to people is kept as a history.

  warehouses, storage_locations      where stock is kept
  stock_items                        catalogue of consumable and non-consumable stock with minimum levels
  stock_levels                       quantity per item and location: changed only by posted stock movements
  stock_movements                    receipts, issues, transfers, returns and adjustments; never edited or deleted;
                                     important adjustments wait for approval by someone other than the requester
  suppliers, requisitions,           procurement: requisition -> approval -> purchase order -> deliveries (each
  purchase_orders, deliveries        delivery posts a receipt)
  maintenance_plans, repair_requests schedules and repairs for equipment or vehicles, with costs
  vehicles, fuel_records,            generic vehicles, fuel or energy, driver assignments and trips (no double
  vehicle_trips                      booking of a vehicle or a driver); trip positions are simulated along a line
  asset_assignments                  who holds an equipment item, from when until when
  service_records                    service history (planned maintenance done, repairs) with costs
"""
from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.session import Base
from app.models import foundation, personnel, platform  # noqa: F401  (departments, personnel, equipment)

now = lambda: datetime.now(timezone.utc)  # noqa: E731
TS = DateTime(timezone=True)


def _fk(table, ondelete="SET NULL", **kw):
    return mapped_column(ForeignKey(f"{table}.id", ondelete=ondelete), **kw)


class Warehouse(Base):
    __tablename__ = "warehouses"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    location: Mapped[str] = mapped_column(String(120), default="")
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    site: Mapped[str | None] = mapped_column(String(30), default=None)   # Phase 13: a point of the site map (0011)


class StorageLocation(Base):
    __tablename__ = "storage_locations"
    __table_args__ = (UniqueConstraint("warehouse_id", "code", name="uq_storage_location"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    warehouse_id: Mapped[int] = _fk("warehouses", "CASCADE", index=True)
    code: Mapped[str] = mapped_column(String(20))           # e.g. A-01 (aisle and shelf)
    description: Mapped[str] = mapped_column(String(120), default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class StockItem(Base):
    __tablename__ = "stock_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    sku: Mapped[str] = mapped_column(String(30), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(20))      # rations | water | medical | fuel | spares | stationery | clothing | tools | training_aids | hygiene | shelter | other
    unit: Mapped[str] = mapped_column(String(12), default="each")
    consumable: Mapped[bool] = mapped_column(Boolean, default=True)
    min_level: Mapped[float] = mapped_column(Float, default=0)
    reorder_qty: Mapped[float] = mapped_column(Float, default=0)
    unit_cost: Mapped[float] = mapped_column(Float, default=0)
    lead_days: Mapped[int] = mapped_column(Integer, default=14)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class StockLevel(Base):
    __tablename__ = "stock_levels"
    __table_args__ = (UniqueConstraint("item_id", "location_id", name="uq_stock_level"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = _fk("stock_items", "CASCADE", index=True)
    location_id: Mapped[int] = _fk("storage_locations", "CASCADE", index=True)
    quantity: Mapped[float] = mapped_column(Float, default=0)


class StockMovement(Base):
    __tablename__ = "stock_movements"
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(10))           # receipt | issue | transfer | return | adjustment
    item_id: Mapped[int] = _fk("stock_items", "RESTRICT", index=True)
    from_location_id: Mapped[int | None] = _fk("storage_locations", "RESTRICT", default=None)
    to_location_id: Mapped[int | None] = _fk("storage_locations", "RESTRICT", default=None)
    quantity: Mapped[float] = mapped_column(Float)          # always positive; adjustments: signed
    personnel_id: Mapped[int | None] = _fk("personnel", default=None)    # issued to / returned by
    delivery_id: Mapped[int | None] = mapped_column(Integer, default=None)
    reference: Mapped[str] = mapped_column(String(60), default="")
    reason: Mapped[str] = mapped_column(String(300), default="")
    status: Mapped[str] = mapped_column(String(10), default="posted")    # posted | pending | rejected
    requested_by: Mapped[int | None] = _fk("users", default=None)
    approved_by: Mapped[int | None] = _fk("users", default=None)
    decided_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now, index=True)


class Supplier(Base):
    __tablename__ = "suppliers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)          # fictional suppliers only
    category: Mapped[str] = mapped_column(String(40), default="")
    contact: Mapped[str] = mapped_column(String(120), default="")
    lead_days: Mapped[int] = mapped_column(Integer, default=14)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Requisition(Base):
    __tablename__ = "requisitions"
    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = _fk("stock_items", "RESTRICT", index=True)
    quantity: Mapped[float] = mapped_column(Float)
    needed_by: Mapped[date | None] = mapped_column(Date, default=None)
    justification: Mapped[str] = mapped_column(String(300), default="")
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)
    status: Mapped[str] = mapped_column(String(10), default="draft")  # draft | submitted | approved | rejected | ordered | closed
    requested_by: Mapped[int | None] = _fk("users", default=None)
    decided_by: Mapped[int | None] = _fk("users", default=None)
    decided_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    decision_note: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(TS, default=now)


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"
    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[str] = mapped_column(String(20), unique=True)
    requisition_id: Mapped[int] = _fk("requisitions", "RESTRICT", index=True)
    supplier_id: Mapped[int] = _fk("suppliers", "RESTRICT")
    quantity: Mapped[float] = mapped_column(Float)
    unit_cost: Mapped[float] = mapped_column(Float, default=0)
    expected_on: Mapped[date | None] = mapped_column(Date, default=None)
    status: Mapped[str] = mapped_column(String(12), default="ordered")   # ordered | part_delivered | delivered | cancelled
    created_by: Mapped[int | None] = _fk("users", default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)


class Delivery(Base):
    __tablename__ = "deliveries"
    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = _fk("purchase_orders", "RESTRICT", index=True)
    quantity: Mapped[float] = mapped_column(Float)
    location_id: Mapped[int] = _fk("storage_locations", "RESTRICT")
    note: Mapped[str] = mapped_column(String(200), default="")
    received_by: Mapped[int | None] = _fk("users", default=None)
    received_at: Mapped[datetime] = mapped_column(TS, default=now)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)   # copied from the requisition


class Vehicle(Base):
    __tablename__ = "vehicles"
    id: Mapped[int] = mapped_column(primary_key=True)
    reg_no: Mapped[str] = mapped_column(String(20), unique=True)       # fictional registration
    category: Mapped[str] = mapped_column(String(20))       # light | utility | truck | bus | ambulance | water_tanker | other
    description: Mapped[str] = mapped_column(String(120), default="")
    energy: Mapped[str] = mapped_column(String(10), default="diesel")   # diesel | petrol | electric
    status: Mapped[str] = mapped_column(String(15), default="available")   # available | maintenance | out_of_service
    odometer_km: Mapped[float] = mapped_column(Float, default=0)
    seats: Mapped[int] = mapped_column(Integer, default=2)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class FuelRecord(Base):
    __tablename__ = "fuel_records"
    id: Mapped[int] = mapped_column(primary_key=True)
    vehicle_id: Mapped[int] = _fk("vehicles", "CASCADE", index=True)
    day: Mapped[date] = mapped_column(Date)
    amount: Mapped[float] = mapped_column(Float)            # litres, or kWh for electric vehicles
    odometer_km: Mapped[float] = mapped_column(Float)
    cost: Mapped[float] = mapped_column(Float, default=0)
    recorded_by: Mapped[int | None] = _fk("users", default=None)


class VehicleTrip(Base):
    __tablename__ = "vehicle_trips"
    id: Mapped[int] = mapped_column(primary_key=True)
    vehicle_id: Mapped[int] = _fk("vehicles", "CASCADE", index=True)
    driver_id: Mapped[int | None] = _fk("personnel", default=None)
    purpose: Mapped[str] = mapped_column(String(120))
    origin: Mapped[str] = mapped_column(String(30))          # a site point (see api/logistics.py SITE)
    destination: Mapped[str] = mapped_column(String(30))
    starts_at: Mapped[datetime] = mapped_column(TS, index=True)
    ends_at: Mapped[datetime] = mapped_column(TS)
    status: Mapped[str] = mapped_column(String(10), default="planned")   # planned | done | cancelled
    distance_km: Mapped[float] = mapped_column(Float, default=0)
    created_by: Mapped[int | None] = _fk("users", default=None)


class MaintenancePlan(Base):
    __tablename__ = "maintenance_plans"
    id: Mapped[int] = mapped_column(primary_key=True)
    equipment_id: Mapped[int | None] = _fk("equipment_items", "CASCADE", default=None, index=True)
    vehicle_id: Mapped[int | None] = _fk("vehicles", "CASCADE", default=None, index=True)
    task: Mapped[str] = mapped_column(String(120))
    interval_days: Mapped[int] = mapped_column(Integer)
    next_due: Mapped[date] = mapped_column(Date)
    last_done: Mapped[date | None] = mapped_column(Date, default=None)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)   # copied from the asset


class RepairRequest(Base):
    __tablename__ = "repair_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    equipment_id: Mapped[int | None] = _fk("equipment_items", "CASCADE", default=None, index=True)
    vehicle_id: Mapped[int | None] = _fk("vehicles", "CASCADE", default=None, index=True)
    description: Mapped[str] = mapped_column(String(300))
    priority: Mapped[str] = mapped_column(String(8), default="normal")    # low | normal | high
    out_of_service: Mapped[bool] = mapped_column(Boolean, default=False)  # the asset cannot be used until repaired
    status: Mapped[str] = mapped_column(String(12), default="open")       # open | in_progress | done | cancelled
    cost: Mapped[float] = mapped_column(Float, default=0)
    assigned_to: Mapped[int | None] = _fk("users", default=None)
    requested_by: Mapped[int | None] = _fk("users", default=None)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)
    closed_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    resolution: Mapped[str] = mapped_column(String(300), default="")
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)   # copied from the asset


class ServiceRecord(Base):
    """Service history of equipment and vehicles: planned maintenance done, repairs completed (with cost)."""
    __tablename__ = "service_records"
    id: Mapped[int] = mapped_column(primary_key=True)
    equipment_id: Mapped[int | None] = _fk("equipment_items", "CASCADE", default=None, index=True)
    vehicle_id: Mapped[int | None] = _fk("vehicles", "CASCADE", default=None, index=True)
    kind: Mapped[str] = mapped_column(String(10))           # planned | repair
    description: Mapped[str] = mapped_column(String(300))
    cost: Mapped[float] = mapped_column(Float, default=0)
    plan_id: Mapped[int | None] = mapped_column(Integer, default=None)
    repair_id: Mapped[int | None] = mapped_column(Integer, default=None)
    done_on: Mapped[date] = mapped_column(Date)
    by_id: Mapped[int | None] = _fk("users", default=None)
    department_id: Mapped[int | None] = _fk("departments", default=None, index=True)


class AssetAssignment(Base):
    __tablename__ = "asset_assignments"
    id: Mapped[int] = mapped_column(primary_key=True)
    equipment_id: Mapped[int] = _fk("equipment_items", "CASCADE", index=True)
    personnel_id: Mapped[int] = _fk("personnel", "CASCADE", index=True)
    issued_at: Mapped[datetime] = mapped_column(TS, default=now)
    returned_at: Mapped[datetime | None] = mapped_column(TS, default=None)
    note: Mapped[str] = mapped_column(String(200), default="")
    issued_by: Mapped[int | None] = _fk("users", default=None)
