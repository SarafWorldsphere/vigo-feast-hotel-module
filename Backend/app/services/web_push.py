import html
import ipaddress
import json
import os
import re
from datetime import datetime, timezone
from typing import Any, Optional
from urllib.parse import urlparse
from uuid import UUID

from fastapi import HTTPException, status
from pywebpush import WebPushException, webpush
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.database import SessionLocal
from app.models.web_push import (
    WebPushDeliveryLog,
    WebPushPreference,
    WebPushSubscription,
)

MAX_PAYLOAD_BYTES = 3800
MAX_FAILURE_COUNT = 10
EXPIRED_STATUS_CODES = {404, 410}
DEFAULT_PUSH_ICON = "/icons/icon-192x192.png"
DEFAULT_PUSH_BADGE = "/icons/badge-72x72.png"

_BLOCKED_HOST_SUFFIXES = (".localhost", ".local", ".internal")
_BASE64URL_RE = re.compile(r"^[A-Za-z0-9_-]+={0,2}$")

EVENT_TEMPLATES: dict[str, dict[str, Any]] = {
    "ORDER_PLACED": {
        "title": "Order placed",
        "body": "We sent your order #{order_ref} to the kitchen.",
        "url": "/tracking/{order_id}",
        "category": "order_updates",
        "tag_prefix": "order",
        "require_interaction": False,
    },
    "ORDER_ACCEPTED": {
        "title": "Order accepted",
        "body": "The restaurant accepted order #{order_ref} and will start preparing it soon.",
        "url": "/tracking/{order_id}",
        "category": "order_updates",
        "tag_prefix": "order",
        "require_interaction": False,
    },
    "ORDER_REJECTED": {
        "title": "Order declined",
        "body": "Order #{order_ref} could not be accepted by the restaurant.",
        "url": "/orders",
        "category": "order_updates",
        "tag_prefix": "order",
        "require_interaction": True,
    },
    "PREPARING": {
        "title": "Your order is being prepared",
        "body": "The kitchen is now preparing order #{order_ref}.",
        "url": "/tracking/{order_id}",
        "category": "order_updates",
        "tag_prefix": "order",
        "require_interaction": False,
    },
    "READY_FOR_PICKUP": {
        "title": "Your order is ready for pickup",
        "body": "Order #{order_ref} is packed and waiting for pickup.",
        "url": "/tracking/{order_id}",
        "category": "order_updates",
        "tag_prefix": "order",
        "require_interaction": False,
    },
    "PAYMENT_CONFIRMED": {
        "title": "Payment confirmed",
        "body": "Payment for order #{order_ref} succeeded.",
        "url": "/tracking/{order_id}",
        "category": "order_updates",
        "tag_prefix": "payment",
        "require_interaction": False,
    },
    "RIDER_ASSIGNED": {
        "title": "Delivery partner assigned",
        "body": "A delivery partner has been assigned to order #{order_ref}.",
        "url_customer": "/tracking/{order_id}",
        "url_restaurant": "/delivery",
        "category": "delivery_updates",
        "tag_prefix": "delivery",
        "require_interaction": False,
    },
    "PICKED_UP": {
        "title": "Order picked up",
        "body": "Order #{order_ref} is on the way.",
        "url_customer": "/tracking/{order_id}",
        "url_restaurant": "/delivery",
        "category": "delivery_updates",
        "tag_prefix": "delivery",
        "require_interaction": False,
    },
    "DELIVERED": {
        "title": "Order delivered",
        "body": "Order #{order_ref} has been delivered.",
        "url_customer": "/orders",
        "url_restaurant": "/delivery",
        "category": "delivery_updates",
        "tag_prefix": "delivery",
        "require_interaction": False,
    },
    "NEW_ORDER": {
        "title": "New incoming order",
        "body": "Order #{order_ref} is waiting for your acceptance.",
        "url": "/orders",
        "category": "order_updates",
        "tag_prefix": "new-order",
        "require_interaction": True,
    },
    "ORDER_CANCELLED": {
        "title": "Order cancelled",
        "body": "Order #{order_ref} was cancelled.",
        "url": "/orders",
        "category": "order_updates",
        "tag_prefix": "order-cancelled",
        "require_interaction": True,
    },
    "OFFER_AVAILABLE": {
        "title": "New offer available",
        "body": "Check out the latest deal on VIGO Feast.",
        "url": "/offers",
        "category": "promotional_offers",
        "tag_prefix": "offer",
        "require_interaction": False,
    },
    "OFFER_ENDING_SOON": {
        "title": "Offer ending soon",
        "body": "Hurry before this limited-time offer expires.",
        "url": "/offers",
        "category": "promotional_offers",
        "tag_prefix": "offer",
        "require_interaction": False,
    },
    "IMPORTANT_ALERT": {
        "title": "Operational alert",
        "body": "Please review an important update in your dashboard.",
        "url": "/notifications",
        "category": "operational_alerts",
        "tag_prefix": "alert",
        "require_interaction": True,
    },
}


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _get_vapid_config() -> tuple[str, str, str]:
    public_key = os.getenv("VAPID_PUBLIC_KEY", "").strip()
    private_key = os.getenv("VAPID_PRIVATE_KEY", "").strip()
    subject = os.getenv("VAPID_SUBJECT", "mailto:support@vigofeast.swais.in").strip()
    return public_key, private_key, subject


