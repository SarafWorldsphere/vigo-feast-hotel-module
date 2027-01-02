from datetime import datetime
from typing import Any, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field


class VapidPublicKeyResponse(BaseModel):
    public_key: str


class PushSubscriptionKeys(BaseModel):
    p256dh: str = Field(..., min_length=1, max_length=512)
    auth: str = Field(..., min_length=1, max_length=512)


class PushSubscribeRequest(BaseModel):
    endpoint: str = Field(..., min_length=10, max_length=2048)
    keys: PushSubscriptionKeys
    device_info: Optional[str] = Field(None, max_length=255)
    browser_info: Optional[str] = Field(None, max_length=255)


class PushSubscribeResponse(BaseModel):
    subscription_id: UUID
    is_active: bool
    message: str


class PushUnsubscribeRequest(BaseModel):
    endpoint: Optional[str] = Field(None, min_length=10, max_length=2048)
    subscription_id: Optional[UUID] = None


class PushUnsubscribeResponse(BaseModel):
    deactivated_count: int
    message: str


class PushSubscriptionItem(BaseModel):
    id: UUID
    device_info: Optional[str] = None
    browser_info: Optional[str] = None
    is_active: bool
    last_used_at: Optional[datetime] = None
    created_at: datetime


class PushSubscriptionStatusResponse(BaseModel):
    subscribed: bool
    active_count: int
    endpoint_active: Optional[bool] = None
    subscriptions: list[PushSubscriptionItem] = Field(default_factory=list)


class PushPreferencesResponse(BaseModel):
    order_updates: bool
    delivery_updates: bool
    promotional_offers: bool
    operational_alerts: bool


class PushPreferencesUpdateRequest(BaseModel):
    order_updates: Optional[bool] = None
    delivery_updates: Optional[bool] = None
    promotional_offers: Optional[bool] = None
    operational_alerts: Optional[bool] = None


class InternalOrderPushRequest(BaseModel):
    event: str = Field(..., min_length=2, max_length=60)
    order_id: str = Field(..., min_length=1, max_length=120)
    role: Literal["CUSTOMER", "RESTAURANT", "BOTH"] = "BOTH"
    customer_id: Optional[int] = None
    restaurant_id: Optional[UUID] = None
    dedup_key: Optional[str] = Field(None, min_length=1, max_length=160)
    extra_data: Optional[dict[str, Any]] = None
