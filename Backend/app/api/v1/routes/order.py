from datetime import datetime, time, timedelta, timezone
from typing import Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

try:
    from zoneinfo import ZoneInfo
    IST = ZoneInfo("Asia/Kolkata")
except Exception:
    IST = timezone(timedelta(hours=5, minutes=30))


def _get_today_range():
    """
    Returns (start_of_today, start_of_tomorrow) in IST timezone.
    """
    now_ist = datetime.now(IST)
    today_start = now_ist.replace(hour=0, minute=0, second=0, microsecond=0)
    tomorrow_start = today_start + timedelta(days=1)
    return today_start, tomorrow_start

from app.core.security import get_current_owner
from app.db.database import get_db
from app.models.customer import Customer, CustomerAddress
from app.models.delivery_partner import DeliveryPartner
from app.models.delivery_partner_assignment import DeliveryPartnerAssignment
from app.models.menu_item import MenuItem
from app.models.order import Order
from app.models.order_item import OrderItem
from app.models.restaurant import Restaurant
from app.schemas.delivery import (
    AssignmentInfo,
    CustomerInfo,
    DeliveryListResponse,
    DeliveryPartnerInfo,
    DeliveryResponse,
    RiderTrackingResponse,
)
from app.schemas.order import (
    OrderCreate,
    OrderItemResponse,
    OrderListResponse,
    OrderResponse,
)
from app.services.order import create_customer_order
from app.services.realtime_publisher import notify_order_status_change, publish_to_order, publish_to_restaurant
from app.services.web_push import send_push_to_customer, send_push_to_restaurant


def _dispatch_customer_status_push(db: Session, order: Order, event_name: str) -> None:
    """Send post-commit customer Web Push for restaurant order status transitions."""
    if not order.customer_id:
        return
    order_ref = getattr(order, "order_number", None) or f"ORD-{str(order.order_id)[:8]}"
    send_push_to_customer(
        customer_id=order.customer_id,
        event_name=event_name,
        order_id=str(order.order_id),
        dedup_key=f"{event_name}:{order.order_id}",
        extra_data={"order_number": order_ref},
        db=db,
    )
from app.services.restaurant_hours import get_restaurant_availability
from app.services.rider_tracking import get_restaurant_rider_tracking

router = APIRouter()



def _build_delivery_preloaded_data(orders, db: Session) -> dict:
    if not orders:
        return {"assignments": {}, "partners": {}, "customers": {}, "addresses": {}, "items": {}}

    order_ids = [o.order_id for o in orders]
    customer_ids = list({o.customer_id for o in orders if o.customer_id})

    # 1. Assignments for all orders (latest assignment per order)
    all_assignments = (
        db.query(DeliveryPartnerAssignment)
        .filter(DeliveryPartnerAssignment.order_id.in_(order_ids))
        .order_by(DeliveryPartnerAssignment.assignment_id.desc())
        .all()
    )
    assignments_by_order = {}
    partner_ids = set()
    for a in all_assignments:
        if a.order_id not in assignments_by_order:
            assignments_by_order[a.order_id] = a
            if a.partner_id:
                partner_ids.add(a.partner_id)

    # 2. Partners
    partners_by_id = {}
    if partner_ids:
        partners = (
            db.query(DeliveryPartner)
            .filter(DeliveryPartner.partner_id.in_(partner_ids))
            .all()
        )
        partners_by_id = {p.partner_id: p for p in partners}

    # 3. Customers
    customers_by_id = {}
    default_addr_ids = set()
    if customer_ids:
        customers = (
            db.query(Customer)
            .filter(Customer.customer_id.in_(customer_ids))
            .all()
        )
        for c in customers:
            customers_by_id[c.customer_id] = c
            if c.default_address_id:
                default_addr_ids.add(c.default_address_id)

    # 4. Addresses
    addresses_by_customer = {}
    if customer_ids:
        addr_filter = CustomerAddress.customer_id.in_(customer_ids)
        if default_addr_ids:
            addr_filter = or_(CustomerAddress.address_id.in_(default_addr_ids), addr_filter)
        addrs = (
            db.query(CustomerAddress)
            .filter(addr_filter)
            .all()
        )
        for a in addrs:
            if a.address_text:
                if a.customer_id not in addresses_by_customer:
                    addresses_by_customer[a.customer_id] = a.address_text
                if a.address_id in default_addr_ids:
                    addresses_by_customer[a.customer_id] = a.address_text

    # 5. Items
    items_by_order = {}
    all_items_with_name = (
        db.query(OrderItem, MenuItem.name.label("menu_item_name"))
        .outerjoin(MenuItem, OrderItem.menu_item_id == MenuItem.id)
        .filter(
            OrderItem.order_id.in_(order_ids),
            OrderItem.is_deleted.is_(False),
        )
        .all()
    )
    for item, item_name in all_items_with_name:
        items_by_order.setdefault(item.order_id, []).append((item, item_name))

    return {
        "assignments": assignments_by_order,
        "partners": partners_by_id,
        "customers": customers_by_id,
        "addresses": addresses_by_customer,
        "items": items_by_order,
    }