def _push_disabled_for_env() -> bool:
    if os.getenv("DISABLE_WEB_PUSH", "false").lower() == "true":
        return True
    if os.getenv("TESTING", "false").lower() == "true" and os.getenv("ALLOW_PUSH_IN_TESTS", "false").lower() != "true":
        return True
    return False


def _sanitize_text(value: Any, fallback: str = "") -> str:
    if value is None:
        return fallback
    text = html.unescape(str(value)).strip()
    text = re.sub(r"[\x00-\x1f\x7f]+", " ", text)
    return text or fallback


def _is_forbidden_ip(ip_obj: ipaddress._BaseAddress) -> bool:
    if (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    ):
        return True
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped:
        return _is_forbidden_ip(ip_obj.ipv4_mapped)
    return False


def validate_push_endpoint(endpoint: str) -> str:
    """Validate Web Push subscription endpoint to mitigate SSRF and malformed URLs."""
    cleaned = (endpoint or "").strip()
    if not cleaned or len(cleaned) > 2048:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid push subscription endpoint length.",
        )

    parsed = urlparse(cleaned)
    if parsed.scheme.lower() != "https" or not parsed.netloc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Push subscription endpoint must use HTTPS.",
        )
    if parsed.username or parsed.password:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Push subscription endpoint must not contain credentials.",
        )

    hostname = (parsed.hostname or "").strip().lower()
    if not hostname or hostname == "localhost" or any(hostname.endswith(sfx) for sfx in _BLOCKED_HOST_SUFFIXES):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Push subscription endpoint host is not allowed.",
        )

    try:
        ip_obj = ipaddress.ip_address(hostname)
    except ValueError:
        ip_obj = None

    if ip_obj is not None and _is_forbidden_ip(ip_obj):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Push subscription endpoint IP is not allowed.",
        )

    return cleaned


def validate_push_keys(p256dh: str, auth: str) -> tuple[str, str]:
    clean_p256dh = (p256dh or "").strip()
    clean_auth = (auth or "").strip()
    if (
        not clean_p256dh
        or not clean_auth
        or len(clean_p256dh) > 512
        or len(clean_auth) > 512
        or not _BASE64URL_RE.match(clean_p256dh)
        or not _BASE64URL_RE.match(clean_auth)
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid push encryption keys.",
        )
    return clean_p256dh, clean_auth


