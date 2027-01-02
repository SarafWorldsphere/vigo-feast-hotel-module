import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import UUID

from app.db.database import Base


class WebPushSubscription(Base):
    """Stores active Web Push browser subscriptions for customers and restaurants."""

    __tablename__ = "web_push_subscriptions"
    __table_args__ = (
        CheckConstraint("role IN ('CUSTOMER', 'RESTAURANT')", name="chk_wps_role"),
    )

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    role = Column(String(20), nullable=False)
    customer_id = Column(
        BigInteger,
        ForeignKey("vgf_customers.customer_id", ondelete="CASCADE"),
        nullable=True,
    )
    owner_id = Column(
        UUID(as_uuid=True),
        ForeignKey("vgf_restaurant_owners.id", ondelete="CASCADE"),
        nullable=True,
    )
    restaurant_id = Column(
        UUID(as_uuid=True),
        ForeignKey("vgf_restaurants.id", ondelete="CASCADE"),
        nullable=True,
    )
    endpoint = Column(Text, nullable=False, unique=True)
    p256dh = Column(Text, nullable=False)
    auth = Column(Text, nullable=False)
    device_info = Column(String(255), nullable=True)
    browser_info = Column(String(255), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    failure_count = Column(Integer, nullable=False, default=0)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    last_used_at = Column(DateTime(timezone=True), nullable=True)


class WebPushPreference(Base):
    """Stores per-user Web Push category opt-in flags."""

    __tablename__ = "web_push_preferences"
    __table_args__ = (
        CheckConstraint("role IN ('CUSTOMER', 'RESTAURANT')", name="chk_wpp_role"),
    )

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    role = Column(String(20), nullable=False)
    customer_id = Column(
        BigInteger,
        ForeignKey("vgf_customers.customer_id", ondelete="CASCADE"),
        nullable=True,
    )
    owner_id = Column(
        UUID(as_uuid=True),
        ForeignKey("vgf_restaurant_owners.id", ondelete="CASCADE"),
        nullable=True,
    )
    order_updates = Column(Boolean, nullable=False, default=True)
    delivery_updates = Column(Boolean, nullable=False, default=True)
    promotional_offers = Column(Boolean, nullable=False, default=True)
    operational_alerts = Column(Boolean, nullable=False, default=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class WebPushCampaign(Base):
    """Tracks promotional or scheduled Web Push campaigns."""

    __tablename__ = "web_push_campaigns"

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    campaign_code = Column(String(100), nullable=False, unique=True)
    campaign_type = Column(String(40), nullable=False)
    offer_id = Column(
        BigInteger,
        ForeignKey("vgf_offers.offer_id", ondelete="SET NULL"),
        nullable=True,
    )
    title = Column(String(150), nullable=False)
    body = Column(Text, nullable=False)
    target_url = Column(String(500), nullable=False, default="/offers")
    target_role = Column(String(20), nullable=False, default="CUSTOMER")
    status = Column(String(20), nullable=False, default="DRAFT")
    scheduled_at = Column(DateTime(timezone=True), nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    total_targets = Column(Integer, nullable=False, default=0)
    sent_count = Column(Integer, nullable=False, default=0)
    failed_count = Column(Integer, nullable=False, default=0)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class WebPushDeliveryLog(Base):
    """Stores idempotent Web Push delivery audit records."""

    __tablename__ = "web_push_delivery_logs"

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )
    dedup_key = Column(String(220), nullable=False, unique=True)
    subscription_id = Column(
        UUID(as_uuid=True),
        ForeignKey("web_push_subscriptions.id", ondelete="SET NULL"),
        nullable=True,
    )
    campaign_id = Column(
        UUID(as_uuid=True),
        ForeignKey("web_push_campaigns.id", ondelete="CASCADE"),
        nullable=True,
    )
    event_name = Column(String(60), nullable=False)
    role = Column(String(20), nullable=False)
    status = Column(String(20), nullable=False)
    http_status = Column(Integer, nullable=True)
    error_message = Column(String(300), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