def _build_delivery_response(order: Order, db: Session, preloaded: Optional[dict] = None) -> DeliveryResponse:
    if preloaded is not None:
        assignment = preloaded["assignments"].get(order.order_id)
        partner = preloaded["partners"].get(assignment.partner_id) if assignment and assignment.partner_id else None
        customer = preloaded["customers"].get(order.customer_id)
        address_text = preloaded["addresses"].get(order.customer_id, "Standard Delivery Address")
        items_with_name = preloaded["items"].get(order.order_id, [])
    else:
        # 1. Fetch latest assignment
        assignment = (
            db.query(DeliveryPartnerAssignment)
            .filter(DeliveryPartnerAssignment.order_id == order.order_id)
            .order_by(DeliveryPartnerAssignment.assignment_id.desc())
            .first()
        )

        # 2. Fetch partner if assigned
        partner = None
        if assignment and assignment.partner_id:
            partner = (
                db.query(DeliveryPartner)
                .filter(DeliveryPartner.partner_id == assignment.partner_id)
                .first()
            )

        # 3. Fetch customer
        customer = (
            db.query(Customer)
            .filter(Customer.customer_id == order.customer_id)
            .first()
        )

        # 4. Fetch address
        address_text = "Standard Delivery Address"
        if customer and customer.default_address_id:
            addr = (
                db.query(CustomerAddress)
                .filter(CustomerAddress.address_id == customer.default_address_id)
                .first()
            )
            if addr and addr.address_text:
                address_text = addr.address_text
        elif customer:
            addr = (
                db.query(CustomerAddress)
                .filter(CustomerAddress.customer_id == customer.customer_id)
                .first()
            )
            if addr and addr.address_text:
                address_text = addr.address_text

        # 5. Fetch items
        items_with_name = (
            db.query(OrderItem, MenuItem.name.label("menu_item_name"))
            .outerjoin(MenuItem, OrderItem.menu_item_id == MenuItem.id)
            .filter(
                OrderItem.order_id == order.order_id,
                OrderItem.is_deleted.is_(False),
            )
            .all()
        )

    order_res = OrderResponse(
        order_id=order.order_id,
        customer_id=order.customer_id,
        restaurant_id=order.restaurant_id,
        rider_id=order.rider_id,
        order_status=order.order_status,
        subtotal=order.subtotal,
        gst_amount=order.gst_amount,
        delivery_charge=order.delivery_charge,
        discount_amount=order.discount_amount,
        total_amount=order.total_amount,
        cancellation_status=order.cancellation_status,
        delivery_eta=order.delivery_eta,
        created_at=order.created_at,
        updated_at=order.updated_at,
        items=[
            OrderItemResponse(
                order_item_id=item.order_item_id,
                menu_item_id=item.menu_item_id,
                name=item_name or f"Item #{item.order_item_id}",
                quantity=item.quantity,
                unit_price=item.unit_price,
                line_total=item.line_total,
            )
            for item, item_name in items_with_name
        ],
    )

    # Stage mapping
    stage = "WAITING_FOR_PARTNER"
    status_str = "WAITING"
    if assignment and assignment.assignment_status:
        status_str = assignment.assignment_status
        stage_map = {
            "ASSIGNED": "ASSIGNED",
            "ACCEPTED": "ASSIGNED",
            "ARRIVED_AT_RESTAURANT": "ARRIVED",
            "PICKED_UP": "PICKED_UP",
            "ARRIVED_AT_CUSTOMER": "IN_TRANSIT",
            "DELIVERED": "DELIVERED",
            "CANCELLED": "WAITING_FOR_PARTNER",
            "REASSIGNED": "ASSIGNED",
        }
        stage = stage_map.get(status_str, "WAITING_FOR_PARTNER")
    elif order.order_status == "PICKED_UP":
        stage = "PICKED_UP"
    elif order.order_status == "DELIVERED":
        stage = "DELIVERED"

    partner_info = None
    if partner:
        partner_info = DeliveryPartnerInfo(
            partner_id=partner.partner_id,
            name=partner.full_name or f"Partner #{partner.partner_id}",
            phone=partner.mobile_number,
            email=partner.email,
            vehicle_type=partner.vehicle_type or "Bike",
            vehicle_number=partner.vehicle_number or "",
            rating=4.8,
        )

    customer_info = CustomerInfo(
        customer_id=order.customer_id,
        name=customer.name if customer else f"Customer #{order.customer_id}",
        phone=customer.mobile if customer else None,
        address=address_text,
    )

    assignment_info = None
    if assignment:
        assignment_info = AssignmentInfo(
            assignment_id=assignment.assignment_id,
            partner_id=assignment.partner_id,
            order_id=assignment.order_id,
            assignment_status=assignment.assignment_status,
            assigned_at=assignment.assigned_at,
            accepted_at=assignment.accepted_at,
            arrived_at_restaurant=assignment.arrived_at_restaurant,
            picked_up_at=assignment.picked_up_at,
            arrived_at_customer=assignment.arrived_at_customer,
            delivered_at=assignment.delivered_at,
        )

    assignment_id_val = assignment.assignment_id if assignment else order.order_id
    return DeliveryResponse(
        id=f"del-{order.order_id}",
        short_id=f"DLV{assignment.assignment_id:04d}" if assignment else f"DLV-{str(order.order_id)[:8]}",
        order_id=order.order_id,
        order_short_id=getattr(order, "order_number", None) or f"ORD-{str(order.order_id)[:8]}",
        stage=stage,
        order=order_res,
        customer=customer_info,
        delivery_partner=partner_info,
        assignment=assignment_info,
        delivery_status=status_str,
    )


