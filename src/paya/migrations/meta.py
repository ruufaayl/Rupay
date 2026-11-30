"""What the migrations describe: every table Rupay owns, across the four schemas."""
from paya import models  # noqa: F401  (register tables)
from paya.chain import ChainBase
from paya.db import Base
from paya.rail import RailBase
from paya.registry import RegistryBase

TARGET = [Base.metadata, RailBase.metadata, RegistryBase.metadata, ChainBase.metadata]
SCHEMAS = {None, "public", "rail", "registry", "chain"}


def _owned_tables():
    return {(t.schema, t.name) for md in TARGET for t in md.sorted_tables} | {(None, "alembic_version")}


def include_name(name, type_, parent_names):
    """Compare only what Rupay owns. A table some other tool created in the same database (for example a
    `schema_migrations` table) is not Rupay's schema and must not stop the API from starting."""
    if type_ == "schema":
        return name in SCHEMAS
    if type_ == "table":
        schema = parent_names.get("schema_name")
        schema = None if schema in (None, "public") else schema
        return (schema, name) in _owned_tables()
    return True
