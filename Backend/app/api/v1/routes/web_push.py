import hmac
import os
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.core.security import get_current_owner
from app.db.database import get_db
from app.schemas.notifications import (
    InternalOrderPushRequest,
    PushPreferencesResponse,
    PushPreferencesUpdateRequest,
    PushSubscribeRequest,
    PushSubscribeResponse,
    PushSubscriptionItem,
    PushSubscriptionStatusResponse,
    PushUnsubscribeRequest,
    PushUnsubscribeResponse,
    VapidPublicKeyResponse,
)
from app.services.restaurant import get_owner_restaurant
from app.services.web_push import (
    deactivate_restaurant_subscription,
    get_restaurant_preferences,
    get_restaurant_subscription_status,
    send_push_to_customer,
    send_push_to_restaurant,
    update_restaurant_preferences,
    upsert_restaurant_subscription,
)

router = APIRouter(prefix="/notifications", tags=["Notifications"])
internal_router = APIRouter(prefix="/internal/push", tags=["Internal Push"])


@router.get("/vapid-public-key", response_model=VapidPublicKeyResponse)
def get_vapid_public_key(response: Response):
    public_key = os.getenv("VAPID_PUBLIC_KEY", "").strip()
    if not public_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Web Push is not configured",
        )
    response.headers["Cache-Control"] = "no-store"
    return VapidPublicKeyResponse(public_key=public_key)


@router.post("/subscribe", response_model=PushSubscribeResponse)
def subscribe_restaurant_push(
    payload: PushSubscribeRequest,
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    restaurant = get_owner_restaurant(db, owner.id)
    sub = upsert_restaurant_subscription(
        db=db,
        owner_id=owner.id,
        restaurant_id=restaurant.id,
        endpoint=payload.endpoint,
        p256dh=payload.keys.p256dh,
        auth=payload.keys.auth,
        device_info=payload.device_info,
        browser_info=payload.browser_info,
    )
    return PushSubscribeResponse(
        subscription_id=sub.id,
        is_active=bool(sub.is_active),
        message="Push subscription saved",
    )


@router.delete("/unsubscribe", response_model=PushUnsubscribeResponse)
def unsubscribe_restaurant_push(
    payload: Optional[PushUnsubscribeRequest] = Body(default=None),
    endpoint: Optional[str] = None,
    subscription_id: Optional[UUID] = None,
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    target_endpoint = (
        payload.endpoint
        if isinstance(payload, PushUnsubscribeRequest) and payload.endpoint
        else endpoint
    )
    target_sub_id = (
        payload.subscription_id
        if isinstance(payload, PushUnsubscribeRequest) and payload.subscription_id
        else subscription_id
    )
    if not target_endpoint and not target_sub_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide endpoint or subscription_id to unsubscribe.",
        )

    deactivated = deactivate_restaurant_subscription(
        db=db,
        owner_id=owner.id,
        endpoint=target_endpoint,
        subscription_id=target_sub_id,
    )
    return PushUnsubscribeResponse(
        deactivated_count=deactivated,
        message="Push subscription deactivated" if deactivated else "No active subscription matched",
    )


@router.get("/subscription-status", response_model=PushSubscriptionStatusResponse)
def get_subscription_status(
    endpoint: Optional[str] = None,
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    restaurant = get_owner_restaurant(db, owner.id)
    result = get_restaurant_subscription_status(
        db=db,
        owner_id=owner.id,
        restaurant_id=restaurant.id,
        endpoint=endpoint,
    )
    return PushSubscriptionStatusResponse(
        subscribed=result["subscribed"],
        active_count=result["active_count"],
        endpoint_active=result["endpoint_active"],
        subscriptions=[
            PushSubscriptionItem(
                id=row.id,
                device_info=row.device_info,
                browser_info=row.browser_info,
                is_active=bool(row.is_active),
                last_used_at=row.last_used_at,
                created_at=row.created_at,
            )
            for row in result["subscriptions"]
        ],
    )


@router.get("/preferences", response_model=PushPreferencesResponse)
def read_push_preferences(
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    prefs = get_restaurant_preferences(db=db, owner_id=owner.id)
    return PushPreferencesResponse(**prefs)


@router.put("/preferences", response_model=PushPreferencesResponse)
def write_push_preferences(
    payload: PushPreferencesUpdateRequest,
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    prefs = update_restaurant_preferences(
        db=db,
        owner_id=owner.id,
        order_updates=payload.order_updates,
        delivery_updates=payload.delivery_updates,
        promotional_offers=payload.promotional_offers,
        operational_alerts=payload.operational_alerts,
    )
    return PushPreferencesResponse(**prefs)


@internal_router.post("/order-event")
def trigger_internal_order_push(
    payload: InternalOrderPushRequest,
    x_internal_secret: Optional[str] = Header(default=None, alias="X-Internal-Secret"),
    db: Session = Depends(get_db),
):
    if not x_internal_secret:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing internal secret",
        )

    expected_secret = os.getenv("INTERNAL_PUSH_SECRET", "").strip()
    if not expected_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Internal push authentication is not configured",
        )

    if not hmac.compare_digest(x_internal_secret, expected_secret):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid internal secret",
        )

    results: dict[str, Any] = {}
    base_dedup = payload.dedup_key or f"{payload.event}:{payload.order_id}"

    if payload.role in ("CUSTOMER", "BOTH") and payload.customer_id:
        results["customer"] = send_push_to_customer(
            customer_id=payload.customer_id,
            event_name=payload.event,
            order_id=payload.order_id,
            dedup_key=f"{base_dedup}:CUSTOMER",
            extra_data=payload.extra_data,
            db=db,
        )

    if payload.role in ("RESTAURANT", "BOTH") and payload.restaurant_id:
        results["restaurant"] = send_push_to_restaurant(
            restaurant_id=payload.restaurant_id,
            event_name=payload.event,
            order_id=payload.order_id,
            dedup_key=f"{base_dedup}:RESTAURANT",
            extra_data=payload.extra_data,
            db=db,
        )

    return {"status": "ok", "results": results}
