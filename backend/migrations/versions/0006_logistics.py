"""Equipment, assets and logistics (expansion Phase 8): warehouses and storage locations, stock items, levels and
movements, suppliers, requisitions, purchase orders and deliveries, generic vehicles with fuel records and trips,
maintenance plans, repair requests, service records and asset assignments.
Equipment items gain category, condition and storage_id by plain ADD COLUMN (no table rebuild; the API checks the
storage location exists). New permissions are granted to the built-in roles; the logistics officer's description
is updated.

Revision ID: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

TS = sa.DateTime(timezone=True)

# Copies (migrations must not change when the code does); tests check base + every migration == the code.
NEW_PERMISSIONS = ["logistics.read", "logistics.manage", "logistics.approve", "maintenance.manage"]
GRANTS = {"admin": NEW_PERMISSIONS,
          "logistics_officer": NEW_PERMISSIONS + ["personnel.read"],
          "engineer": ["logistics.read", "maintenance.manage"],
          "instructor": ["logistics.read"],
          "auditor": ["logistics.read"]}
DESCRIPTIONS = {"logistics_officer": "Equipment, stock, procurement, maintenance and vehicles."}
OLD_DESCRIPTIONS = {"logistics_officer": "Equipment and supply records. Logistics workflows arrive in a later phase."}
TABLES = ("asset_assignments", "service_records", "repair_requests", "maintenance_plans", "vehicle_trips", "fuel_records", "vehicles",
          "deliveries", "purchase_orders", "requisitions", "suppliers", "stock_movements", "stock_levels", "stock_items",
          "storage_locations", "warehouses")


def _id():
    return sa.Column("id", sa.Integer, primary_key=True)


def _fk(name, table, ondelete="SET NULL", nullable=True, **kw):
    return sa.Column(name, sa.Integer, sa.ForeignKey(f"{table}.id", ondelete=ondelete), nullable=nullable, **kw)


def _dept():
    return _fk("department_id", "departments")


def _idx(table, *cols):
    for c in cols:
        op.create_index(f"ix_{table}_{c}", table, [c])


def upgrade():
    op.create_table("warehouses", _id(),
                    sa.Column("code", sa.String(20), nullable=False, unique=True),
                    sa.Column("name", sa.String(80), nullable=False),
                    sa.Column("location", sa.String(120), nullable=False),
                    _dept(), sa.Column("active", sa.Boolean, nullable=False))
    _idx("warehouses", "department_id")
    op.create_table("storage_locations", _id(),
                    _fk("warehouse_id", "warehouses", "CASCADE", False),
                    sa.Column("code", sa.String(20), nullable=False),
                    sa.Column("description", sa.String(120), nullable=False),
                    sa.Column("active", sa.Boolean, nullable=False),
                    sa.UniqueConstraint("warehouse_id", "code", name="uq_storage_location"))
    _idx("storage_locations", "warehouse_id")
    op.create_table("stock_items", _id(),
                    sa.Column("sku", sa.String(30), nullable=False, unique=True),
                    sa.Column("name", sa.String(120), nullable=False),
                    sa.Column("category", sa.String(20), nullable=False),
                    sa.Column("unit", sa.String(12), nullable=False),
                    sa.Column("consumable", sa.Boolean, nullable=False),
                    sa.Column("min_level", sa.Float, nullable=False),
                    sa.Column("reorder_qty", sa.Float, nullable=False),
                    sa.Column("unit_cost", sa.Float, nullable=False),
                    sa.Column("lead_days", sa.Integer, nullable=False),
                    _dept(), sa.Column("active", sa.Boolean, nullable=False))
    _idx("stock_items", "department_id")
    op.create_table("stock_levels", _id(),
                    _fk("item_id", "stock_items", "CASCADE", False),
                    _fk("location_id", "storage_locations", "CASCADE", False),
                    sa.Column("quantity", sa.Float, nullable=False),
                    sa.UniqueConstraint("item_id", "location_id", name="uq_stock_level"))
    _idx("stock_levels", "item_id", "location_id")
    op.create_table("stock_movements", _id(),
                    sa.Column("kind", sa.String(10), nullable=False),
                    _fk("item_id", "stock_items", "RESTRICT", False),
                    _fk("from_location_id", "storage_locations", "RESTRICT"),
                    _fk("to_location_id", "storage_locations", "RESTRICT"),
                    sa.Column("quantity", sa.Float, nullable=False),
                    _fk("personnel_id", "personnel"),
                    sa.Column("delivery_id", sa.Integer),
                    sa.Column("reference", sa.String(60), nullable=False),
                    sa.Column("reason", sa.String(300), nullable=False),
                    sa.Column("status", sa.String(10), nullable=False),
                    _fk("requested_by", "users"), _fk("approved_by", "users"),
                    sa.Column("decided_at", TS),
                    sa.Column("created_at", TS, nullable=False))
    _idx("stock_movements", "item_id", "created_at")
    op.create_table("suppliers", _id(),
                    sa.Column("name", sa.String(80), nullable=False, unique=True),
                    sa.Column("category", sa.String(40), nullable=False),
                    sa.Column("contact", sa.String(120), nullable=False),
                    sa.Column("lead_days", sa.Integer, nullable=False),
                    sa.Column("active", sa.Boolean, nullable=False))
    op.create_table("requisitions", _id(),
                    _fk("item_id", "stock_items", "RESTRICT", False),
                    sa.Column("quantity", sa.Float, nullable=False),
                    sa.Column("needed_by", sa.Date),
                    sa.Column("justification", sa.String(300), nullable=False),
                    _dept(),
                    sa.Column("status", sa.String(10), nullable=False),
                    _fk("requested_by", "users"), _fk("decided_by", "users"),
                    sa.Column("decided_at", TS),
                    sa.Column("decision_note", sa.String(300), nullable=False),
                    sa.Column("created_at", TS, nullable=False))
    _idx("requisitions", "item_id", "department_id")
    op.create_table("purchase_orders", _id(),
                    sa.Column("number", sa.String(20), nullable=False, unique=True),
                    _fk("requisition_id", "requisitions", "RESTRICT", False),
                    _fk("supplier_id", "suppliers", "RESTRICT", False),
                    sa.Column("quantity", sa.Float, nullable=False),
                    sa.Column("unit_cost", sa.Float, nullable=False),
                    sa.Column("expected_on", sa.Date),
                    sa.Column("status", sa.String(12), nullable=False),
                    _fk("created_by", "users"),
                    sa.Column("created_at", TS, nullable=False))
    _idx("purchase_orders", "requisition_id")
    op.create_table("deliveries", _id(),
                    _fk("order_id", "purchase_orders", "RESTRICT", False),
                    sa.Column("quantity", sa.Float, nullable=False),
                    _fk("location_id", "storage_locations", "RESTRICT", False),
                    sa.Column("note", sa.String(200), nullable=False),
                    _fk("received_by", "users"),
                    sa.Column("received_at", TS, nullable=False),
                    _dept())
    _idx("deliveries", "order_id", "department_id")
    op.create_table("vehicles", _id(),
                    sa.Column("reg_no", sa.String(20), nullable=False, unique=True),
                    sa.Column("category", sa.String(20), nullable=False),
                    sa.Column("description", sa.String(120), nullable=False),
                    sa.Column("energy", sa.String(10), nullable=False),
                    sa.Column("status", sa.String(15), nullable=False),
                    sa.Column("odometer_km", sa.Float, nullable=False),
                    sa.Column("seats", sa.Integer, nullable=False),
                    _dept())
    _idx("vehicles", "department_id")
    op.create_table("fuel_records", _id(),
                    _fk("vehicle_id", "vehicles", "CASCADE", False),
                    sa.Column("day", sa.Date, nullable=False),
                    sa.Column("amount", sa.Float, nullable=False),
                    sa.Column("odometer_km", sa.Float, nullable=False),
                    sa.Column("cost", sa.Float, nullable=False),
                    _fk("recorded_by", "users"))
    _idx("fuel_records", "vehicle_id")
    op.create_table("vehicle_trips", _id(),
                    _fk("vehicle_id", "vehicles", "CASCADE", False),
                    _fk("driver_id", "personnel"),
                    sa.Column("purpose", sa.String(120), nullable=False),
                    sa.Column("origin", sa.String(30), nullable=False),
                    sa.Column("destination", sa.String(30), nullable=False),
                    sa.Column("starts_at", TS, nullable=False),
                    sa.Column("ends_at", TS, nullable=False),
                    sa.Column("status", sa.String(10), nullable=False),
                    sa.Column("distance_km", sa.Float, nullable=False),
                    _fk("created_by", "users"))
    _idx("vehicle_trips", "vehicle_id", "starts_at")
    op.create_table("maintenance_plans", _id(),
                    _fk("equipment_id", "equipment_items", "CASCADE"),
                    _fk("vehicle_id", "vehicles", "CASCADE"),
                    sa.Column("task", sa.String(120), nullable=False),
                    sa.Column("interval_days", sa.Integer, nullable=False),
                    sa.Column("next_due", sa.Date, nullable=False),
                    sa.Column("last_done", sa.Date),
                    sa.Column("active", sa.Boolean, nullable=False),
                    _dept())
    _idx("maintenance_plans", "equipment_id", "vehicle_id", "department_id")
    op.create_table("repair_requests", _id(),
                    _fk("equipment_id", "equipment_items", "CASCADE"),
                    _fk("vehicle_id", "vehicles", "CASCADE"),
                    sa.Column("description", sa.String(300), nullable=False),
                    sa.Column("priority", sa.String(8), nullable=False),
                    sa.Column("out_of_service", sa.Boolean, nullable=False),
                    sa.Column("status", sa.String(12), nullable=False),
                    sa.Column("cost", sa.Float, nullable=False),
                    _fk("assigned_to", "users"), _fk("requested_by", "users"),
                    sa.Column("created_at", TS, nullable=False),
                    sa.Column("closed_at", TS),
                    sa.Column("resolution", sa.String(300), nullable=False),
                    _dept())
    _idx("repair_requests", "equipment_id", "vehicle_id", "department_id")
    op.create_table("service_records", _id(),
                    _fk("equipment_id", "equipment_items", "CASCADE"),
                    _fk("vehicle_id", "vehicles", "CASCADE"),
                    sa.Column("kind", sa.String(10), nullable=False),
                    sa.Column("description", sa.String(300), nullable=False),
                    sa.Column("cost", sa.Float, nullable=False),
                    sa.Column("plan_id", sa.Integer),
                    sa.Column("repair_id", sa.Integer),
                    sa.Column("done_on", sa.Date, nullable=False),
                    _fk("by_id", "users"),
                    _dept())
    _idx("service_records", "equipment_id", "vehicle_id", "department_id")
    op.create_table("asset_assignments", _id(),
                    _fk("equipment_id", "equipment_items", "CASCADE", False),
                    _fk("personnel_id", "personnel", "CASCADE", False),
                    sa.Column("issued_at", TS, nullable=False),
                    sa.Column("returned_at", TS),
                    sa.Column("note", sa.String(200), nullable=False),
                    _fk("issued_by", "users"))
    _idx("asset_assignments", "equipment_id", "personnel_id")
    # plain ADD COLUMN on the Phase 1 equipment table (no rebuild); existing rows get the defaults
    op.add_column("equipment_items", sa.Column("category", sa.String(20), nullable=False, server_default="training_aid"))
    op.add_column("equipment_items", sa.Column("condition", sa.String(10), nullable=False, server_default="good"))
    op.add_column("equipment_items", sa.Column("storage_id", sa.Integer))

    perms = sa.table("role_permissions", sa.column("role_key", sa.String), sa.column("permission", sa.String),
                     sa.column("scope", sa.String))
    roles = {r for (r,) in op.get_bind().execute(sa.text("SELECT key FROM roles WHERE builtin = 1"))}
    op.bulk_insert(perms, [{"role_key": r, "permission": p, "scope": "all"} for r, ps in GRANTS.items() if r in roles for p in ps])
    for k, d in DESCRIPTIONS.items():
        op.execute(sa.text("UPDATE roles SET description = :d WHERE key = :k AND builtin = 1").bindparams(d=d, k=k))


def downgrade():
    for k, d in OLD_DESCRIPTIONS.items():
        op.execute(sa.text("UPDATE roles SET description = :d WHERE key = :k AND builtin = 1").bindparams(d=d, k=k))
    op.execute("DELETE FROM role_permissions WHERE permission IN (%s)" % ",".join(f"'{p}'" for p in NEW_PERMISSIONS))
    op.execute("DELETE FROM role_permissions WHERE role_key = 'logistics_officer' AND permission = 'personnel.read'")
    with op.batch_alter_table("equipment_items") as b:
        b.drop_column("storage_id")
        b.drop_column("condition")
        b.drop_column("category")
    for t in TABLES:
        op.drop_table(t)