@router.post("/orders", response_model=OrderResponse, status_code=status.HTTP_201_CREATED)
def create_order(
    payload: OrderCreate,
    db: Session = Depends(get_db),
):
    order = create_customer_order(db=db, payload=payload)
    items_with_name = (
        db.query(OrderItem, MenuItem.name.label("menu_item_name"))
        .outerjoin(MenuItem, OrderItem.menu_item_id == MenuItem.id)
        .filter(
            OrderItem.order_id == order.order_id,
            OrderItem.is_deleted.is_(False),
        )
        .all()
    )
    items_res = [
        OrderItemResponse(
            order_item_id=item.order_item_id,
            menu_item_id=item.menu_item_id,
            name=item_name or f"Item #{item.order_item_id}",
            quantity=item.quantity,
            unit_price=item.unit_price,
            line_total=item.line_total,
        )
        for item, item_name in items_with_name
    ]

    try:
        order_payload = {
            "order_id": str(order.order_id),
            "customer_id": order.customer_id,
            "restaurant_id": str(order.restaurant_id),
            "order_status": order.order_status,
            "subtotal": float(order.subtotal or 0),
            "gst_amount": float(order.gst_amount or 0),
            "delivery_charge": float(order.delivery_charge or 0),
            "total_amount": float(order.total_amount or 0),
            "created_at": order.created_at.isoformat() if order.created_at else None,
            "items": [
                {
                    "order_item_id": it.order_item_id,
                    "name": it.name,
                    "quantity": it.quantity,
                    "unit_price": float(it.unit_price or 0),
                }
                for it in items_res
            ],
        }
        publish_to_restaurant(str(order.restaurant_id), "order_placed", order_payload)
    except Exception as exc:
        print(f"RealtimeGateway warning: could not publish order_placed for order {order.order_id}: {exc}")

    try:
        order_ref = getattr(order, "order_number", None) or f"ORD-{str(order.order_id)[:8]}"
        if order.restaurant_id:
            send_push_to_restaurant(
                restaurant_id=order.restaurant_id,
                event_name="NEW_ORDER",
                order_id=str(order.order_id),
                dedup_key=f"NEW_ORDER:{order.order_id}",
                extra_data={"order_number": order_ref},
                db=db,
            )
        if order.customer_id:
            send_push_to_customer(
                customer_id=order.customer_id,
                event_name="ORDER_PLACED",
                order_id=str(order.order_id),
                dedup_key=f"ORDER_PLACED:{order.order_id}",
                extra_data={"order_number": order_ref},
                db=db,
            )
    except Exception as exc:
        print(f"WebPush warning: could not send NEW_ORDER/ORDER_PLACED for order {order.order_id}: {exc}")

    return OrderResponse(
        order_id=order.order_id,
        customer_id=order.customer_id,
        restaurant_id=order.restaurant_id,
        rider_id=order.rider_id,
        order_status=order.order_status,
        subtotal=order.subtotal,
        gst_amount=order.gst_amount,
        delivery_charge=order.delivery_charge,
        discount_amount=order.discount_amount,
        total_amount=order.total_amount,
        cancellation_status=order.cancellation_status,
        delivery_eta=order.delivery_eta,
        created_at=order.created_at,
        updated_at=order.updated_at,
        items=items_res,
    )