def _build_notification_payload(
    event_name: str,
    role: str,
    order_id: Optional[str] = None,
    extra_data: Optional[dict[str, Any]] = None,
) -> str:
    template = EVENT_TEMPLATES.get(event_name, EVENT_TEMPLATES["IMPORTANT_ALERT"])
    extra = extra_data or {}

    order_ref = _sanitize_text(extra.get("order_number") or (str(order_id)[:8] if order_id else "order"))
    raw_order_id = _sanitize_text(order_id or "", "")

    title = _sanitize_text(extra.get("title"), template["title"])
    body_template = template["body"]
    default_body = body_template.format(order_ref=order_ref)
    body = _sanitize_text(extra.get("body"), default_body)

    if role == "RESTAURANT":
        url_template = template.get("url_restaurant") or template.get("url") or "/"
    else:
        url_template = template.get("url_customer") or template.get("url") or "/"

    target_url = _sanitize_text(
        extra.get("url"),
        url_template.format(order_id=raw_order_id),
    )
    if not target_url.startswith("/"):
        target_url = "/"

    tag_prefix = template.get("tag_prefix", "vigo")
    tag = f"{tag_prefix}-{raw_order_id}" if raw_order_id else f"{tag_prefix}-{event_name.lower()}"

    payload: dict[str, Any] = {
        "event": event_name,
        "role": role,
        "title": title[:120],
        "body": body[:400],
        "icon": DEFAULT_PUSH_ICON,
        "badge": DEFAULT_PUSH_BADGE,
        "tag": tag[:80],
        "requireInteraction": bool(template.get("require_interaction", False)),
        "timestamp": int(_now_utc().timestamp() * 1000),
        "data": {
            "url": target_url,
            "order_id": raw_order_id or None,
            "event": event_name,
        },
    }

    encoded = json.dumps(payload, ensure_ascii=False)
    while len(encoded.encode("utf-8")) > MAX_PAYLOAD_BYTES and len(payload["body"]) > 20:
        payload["body"] = payload["body"][:-20].rstrip() + "..."
        encoded = json.dumps(payload, ensure_ascii=False)

    if len(encoded.encode("utf-8")) > MAX_PAYLOAD_BYTES:
        payload["body"] = ""
        payload["title"] = payload["title"][:80]
        encoded = json.dumps(payload, ensure_ascii=False)

    return encoded


def upsert_restaurant_subscription(
    db: Session,
    owner_id: UUID,
    restaurant_id: UUID,
    endpoint: str,
    p256dh: str,
    auth: str,
    device_info: Optional[str] = None,
    browser_info: Optional[str] = None,
) -> WebPushSubscription:
    clean_endpoint = validate_push_endpoint(endpoint)
    clean_p256dh, clean_auth = validate_push_keys(p256dh, auth)
    now = _now_utc()

    existing = (
        db.query(WebPushSubscription)
        .filter(WebPushSubscription.endpoint == clean_endpoint)
        .first()
    )
    if existing:
        existing.role = "RESTAURANT"
        existing.customer_id = None
        existing.owner_id = owner_id
        existing.restaurant_id = restaurant_id
        existing.p256dh = clean_p256dh
        existing.auth = clean_auth
        existing.device_info = _sanitize_text(device_info, "")[:255] or None
        existing.browser_info = _sanitize_text(browser_info, "")[:255] or None
        existing.is_active = True
        existing.failure_count = 0
        existing.updated_at = now
        db.commit()
        db.refresh(existing)
        return existing

    sub = WebPushSubscription(
        role="RESTAURANT",
        customer_id=None,
        owner_id=owner_id,
        restaurant_id=restaurant_id,
        endpoint=clean_endpoint,
        p256dh=clean_p256dh,
        auth=clean_auth,
        device_info=_sanitize_text(device_info, "")[:255] or None,
        browser_info=_sanitize_text(browser_info, "")[:255] or None,
        is_active=True,
        failure_count=0,
        created_at=now,
        updated_at=now,
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)
    return sub


def deactivate_restaurant_subscription(
    db: Session,
    owner_id: UUID,
    endpoint: Optional[str] = None,
    subscription_id: Optional[UUID] = None,
) -> int:
    query = db.query(WebPushSubscription).filter(
        WebPushSubscription.role == "RESTAURANT",
        WebPushSubscription.owner_id == owner_id,
        WebPushSubscription.is_active.is_(True),
    )
    if subscription_id is not None:
        query = query.filter(WebPushSubscription.id == subscription_id)
    elif endpoint:
        query = query.filter(WebPushSubscription.endpoint == endpoint.strip())

    rows = query.all()
    now = _now_utc()
    for row in rows:
        row.is_active = False
        row.updated_at = now
    db.commit()
    return len(rows)


