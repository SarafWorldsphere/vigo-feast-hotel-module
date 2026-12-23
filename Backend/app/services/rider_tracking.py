
from datetime import datetime, timezone
from math import isfinite
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.order import Order
from app.models.order_tracking import OrderTracking
from app.models.restaurant import Restaurant
from app.models.delivery_partner import DeliveryPartner
from app.models.delivery_partner_assignment import DeliveryPartnerAssignment


# ==================================================
# TRACKING CONFIGURATION
# ==================================================

LIVE_THRESHOLD_SECONDS = 15
STALE_THRESHOLD_SECONDS = 30

TRACKABLE_ORDER_STATUSES = {
    "ACCEPTED",
    "CONFIRMED",
    "PREPARING",
    "READY_FOR_PICKUP",
    "REACHED_RESTAURANT",
}

ACTIVE_ASSIGNMENT_STATUSES = {
    "ASSIGNED",
    "ACCEPTED",
    "ARRIVED_AT_RESTAURANT",
    "REASSIGNED",
}


# ==================================================
# COORDINATE VALIDATION
# ==================================================

def validate_coordinates(latitude, longitude) -> bool:
    if latitude is None or longitude is None:
        return False

    try:
        lat = float(latitude)
        lng = float(longitude)

        return (
            isfinite(lat)
            and isfinite(lng)
            and -90 <= lat <= 90
            and -180 <= lng <= 180
        )

    except (TypeError, ValueError, OverflowError):
        return False


# ==================================================
# GPS FRESHNESS
# ==================================================

def get_location_freshness(recorded_at):
    if recorded_at is None or recorded_at.tzinfo is None:
        return "UNAVAILABLE", None

    now = datetime.now(timezone.utc)

    age_seconds = (now - recorded_at).total_seconds()

    if age_seconds < 0:
        return "UNAVAILABLE", None

    if age_seconds <= LIVE_THRESHOLD_SECONDS:
        return "LIVE", round(age_seconds, 2)

    if age_seconds <= STALE_THRESHOLD_SECONDS:
        return "DELAYED", round(age_seconds, 2)

    return "STALE", round(age_seconds, 2)


# ==================================================
# RESTAURANT RIDER TRACKING
# ==================================================

def get_restaurant_rider_tracking(
    db: Session,
    owner_id: UUID,
    order_id: UUID,
) -> dict:

    # 1. Validate order ownership
    result = (
        db.query(Order, Restaurant)
        .join(
            Restaurant,
            Restaurant.id == Order.restaurant_id,
        )
        .filter(
            Order.order_id == order_id,
            Order.is_deleted.is_(False),
            Restaurant.owner_id == owner_id,
            Restaurant.is_deleted.is_(False),
        )
        .first()
    )

    if not result:
        raise HTTPException(
            status_code=404,
            detail="Order not found",
        )

    order, restaurant = result

    # 2. Prepare restaurant coordinates
    restaurant_latitude = None
    restaurant_longitude = None

    if validate_coordinates(
        restaurant.latitude,
        restaurant.longitude,
    ):
        restaurant_latitude = float(restaurant.latitude)
        restaurant_longitude = float(restaurant.longitude)

    # 3. Prepare default response
    response = {
        "order_id": str(order.order_id),
        "order_number": order.order_number,
        "order_status": order.order_status,
        "restaurant": {
            "restaurant_id": str(restaurant.id),
            "name": restaurant.name,
            "latitude": restaurant_latitude,
            "longitude": restaurant_longitude,
        },
        "rider": None,
        "tracking_enabled": False,
        "tracking_status": "UNAVAILABLE",
        "is_live": False,
        "location_age_seconds": None,
        "message": None,
    }

    # 4. Validate order lifecycle
    order_status = (order.order_status or "").upper()

    if order_status not in TRACKABLE_ORDER_STATUSES:
        response["tracking_status"] = "TRACKING_STOPPED"
        response["message"] = (
            "Rider tracking is not available "
            "for the current order status."
        )
        return response

    # 5. Check direct rider assignment
    if order.rider_id is None:
        response["tracking_status"] = "WAITING_FOR_RIDER"
        response["message"] = "Waiting for rider assignment."
        return response

    # 6. Check latest delivery assignment, if present
    assignment = (
        db.query(DeliveryPartnerAssignment)
        .filter(
            DeliveryPartnerAssignment.order_id == order.order_id
        )
        .order_by(
            DeliveryPartnerAssignment.assignment_id.desc()
        )
        .first()
    )

    if assignment:
        assignment_status = (
            assignment.assignment_status or ""
        ).upper()

        if (
            assignment.picked_up_at is not None
            or assignment.delivered_at is not None
            or assignment_status not in ACTIVE_ASSIGNMENT_STATUSES
        ):
            response["tracking_status"] = "TRACKING_STOPPED"
            response["message"] = (
                "The current delivery assignment "
                "does not permit restaurant tracking."
            )
            return response

        # Verify the assigned partner maps to the order rider
        partner = (
            db.query(DeliveryPartner)
            .filter(
                DeliveryPartner.partner_id == assignment.partner_id
            )
            .first()
        )

        if (
            partner is None
            or partner.rider_id is None
            or partner.rider_id != order.rider_id
        ):
            response["tracking_status"] = "UNAVAILABLE"
            response["message"] = (
                "Delivery partner and rider assignment mismatch."
            )
            return response

    response["tracking_enabled"] = True

    # 7. Retrieve latest GPS location for this order and rider
    tracking = (
        db.query(OrderTracking)
        .filter(
            OrderTracking.order_id == order.id,
            OrderTracking.rider_id == order.rider_id,
            OrderTracking.latitude.isnot(None),
            OrderTracking.longitude.isnot(None),
            OrderTracking.recorded_at.isnot(None),
            OrderTracking.status_update.in_(
                [
                    "ACCEPTED:GPS",
                    "CONFIRMED:GPS",
                    "PREPARING:GPS",
                    "READY_FOR_PICKUP:GPS",
                    "REACHED_RESTAURANT:GPS",
                ]
            ),
        )
        .order_by(
            OrderTracking.recorded_at.desc(),
            OrderTracking.id.desc(),
        )
        .first()
    )

    # 8. Check whether GPS location exists
    if not tracking:
        response["message"] = (
            "No GPS location available for the assigned rider."
        )
        return response

    # 9. Validate GPS coordinates
    if not validate_coordinates(
        tracking.latitude,
        tracking.longitude,
    ):
        response["message"] = "Invalid rider GPS coordinates."
        return response

    # 10. Calculate location freshness
    freshness, age_seconds = get_location_freshness(
        tracking.recorded_at
    )

    if freshness == "UNAVAILABLE":
        response["message"] = "Invalid GPS timestamp."
        return response

    # 11. Build rider tracking response
    response["rider"] = {
        "rider_id": order.rider_id,
        "latitude": float(tracking.latitude),
        "longitude": float(tracking.longitude),
        "recorded_at": tracking.recorded_at,
        "location_source": "GPS",
        "tracking_event": tracking.status_update,
    }

    response["tracking_status"] = freshness
    response["is_live"] = freshness == "LIVE"
    response["location_age_seconds"] = age_seconds

    if freshness == "LIVE":
        response["message"] = "Rider location is live."

    elif freshness == "DELAYED":
        response["message"] = "Rider location update is delayed."

    elif freshness == "STALE":
        response["message"] = (
            "Showing last known rider location."
        )

    return response
