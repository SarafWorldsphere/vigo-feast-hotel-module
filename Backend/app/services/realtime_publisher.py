import os
import httpx
from typing import Any, Dict
from dotenv import load_dotenv

load_dotenv()

REALTIME_GATEWAY_URL = os.environ["REALTIME_GATEWAY_URL"].rstrip("/")
REALTIME_GATEWAY_SECRET = os.environ["REALTIME_GATEWAY_SECRET"]


def publish_to_restaurant(restaurant_id: str, event: str, data: Dict[str, Any]):
    """
    Synchronously fire-and-forget or fast HTTP request to the Realtime Gateway.
    """
    try:
        payload = {
            "target_type": "restaurant",
            "target_id": str(restaurant_id),
            "event": event,
            "data": data,
        }
        headers = {
            "X-Internal-Secret": REALTIME_GATEWAY_SECRET,
            "Content-Type": "application/json",
        }
        with httpx.Client(timeout=2.0) as client:
            response = client.post(
                f"{REALTIME_GATEWAY_URL}/publish",
                json=payload,
                headers=headers,
            )
            response.raise_for_status()
    except Exception as exc:
        # Non-blocking: gateway offline must never fail order placement or business transactions
        print(f"RealtimeGateway warning: could not publish {event} for restaurant {restaurant_id}: {exc}")


def publish_to_order(order_id: str, event: str, data: Dict[str, Any]):
    """Notifies the customer tracking room for a specific order."""
    try:
        payload = {
            "target_type": "order",
            "target_id": str(order_id),
            "event": event,
            "data": data,
        }
        headers = {
            "X-Internal-Secret": REALTIME_GATEWAY_SECRET,
            "Content-Type": "application/json",
        }
        with httpx.Client(timeout=2.0) as client:
            response = client.post(
                f"{REALTIME_GATEWAY_URL}/publish",
                json=payload,
                headers=headers,
            )
            response.raise_for_status()
    except Exception as exc:
        print(f"RealtimeGateway warning: could not publish {event} for order {order_id}: {exc}")


def publish_to_customer(customer_id: str, event: str, data: Dict[str, Any]):
    """Notifies the customer's personal room (for home screen, alerts, badges)."""
    try:
        payload = {
            "target_type": "customer",
            "target_id": str(customer_id),
            "event": event,
            "data": data,
        }
        headers = {
            "X-Internal-Secret": REALTIME_GATEWAY_SECRET,
            "Content-Type": "application/json",
        }
        with httpx.Client(timeout=2.0) as client:
            response = client.post(
                f"{REALTIME_GATEWAY_URL}/publish",
                json=payload,
                headers=headers,
            )
            response.raise_for_status()
    except Exception as exc:
        print(f"RealtimeGateway warning: could not publish {event} for customer {customer_id}: {exc}")


def notify_order_status_change(order_id: str, customer_id: str | None, status: str, title: str, message: str, order_number: str | None = None):
    """
    Convenience helper: notifies both the order room (for tracking screen)
    and the customer room (for home screen / app-wide toast alerts).
    """
    data = {
        "order_id": str(order_id),
        "status": status,
        "title": title,
        "message": message,
    }
    if order_number:
        data["order_number"] = str(order_number)

    # 1. Notify the order tracking room (raw UUID)
    publish_to_order(str(order_id), "order_status_updated", data)

    # 2. Also notify formatted order_number if provided (e.g. ORD-...)
    if order_number and str(order_number) != str(order_id):
        publish_to_order(str(order_number), "order_status_updated", data)

    # 3. Notify the customer's personal room (so home screen receives it!)
    if customer_id:
        publish_to_customer(str(customer_id), "order_status_updated", data)