def get_restaurant_subscription_status(
    db: Session,
    owner_id: UUID,
    restaurant_id: UUID,
    endpoint: Optional[str] = None,
) -> dict[str, Any]:
    rows = (
        db.query(WebPushSubscription)
        .filter(
            WebPushSubscription.role == "RESTAURANT",
            WebPushSubscription.owner_id == owner_id,
            WebPushSubscription.restaurant_id == restaurant_id,
            WebPushSubscription.is_active.is_(True),
        )
        .order_by(WebPushSubscription.created_at.desc())
        .all()
    )

    endpoint_active: Optional[bool] = None
    if endpoint:
        cleaned = endpoint.strip()
        endpoint_active = any(row.endpoint == cleaned for row in rows)

    return {
        "subscribed": len(rows) > 0,
        "active_count": len(rows),
        "endpoint_active": endpoint_active,
        "subscriptions": rows,
    }


def get_restaurant_preferences(db: Session, owner_id: UUID) -> dict[str, bool]:
    pref = (
        db.query(WebPushPreference)
        .filter(
            WebPushPreference.role == "RESTAURANT",
            WebPushPreference.owner_id == owner_id,
        )
        .first()
    )
    if not pref:
        return {
            "order_updates": True,
            "delivery_updates": True,
            "promotional_offers": True,
            "operational_alerts": True,
        }
    return {
        "order_updates": bool(pref.order_updates),
        "delivery_updates": bool(pref.delivery_updates),
        "promotional_offers": bool(pref.promotional_offers),
        "operational_alerts": bool(pref.operational_alerts),
    }


def update_restaurant_preferences(
    db: Session,
    owner_id: UUID,
    order_updates: Optional[bool] = None,
    delivery_updates: Optional[bool] = None,
    promotional_offers: Optional[bool] = None,
    operational_alerts: Optional[bool] = None,
) -> dict[str, bool]:
    now = _now_utc()
    pref = (
        db.query(WebPushPreference)
        .filter(
            WebPushPreference.role == "RESTAURANT",
            WebPushPreference.owner_id == owner_id,
        )
        .first()
    )
    if not pref:
        pref = WebPushPreference(
            role="RESTAURANT",
            customer_id=None,
            owner_id=owner_id,
            order_updates=True if order_updates is None else order_updates,
            delivery_updates=True if delivery_updates is None else delivery_updates,
            promotional_offers=True if promotional_offers is None else promotional_offers,
            operational_alerts=True if operational_alerts is None else operational_alerts,
            created_at=now,
            updated_at=now,
        )
        db.add(pref)
    else:
        if order_updates is not None:
            pref.order_updates = order_updates
        if delivery_updates is not None:
            pref.delivery_updates = delivery_updates
        if promotional_offers is not None:
            pref.promotional_offers = promotional_offers
        if operational_alerts is not None:
            pref.operational_alerts = operational_alerts
        pref.updated_at = now

    db.commit()
    db.refresh(pref)
    return {
        "order_updates": bool(pref.order_updates),
        "delivery_updates": bool(pref.delivery_updates),
        "promotional_offers": bool(pref.promotional_offers),
        "operational_alerts": bool(pref.operational_alerts),
    }


def _is_category_enabled(
    db: Session,
    role: str,
    category: str,
    customer_id: Optional[int] = None,
    owner_id: Optional[UUID] = None,
) -> bool:
    query = db.query(WebPushPreference).filter(WebPushPreference.role == role)
    if role == "CUSTOMER" and customer_id is not None:
        query = query.filter(WebPushPreference.customer_id == customer_id)
    elif role == "RESTAURANT" and owner_id is not None:
        query = query.filter(WebPushPreference.owner_id == owner_id)
    else:
        return True

    pref = query.first()
    if not pref:
        return True
    return bool(getattr(pref, category, True))


