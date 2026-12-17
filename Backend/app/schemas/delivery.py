from datetime import datetime
from typing import List, Optional, Union
from uuid import UUID
from pydantic import BaseModel

from app.schemas.order import OrderResponse


class DeliveryPartnerInfo(BaseModel):
    partner_id: int
    name: str
    phone: Optional[str] = None
    email: Optional[str] = None
    vehicle_type: Optional[str] = None
    vehicle_number: Optional[str] = None
    rating: float = 4.8
    photo: Optional[str] = None


class CustomerInfo(BaseModel):
    customer_id: int
    name: str
    phone: Optional[str] = None
    address: Optional[str] = None


class AssignmentInfo(BaseModel):
    assignment_id: Optional[int] = None
    partner_id: Optional[int] = None
    order_id: Union[UUID, str, int]
    assignment_status: Optional[str] = None
    assigned_at: Optional[datetime] = None
    accepted_at: Optional[datetime] = None
    arrived_at_restaurant: Optional[datetime] = None
    picked_up_at: Optional[datetime] = None
    arrived_at_customer: Optional[datetime] = None
    delivered_at: Optional[datetime] = None


class DeliveryResponse(BaseModel):
    id: str
    short_id: str
    order_id: Union[UUID, str, int]
    order_short_id: str
    stage: str
    order: OrderResponse
    customer: CustomerInfo
    delivery_partner: Optional[DeliveryPartnerInfo] = None
    assignment: Optional[AssignmentInfo] = None
    delivery_status: str


DeliveryResponse.model_rebuild()


class DeliveryListResponse(BaseModel):
    deliveries: List[DeliveryResponse] = []
    total: int = 0


DeliveryListResponse.model_rebuild()


# ==================================================
# RIDER TRACKING RESPONSE SCHEMAS
# ==================================================

class RestaurantLocationResponse(BaseModel):
    restaurant_id: UUID
    name: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None


class RiderLocationResponse(BaseModel):
    rider_id: int
    latitude: float
    longitude: float
    recorded_at: datetime
    location_source: str
    tracking_event: str


class RiderTrackingResponse(BaseModel):
    order_id: UUID
    order_number: Optional[str] = None
    order_status: str

    restaurant: RestaurantLocationResponse
    rider: Optional[RiderLocationResponse] = None

    tracking_enabled: bool = False
    tracking_status: str = "UNAVAILABLE"
    is_live: bool = False
    location_age_seconds: Optional[float] = None
    message: Optional[str] = None

