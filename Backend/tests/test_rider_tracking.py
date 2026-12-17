import unittest
from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.models.customer_feedback import CustomerFeedback  # noqa: F401 registers SQLite INET compile rule
from app.models.delivery_partner import DeliveryPartner
from app.models.delivery_partner_assignment import DeliveryPartnerAssignment
from app.models.order import Order
from app.models.order_tracking import OrderTracking
from app.models.restaurant import Restaurant
from app.services.rider_tracking import get_restaurant_rider_tracking


class RiderTrackingTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Restaurant.__table__.create(self.engine)
        Order.__table__.create(self.engine)
        DeliveryPartner.__table__.create(self.engine)
        DeliveryPartnerAssignment.__table__.create(self.engine)
        OrderTracking.__table__.create(self.engine)
        self.db = sessionmaker(bind=self.engine)()

        self.owner_id = uuid4()
        self.restaurant_id = uuid4()
        self.order_id = uuid4()
        self.order_pk = str(self.order_id)

        self.db.add(
            Restaurant(
                id=self.restaurant_id,
                owner_id=self.owner_id,
                name="Tracking Kitchen",
                phone="+919876543210",
                email="track@example.com",
                address_line1="Road 1",
                city="Hyderabad",
                state="Telangana",
                postal_code="500034",
                latitude=Decimal("17.4400"),
                longitude=Decimal("78.3489"),
                is_deleted=False,
                is_active=True,
            )
        )
        self.db.add(
            Order(
                id=self.order_pk,
                order_id=self.order_id,
                order_number="ORD-TRACK-1",
                customer_id=1,
                restaurant_id=self.restaurant_id,
                rider_id=501,
                order_status="PREPARING",
                subtotal=Decimal("200.00"),
                total_amount=Decimal("240.00"),
                is_deleted=False,
            )
        )
        self.db.add(
            OrderTracking(
                id=str(uuid4()),
                order_id=self.order_pk,
                rider_id=501,
                latitude=17.4410,
                longitude=78.3495,
                status_update="ACCEPTED:GPS",
                recorded_at=datetime.now(timezone.utc),
            )
        )
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_matching_partner_rider_exposes_live_tracking(self):
        partner = DeliveryPartner(partner_id=10, rider_id=501, full_name="Rider A")
        assignment = DeliveryPartnerAssignment(
            assignment_id=100,
            partner_id=10,
            order_id=self.order_id,
            assignment_status="ACCEPTED",
        )
        self.db.add_all([partner, assignment])
        self.db.commit()

        with patch(
            "app.services.rider_tracking.get_location_freshness",
            return_value=("LIVE", 2.0),
        ):
            result = get_restaurant_rider_tracking(self.db, self.owner_id, self.order_id)
        self.assertTrue(result["tracking_enabled"])
        self.assertEqual(result["tracking_status"], "LIVE")
        self.assertTrue(result["is_live"])
        self.assertEqual(result["rider"]["rider_id"], 501)

    def test_mismatched_partner_rider_returns_unavailable(self):
        partner = DeliveryPartner(partner_id=11, rider_id=999, full_name="Rider B")
        assignment = DeliveryPartnerAssignment(
            assignment_id=101,
            partner_id=11,
            order_id=self.order_id,
            assignment_status="ACCEPTED",
        )
        self.db.add_all([partner, assignment])
        self.db.commit()

        result = get_restaurant_rider_tracking(self.db, self.owner_id, self.order_id)
        self.assertFalse(result["tracking_enabled"])
        self.assertEqual(result["tracking_status"], "UNAVAILABLE")
        self.assertIsNone(result["rider"])
        self.assertEqual(result["message"], "Delivery partner and rider assignment mismatch.")

    def test_partner_without_rider_id_returns_unavailable(self):
        partner = DeliveryPartner(partner_id=12, rider_id=None, full_name="Rider C")
        assignment = DeliveryPartnerAssignment(
            assignment_id=102,
            partner_id=12,
            order_id=self.order_id,
            assignment_status="ASSIGNED",
        )
        self.db.add_all([partner, assignment])
        self.db.commit()

        result = get_restaurant_rider_tracking(self.db, self.owner_id, self.order_id)
        self.assertFalse(result["tracking_enabled"])
        self.assertEqual(result["tracking_status"], "UNAVAILABLE")
        self.assertEqual(result["message"], "Delivery partner and rider assignment mismatch.")


if __name__ == "__main__":
    unittest.main()