def _record_delivery_log(
    db: Session,
    dedup_key: str,
    subscription_id: UUID,
    event_name: str,
    role: str,
    log_status: str,
    http_status: Optional[int] = None,
    error_message: Optional[str] = None,
) -> None:
    entry = WebPushDeliveryLog(
        dedup_key=dedup_key[:220],
        subscription_id=subscription_id,
        campaign_id=None,
        event_name=event_name[:60],
        role=role,
        status=log_status,
        http_status=http_status,
        error_message=(error_message[:300] if error_message else None),
        created_at=_now_utc(),
    )
    try:
        with db.begin_nested():
            db.add(entry)
            db.flush()
    except IntegrityError:
        # Duplicate dedup_key recorded concurrently; safe to ignore.
        pass


def _dispatch_to_subscriptions(
    db: Session,
    subscriptions: list[WebPushSubscription],
    role: str,
    event_name: str,
    order_id: Optional[str] = None,
    dedup_key: Optional[str] = None,
    extra_data: Optional[dict[str, Any]] = None,
    check_owner_preferences: bool = False,
) -> dict[str, int]:
    summary = {"sent": 0, "failed": 0, "expired": 0, "skipped": 0}
    if not subscriptions:
        return summary

    _, private_key, subject = _get_vapid_config()
    if not private_key:
        summary["skipped"] = len(subscriptions)
        return summary

    template = EVENT_TEMPLATES.get(event_name, EVENT_TEMPLATES["IMPORTANT_ALERT"])
    category = template.get("category", "order_updates")
    payload_json = _build_notification_payload(
        event_name=event_name,
        role=role,
        order_id=order_id,
        extra_data=extra_data,
    )
    base_dedup = dedup_key or f"{event_name}:{order_id or 'na'}:{int(_now_utc().timestamp())}"
    pref_cache: dict[Any, bool] = {}

    for sub in subscriptions:
        if check_owner_preferences and role == "RESTAURANT" and sub.owner_id is not None:
            if sub.owner_id not in pref_cache:
                pref_cache[sub.owner_id] = _is_category_enabled(
                    db=db,
                    role="RESTAURANT",
                    category=category,
                    owner_id=sub.owner_id,
                )
            if not pref_cache[sub.owner_id]:
                summary["skipped"] += 1
                continue

        sub_dedup_key = f"{base_dedup}:{sub.id}"[:220]
        already_logged = (
            db.query(WebPushDeliveryLog.id)
            .filter(WebPushDeliveryLog.dedup_key == sub_dedup_key)
            .first()
        )
        if already_logged is not None:
            summary["skipped"] += 1
            continue

        try:
            validate_push_endpoint(sub.endpoint)
        except HTTPException as exc:
            sub.is_active = False
            sub.failure_count = (sub.failure_count or 0) + 1
            sub.updated_at = _now_utc()
            _record_delivery_log(
                db=db,
                dedup_key=sub_dedup_key,
                subscription_id=sub.id,
                event_name=event_name,
                role=role,
                log_status="FAILED",
                error_message=exc.detail,
            )
            summary["failed"] += 1
            continue

        now = _now_utc()
        try:
            resp = webpush(
                subscription_info={
                    "endpoint": sub.endpoint,
                    "keys": {
                        "p256dh": sub.p256dh,
                        "auth": sub.auth,
                    },
                },
                data=payload_json,
                vapid_private_key=private_key,
                vapid_claims={"sub": subject},
                ttl=3600,
                timeout=3,
            )
            http_status = getattr(resp, "status_code", 201)
            sub.last_used_at = now
            sub.failure_count = 0
            sub.updated_at = now
            _record_delivery_log(
                db=db,
                dedup_key=sub_dedup_key,
                subscription_id=sub.id,
                event_name=event_name,
                role=role,
                log_status="SENT",
                http_status=http_status,
            )
            summary["sent"] += 1
        except WebPushException as exc:
            status_code = getattr(getattr(exc, "response", None), "status_code", None)
            sub.failure_count = (sub.failure_count or 0) + 1
            sub.updated_at = now
            if status_code in EXPIRED_STATUS_CODES:
                sub.is_active = False
                log_status = "EXPIRED"
                summary["expired"] += 1
            else:
                if sub.failure_count >= MAX_FAILURE_COUNT:
                    sub.is_active = False
                log_status = "FAILED"
                summary["failed"] += 1
            _record_delivery_log(
                db=db,
                dedup_key=sub_dedup_key,
                subscription_id=sub.id,
                event_name=event_name,
                role=role,
                log_status=log_status,
                http_status=status_code,
                error_message=str(exc) or f"WebPush error ({status_code or 'network'})",
            )
        except Exception as exc:
            sub.failure_count = (sub.failure_count or 0) + 1
            sub.updated_at = now
            if sub.failure_count >= MAX_FAILURE_COUNT:
                sub.is_active = False
            _record_delivery_log(
                db=db,
                dedup_key=sub_dedup_key,
                subscription_id=sub.id,
                event_name=event_name,
                role=role,
                log_status="FAILED",
                error_message=str(exc),
            )
            summary["failed"] += 1

    db.commit()
    return summary


