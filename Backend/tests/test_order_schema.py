import unittest
from datetime import datetime, timezone
from decimal import Decimal
from uuid import uuid4

from app.schemas.delivery import AssignmentInfo, CustomerInfo, DeliveryResponse
from app.schemas.order import OrderItemResponse, OrderResponse


class OrderAndDeliverySchemaTests(unittest.TestCase):
    def test_order_response_with_uuid_order_id(self):
        uid = uuid4()
        now = datetime.now(timezone.utc)
        order = OrderResponse(
            order_id=uid,
            customer_id=10,
            order_status="ORDERED",
            subtotal=Decimal("250.00"),
            gst_amount=Decimal("12.50"),
            delivery_charge=Decimal("40.00"),
            discount_amount=Decimal("0.00"),
            total_amount=Decimal("302.50"),
            created_at=now,
        )
        self.assertEqual(order.order_id, uid)

    def test_order_response_with_int_order_id(self):
        now = datetime.now(timezone.utc)
        order = OrderResponse(
            order_id=1234,
            customer_id=10,
            order_status="ORDERED",
            subtotal=Decimal("250.00"),
            gst_amount=Decimal("12.50"),
            delivery_charge=Decimal("40.00"),
            discount_amount=Decimal("0.00"),
            total_amount=Decimal("302.50"),
            created_at=now,
        )
        self.assertEqual(order.order_id, 1234)

    def test_delivery_response_with_uuid_order_id(self):
        uid = uuid4()
        now = datetime.now(timezone.utc)
        order = OrderResponse(
            order_id=uid,
            customer_id=10,
            order_status="ORDERED",
            subtotal=Decimal("250.00"),
            gst_amount=Decimal("12.50"),
            delivery_charge=Decimal("40.00"),
            discount_amount=Decimal("0.00"),
            total_amount=Decimal("302.50"),
            created_at=now,
        )
        delivery = DeliveryResponse(
            id=f"del-{uid}",
            short_id="DLV0001",
            order_id=uid,
            order_short_id=f"ORD-{str(uid)[:8]}",
            stage="WAITING_FOR_PARTNER",
            order=order,
            customer=CustomerInfo(customer_id=10, name="Jane Doe"),
            delivery_status="WAITING",
        )
        self.assertEqual(delivery.order_id, uid)


if __name__ == "__main__":
    unittest.main()