@router.get("/orders", response_model=OrderListResponse)
def get_restaurant_orders(
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    restaurant = (
        db.query(Restaurant)
        .filter(
            Restaurant.owner_id == owner.id,
            Restaurant.is_deleted.is_(False),
        )
        .first()
    )

    if not restaurant:
        return OrderListResponse(orders=[], total=0)

    avail = get_restaurant_availability(db, restaurant.id)
    cutoff_24h = datetime.now(timezone.utc) - timedelta(hours=24)

    active_statuses = [
        "ORDERED",
        "PLACED",
        "ACCEPTED",
        "PREPARING",
        "READY_FOR_PICKUP",
        "PICKED_UP",
    ]
    terminal_statuses = [
        "DELIVERED",
        "COMPLETED",
        "REJECTED",
        "CANCELLED",
        "FAILED",
        "REFUNDED",
    ]

    # Completed, rejected, and cancelled orders from the past 24 hours (rolling window)
    terminal_recent_filter = and_(
        Order.order_status.in_(terminal_statuses),
        or_(
            Order.updated_at >= cutoff_24h,
            and_(
                Order.updated_at.is_(None),
                Order.created_at >= cutoff_24h,
            ),
        ),
    )

    if avail["status"] == "OFFLINE":
        # When restaurant is offline (not open today), there are no orders in the active lifecycle.
        # Only return completed, rejected, and cancelled orders from the past 24 hours.
        orders = (
            db.query(Order)
            .filter(
                Order.restaurant_id == restaurant.id,
                Order.is_deleted.is_(False),
                terminal_recent_filter,
            )
            .order_by(Order.created_at.desc())
            .all()
        )
    else:
        # ONLINE or PAUSED:
        # 1. Active lifecycle orders
        # 2. Terminal orders completed/rejected/cancelled within the past 24 hours
        active_today_filter = Order.order_status.in_(active_statuses)
        orders = (
            db.query(Order)
            .filter(
                Order.restaurant_id == restaurant.id,
                Order.is_deleted.is_(False),
                or_(active_today_filter, terminal_recent_filter),
            )
            .order_by(Order.created_at.desc())
            .all()
        )

    order_ids = [order.order_id for order in orders]
    items_by_order = {}
    if order_ids:
        all_items_with_name = (
            db.query(OrderItem, MenuItem.name.label("menu_item_name"))
            .outerjoin(MenuItem, OrderItem.menu_item_id == MenuItem.id)
            .filter(
                OrderItem.order_id.in_(order_ids),
                OrderItem.is_deleted.is_(False),
            )
            .all()
        )
        for item, item_name in all_items_with_name:
            items_by_order.setdefault(item.order_id, []).append((item, item_name))

    response_orders = []

    for order in orders:
        items_with_name = items_by_order.get(order.order_id, [])

        response_orders.append(
            OrderResponse(
                order_id=order.order_id,
                customer_id=order.customer_id,
                restaurant_id=order.restaurant_id,
                rider_id=order.rider_id,
                order_status=order.order_status,
                subtotal=order.subtotal,
                gst_amount=order.gst_amount,
                delivery_charge=order.delivery_charge,
                discount_amount=order.discount_amount,
                total_amount=order.total_amount,
                cancellation_status=order.cancellation_status,
                delivery_eta=order.delivery_eta,
                created_at=order.created_at,
                updated_at=order.updated_at,
                items=[
                    OrderItemResponse(
                        order_item_id=item.order_item_id,
                        menu_item_id=item.menu_item_id,
                        name=item_name or f"Item #{item.order_item_id}",
                        quantity=item.quantity,
                        unit_price=item.unit_price,
                        line_total=item.line_total,
                    )
                    for item, item_name in items_with_name
                ],
            )
        )

    return OrderListResponse(
        orders=response_orders,
        total=len(response_orders),
    )


@router.get("/orders/{order_id}", response_model=OrderResponse)
def get_restaurant_order(
    order_id: str,
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    restaurant = (
        db.query(Restaurant)
        .filter(
            Restaurant.owner_id == owner.id,
            Restaurant.is_deleted.is_(False),
        )
        .first()
    )

    if not restaurant:
        raise HTTPException(status_code=404, detail="Restaurant not found")

    order = (
        db.query(Order)
        .filter(
            Order.order_id == order_id,
            Order.restaurant_id == restaurant.id,
            Order.is_deleted.is_(False),
        )
        .first()
    )

    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    items_with_name = (
        db.query(OrderItem, MenuItem.name.label("menu_item_name"))
        .outerjoin(MenuItem, OrderItem.menu_item_id == MenuItem.id)
        .filter(
            OrderItem.order_id == order.order_id,
            OrderItem.is_deleted.is_(False),
        )
        .all()
    )

    items_res = [
        OrderItemResponse(
            order_item_id=item.order_item_id,
            menu_item_id=item.menu_item_id,
            name=item_name or f"Item #{item.order_item_id}",
            quantity=item.quantity,
            unit_price=item.unit_price,
            line_total=item.line_total,
        )
        for item, item_name in items_with_name
    ]

    return OrderResponse(
        order_id=order.order_id,
        customer_id=order.customer_id,
        restaurant_id=order.restaurant_id,
        rider_id=order.rider_id,
        order_status=order.order_status,
        subtotal=order.subtotal,
        gst_amount=order.gst_amount,
        delivery_charge=order.delivery_charge,
        discount_amount=order.discount_amount,
        total_amount=order.total_amount,
        cancellation_status=order.cancellation_status,
        delivery_eta=order.delivery_eta,
        created_at=order.created_at,
        updated_at=order.updated_at,
        items=items_res,
    )


@router.patch("/orders/{order_id}/accept", response_model=OrderResponse)
def accept_order(
    order_id: str,
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    restaurant = (
        db.query(Restaurant)
        .filter(
            Restaurant.owner_id == owner.id,
            Restaurant.is_deleted.is_(False),
        )
        .first()
    )

    if not restaurant:
        raise HTTPException(
            status_code=404,
            detail="Restaurant not found",
        )

    avail = get_restaurant_availability(db, restaurant.id)
    if avail["status"] == "OFFLINE":
        raise HTTPException(
            status_code=409,
            detail="Restaurant is currently offline and cannot accept orders",
        )

    if avail["status"] == "PAUSED":
        raise HTTPException(
            status_code=409,
            detail="Restaurant ordering is currently paused. Please resume orders to accept new orders.",
        )

    order = (
        db.query(Order)
        .filter(
            Order.order_id == order_id,
            Order.restaurant_id == restaurant.id,
            Order.is_deleted.is_(False),
        )
        .first()
    )

    if not order:
        raise HTTPException(
            status_code=404,
            detail="Order not found",
        )

    today_start, tomorrow_start = _get_today_range()
    if order.created_at < today_start or order.created_at >= tomorrow_start:
        raise HTTPException(
            status_code=400,
            detail="Only orders placed on the current day can be accepted.",
        )

    if order.order_status == "ACCEPTED":
        return get_restaurant_order(
            order_id=order_id,
            db=db,
            owner=owner,
        )

    if order.order_status != "ORDERED":
        raise HTTPException(
            status_code=400,
            detail=f"Order cannot be accepted from status {order.order_status}",
        )

    now = datetime.now(timezone.utc)
    order.order_status = "ACCEPTED"
    order.updated_at = now
    order.last_updated_date = today_start.date()
    order.last_updated_time = now.time()

    db.commit()
    db.refresh(order)
    notify_order_status_change(
        order_id=str(order.order_id),
        customer_id=str(order.customer_id) if order.customer_id else None,
        status="ACCEPTED",
        title="Order Accepted",
        message="Your order has been accepted by the restaurant!",
        order_number=getattr(order, "order_number", None) or f"ORD-{str(order.order_id)[:8]}",
    )

    _dispatch_customer_status_push(db, order, "ORDER_ACCEPTED")

    return get_restaurant_order(
        order_id=order_id,
        db=db,
        owner=owner,
    )


@router.patch("/orders/{order_id}/reject", response_model=OrderResponse)
def reject_order(
    order_id: str,
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    restaurant = (
        db.query(Restaurant)
        .filter(
            Restaurant.owner_id == owner.id,
            Restaurant.is_deleted.is_(False),
        )
        .first()
    )

    if not restaurant:
        raise HTTPException(status_code=404, detail="Restaurant not found")

    avail = get_restaurant_availability(db, restaurant.id)
    if avail["status"] == "OFFLINE":
        raise HTTPException(
            status_code=409,
            detail="Restaurant is currently offline and cannot process orders",
        )

    order = (
        db.query(Order)
        .filter(
            Order.order_id == order_id,
            Order.restaurant_id == restaurant.id,
            Order.is_deleted.is_(False),
        )
        .first()
    )

    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    today_start, tomorrow_start = _get_today_range()
    if order.created_at < today_start or order.created_at >= tomorrow_start:
        raise HTTPException(
            status_code=400,
            detail="Only orders placed on the current day can be rejected.",
        )

    if order.order_status != "ORDERED":
        raise HTTPException(
            status_code=400,
            detail=f"Order cannot be rejected from status {order.order_status}",
        )

    now = datetime.now(timezone.utc)
    order.order_status = "REJECTED"
    order.updated_at = now
    order.last_updated_date = today_start.date()
    order.last_updated_time = now.time()

    db.commit()
    db.refresh(order)
    notify_order_status_change(
        order_id=str(order.order_id),
        customer_id=str(order.customer_id) if order.customer_id else None,
        status="REJECTED",
        title="Order Rejected",
        message="Unfortunately, the restaurant could not accept your order.",
        order_number=getattr(order, "order_number", None) or f"ORD-{str(order.order_id)[:8]}",
    )

    _dispatch_customer_status_push(db, order, "ORDER_REJECTED")

    return get_restaurant_order(order_id, db, owner)


@router.patch("/orders/{order_id}/preparing", response_model=OrderResponse)
def mark_order_preparing(
    order_id: str,
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    restaurant = (
        db.query(Restaurant)
        .filter(
            Restaurant.owner_id == owner.id,
            Restaurant.is_deleted.is_(False),
        )
        .first()
    )

    if not restaurant:
        raise HTTPException(status_code=404, detail="Restaurant not found")

    avail = get_restaurant_availability(db, restaurant.id)
    if avail["status"] == "OFFLINE":
        raise HTTPException(
            status_code=409,
            detail="Restaurant is currently offline and cannot process orders",
        )

    order = (
        db.query(Order)
        .filter(
            Order.order_id == order_id,
            Order.restaurant_id == restaurant.id,
            Order.is_deleted.is_(False),
        )
        .first()
    )

    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    today_start, tomorrow_start = _get_today_range()
    if order.created_at < today_start or order.created_at >= tomorrow_start:
        raise HTTPException(
            status_code=400,
            detail="Only orders placed on the current day can be prepared.",
        )

    if order.order_status == "PREPARING":
        return get_restaurant_order(order_id, db, owner)

    if order.order_status != "ACCEPTED":
        raise HTTPException(
            status_code=400,
            detail=f"Order cannot be marked preparing from status {order.order_status}",
        )

    now = datetime.now(timezone.utc)
    order.order_status = "PREPARING"
    order.updated_at = now
    order.last_updated_date = today_start.date()
    order.last_updated_time = now.time()

    db.commit()
    db.refresh(order)
    notify_order_status_change(
        order_id=str(order.order_id),
        customer_id=str(order.customer_id) if order.customer_id else None,
        status="PREPARING",
        title="Preparation Started",
        message="Your food is being prepared by the chef!",
        order_number=getattr(order, "order_number", None) or f"ORD-{str(order.order_id)[:8]}",
    )

    _dispatch_customer_status_push(db, order, "PREPARING")

    return get_restaurant_order(order_id, db, owner)


@router.patch("/orders/{order_id}/ready", response_model=OrderResponse)
def mark_order_ready(
    order_id: str,
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    restaurant = (
        db.query(Restaurant)
        .filter(
            Restaurant.owner_id == owner.id,
            Restaurant.is_deleted.is_(False),
        )
        .first()
    )

    if not restaurant:
        raise HTTPException(status_code=404, detail="Restaurant not found")

    avail = get_restaurant_availability(db, restaurant.id)
    if avail["status"] == "OFFLINE":
        raise HTTPException(
            status_code=409,
            detail="Restaurant is currently offline and cannot process orders",
        )

    order = (
        db.query(Order)
        .filter(
            Order.order_id == order_id,
            Order.restaurant_id == restaurant.id,
            Order.is_deleted.is_(False),
        )
        .first()
    )

    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    today_start, tomorrow_start = _get_today_range()
    if order.created_at < today_start or order.created_at >= tomorrow_start:
        raise HTTPException(
            status_code=400,
            detail="Only orders placed on the current day can be marked ready.",
        )

    if order.order_status == "READY_FOR_PICKUP":
        return get_restaurant_order(order_id, db, owner)

    if order.order_status != "PREPARING":
        raise HTTPException(
            status_code=400,
            detail=f"Order cannot be marked ready from status {order.order_status}",
        )

    now = datetime.now(timezone.utc)
    order.order_status = "READY_FOR_PICKUP"
    order.updated_at = now
    order.last_updated_date = today_start.date()
    order.last_updated_time = now.time()

    db.commit()
    db.refresh(order)
    notify_order_status_change(
        order_id=str(order.order_id),
        customer_id=str(order.customer_id) if order.customer_id else None,
        status="READY_FOR_PICKUP",
        title="Order Ready",
        message="Your order is packed and ready for delivery partner pickup!",
        order_number=getattr(order, "order_number", None) or f"ORD-{str(order.order_id)[:8]}",
    )

    _dispatch_customer_status_push(db, order, "READY_FOR_PICKUP")

    return get_restaurant_order(order_id, db, owner)


@router.get("/deliveries", response_model=DeliveryListResponse)
def get_restaurant_deliveries(
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    restaurant = (
        db.query(Restaurant)
        .filter(
            Restaurant.owner_id == owner.id,
            Restaurant.is_deleted.is_(False),
        )
        .first()
    )

    if not restaurant:
        return DeliveryListResponse(deliveries=[], total=0)

    avail = get_restaurant_availability(db, restaurant.id)
    today_start, tomorrow_start = _get_today_range()

    active_statuses = [
        "ORDERED",
        "PLACED",
        "ACCEPTED",
        "PREPARING",
        "READY_FOR_PICKUP",
        "PICKED_UP",
    ]
    terminal_statuses = [
        "DELIVERED",
        "COMPLETED",
        "REJECTED",
        "CANCELLED",
        "FAILED",
        "REFUNDED",
    ]

    terminal_today_filter = and_(
        Order.order_status.in_(terminal_statuses),
        or_(
            and_(
                Order.updated_at >= today_start,
                Order.updated_at < tomorrow_start,
                Order.created_at >= today_start - timedelta(hours=24),
            ),
            and_(
                Order.created_at >= today_start,
                Order.created_at < tomorrow_start,
            ),
            and_(
                Order.last_updated_date == today_start.date(),
                Order.created_at >= today_start - timedelta(hours=24),
            ),
        ),
    )

    if avail["status"] == "OFFLINE":
        # When restaurant is offline, no active deliveries exist in lifecycle
        orders = (
            db.query(Order)
            .filter(
                Order.restaurant_id == restaurant.id,
                Order.is_deleted.is_(False),
                terminal_today_filter,
            )
            .order_by(Order.created_at.desc())
            .all()
        )
    else:
        active_today_filter = Order.order_status.in_(active_statuses)
        orders = (
            db.query(Order)
            .filter(
                Order.restaurant_id == restaurant.id,
                Order.is_deleted.is_(False),
                or_(active_today_filter, terminal_today_filter),
            )
            .order_by(Order.created_at.desc())
            .all()
        )

    preloaded = _build_delivery_preloaded_data(orders, db)
    deliveries = [_build_delivery_response(order, db, preloaded=preloaded) for order in orders]
    return DeliveryListResponse(deliveries=deliveries, total=len(deliveries))


@router.get("/deliveries/{order_id}", response_model=DeliveryResponse)
def get_restaurant_delivery(
    order_id: str,
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    restaurant = (
        db.query(Restaurant)
        .filter(
            Restaurant.owner_id == owner.id,
            Restaurant.is_deleted.is_(False),
        )
        .first()
    )

    if not restaurant:
        raise HTTPException(status_code=404, detail="Restaurant not found")

    order = (
        db.query(Order)
        .filter(
            Order.order_id == order_id,
            Order.restaurant_id == restaurant.id,
            Order.is_deleted.is_(False),
        )
        .first()
    )

    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    return _build_delivery_response(order, db)


# ==================================================
# RESTAURANT RIDER LOCATION TRACKING
# ==================================================


@router.get(
    "/deliveries/{order_id}/tracking",
    response_model=RiderTrackingResponse,
)
def get_delivery_tracking(
    order_id: UUID,
    db: Session = Depends(get_db),
    owner=Depends(get_current_owner),
):
    return get_restaurant_rider_tracking(
        db=db,
        owner_id=owner.id,
        order_id=order_id,
    )