def send_push_to_customer(
    customer_id: int,
    event_name: str,
    order_id: Optional[str] = None,
    dedup_key: Optional[str] = None,
    extra_data: Optional[dict[str, Any]] = None,
    db: Optional[Session] = None,
) -> dict[str, int]:
    """Best-effort customer Web Push dispatch using an isolated DB session unless provided."""
    if _push_disabled_for_env():
        return {"sent": 0, "failed": 0, "expired": 0, "skipped": 0}
    _, private_key, _ = _get_vapid_config()
    if not private_key or not customer_id:
        return {"sent": 0, "failed": 0, "expired": 0, "skipped": 0}

    owns_session = db is None
    session = db if db is not None else SessionLocal()
    try:
        template = EVENT_TEMPLATES.get(event_name, EVENT_TEMPLATES["IMPORTANT_ALERT"])
        category = template.get("category", "order_updates")
        if not _is_category_enabled(
            db=session,
            role="CUSTOMER",
            category=category,
            customer_id=customer_id,
        ):
            return {"sent": 0, "failed": 0, "expired": 0, "skipped": 1}

        subs = (
            session.query(WebPushSubscription)
            .filter(
                WebPushSubscription.role == "CUSTOMER",
                WebPushSubscription.customer_id == customer_id,
                WebPushSubscription.is_active.is_(True),
            )
            .all()
        )
        return _dispatch_to_subscriptions(
            db=session,
            subscriptions=subs,
            role="CUSTOMER",
            event_name=event_name,
            order_id=order_id,
            dedup_key=dedup_key,
            extra_data=extra_data,
            check_owner_preferences=False,
        )
    except Exception as exc:
        print(f"WebPush warning (customer={customer_id}, event={event_name}): {exc}")
        if owns_session:
            session.rollback()
        return {"sent": 0, "failed": 0, "expired": 0, "skipped": 0}
    finally:
        if owns_session:
            session.close()


def send_push_to_restaurant(
    restaurant_id: UUID,
    event_name: str,
    order_id: Optional[str] = None,
    dedup_key: Optional[str] = None,
    extra_data: Optional[dict[str, Any]] = None,
    db: Optional[Session] = None,
) -> dict[str, int]:
    """Best-effort restaurant Web Push dispatch using an isolated DB session unless provided."""
    if _push_disabled_for_env():
        return {"sent": 0, "failed": 0, "expired": 0, "skipped": 0}
    _, private_key, _ = _get_vapid_config()
    if not private_key or not restaurant_id:
        return {"sent": 0, "failed": 0, "expired": 0, "skipped": 0}

    owns_session = db is None
    session = db if db is not None else SessionLocal()
    try:
        subs = (
            session.query(WebPushSubscription)
            .filter(
                WebPushSubscription.role == "RESTAURANT",
                WebPushSubscription.restaurant_id == restaurant_id,
                WebPushSubscription.is_active.is_(True),
            )
            .all()
        )
        return _dispatch_to_subscriptions(
            db=session,
            subscriptions=subs,
            role="RESTAURANT",
            event_name=event_name,
            order_id=order_id,
            dedup_key=dedup_key,
            extra_data=extra_data,
            check_owner_preferences=True,
        )
    except Exception as exc:
        print(f"WebPush warning (restaurant={restaurant_id}, event={event_name}): {exc}")
        if owns_session:
            session.rollback()
        return {"sent": 0, "failed": 0, "expired": 0, "skipped": 0}
    finally:
        if owns_session:
            session.close()
