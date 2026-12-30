import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import UUID

from app.db.database import Base


class MenuItemImage(Base):
    """Stores ordered S3 image references for a menu item (first-uploaded is cover)."""

    __tablename__ = "vgf_menu_item_images"

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    menu_item_id = Column(
        UUID(as_uuid=True),
        ForeignKey("vgf_menu_items.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    restaurant_id = Column(
        UUID(as_uuid=True),
        ForeignKey("vgf_restaurants.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    object_key = Column(
        Text,
        nullable=False,
        index=True,
    )
    display_order = Column(
        Integer,
        nullable=False,
        default=0,
    )
    is_primary = Column(
        Boolean,
        nullable=False,
        default=False,
    )
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
        nullable=False,
    )
