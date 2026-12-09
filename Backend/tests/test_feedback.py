import unittest
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api.v1.routes.feedback import get_my_restaurant_feedback
from app.db.database import Base
from app.models.customer_feedback import CustomerFeedback
from app.models.order import Order
from app.models.restaurant import Restaurant
from app.models.restaurant_owner import RestaurantOwner
from app.schemas.feedback import FeedbackResponse


class FeedbackSchemaAndRouteTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
        )
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine)
        self.db = self.Session()

        self.owner_id = uuid4()
        self.restaurant_id = uuid4()

        self.owner = RestaurantOwner(
            id=self.owner_id,
            name="Mounika",
            email="mounika@gmail.com",
            phone="+919876543210",
            password_hash="hashed_pw",
            is_active=True,
            is_verified=True,
        )
        self.db.add(self.owner)

        self.restaurant = Restaurant(
            id=self.restaurant_id,
            owner_id=self.owner_id,
            name="Spice Kitchen",
            description="Fine dining",
            phone="+919876543210",
            email="kitchen@example.com",
            address_line1="123 Road",
            city="Hyderabad",
            postal_code="500001",
            is_active=True,
            is_deleted=False,
        )
        self.db.add(self.restaurant)
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def test_feedback_response_accepts_uuid_order_id(self):
        order_uuid = uuid4()
        resp = FeedbackResponse(
            feedback_id=1,
            order_id=order_uuid,
            rating=5,
            comments="Delicious food!",
            created_at=datetime.now(timezone.utc),
        )
        self.assertEqual(resp.order_id, order_uuid)

    def test_feedback_response_accepts_int_order_id(self):
        resp = FeedbackResponse(
            feedback_id=2,
            order_id=101,
            rating=4,
            comments="Good food",
            created_at=datetime.now(timezone.utc),
        )
        self.assertEqual(resp.order_id, 101)

    def test_get_my_restaurant_feedback_with_uuid_order_id(self):
        order_uuid = uuid4()

        # Add customer feedback with UUID order_id
        feedback = CustomerFeedback(
            feedback_id=10,
            order_id=order_uuid,
            customer_id=1,
            rating=5,
            comments="Best biryani ever!",
            created_at=datetime.now(timezone.utc),
            is_active=True,
            is_deleted=False,
            restaurant_id=self.restaurant_id,
        )
        self.db.add(feedback)
        self.db.commit()

        result = get_my_restaurant_feedback(
            db=self.db,
            current_owner=self.owner,
        )

        self.assertEqual(result.total_reviews, 1)
        self.assertEqual(result.average_rating, 5.0)
        self.assertEqual(len(result.reviews), 1)
        self.assertEqual(result.reviews[0].feedback_id, 10)
        self.assertEqual(result.reviews[0].order_id, order_uuid)

    def test_get_my_restaurant_feedback_with_linked_order(self):
        order_uuid = uuid4()

        # Create Order record with matching UUID id
        order = Order(
            id=str(order_uuid),
            order_id=order_uuid,
            customer_id=1,
            restaurant_id=self.restaurant_id,
            order_status="DELIVERED",
            subtotal=500.0,
            gst_amount=25.0,
            delivery_charge=40.0,
            discount_amount=0.0,
            total_amount=565.0,
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        self.db.add(order)

        # Add customer feedback referencing the order UUID
        feedback = CustomerFeedback(
            feedback_id=11,
            order_id=order_uuid,
            customer_id=1,
            rating=4,
            comments="Quick delivery",
            created_at=datetime.now(timezone.utc),
            is_active=True,
            is_deleted=False,
            restaurant_id=self.restaurant_id,
        )
        self.db.add(feedback)
        self.db.commit()

        result = get_my_restaurant_feedback(
            db=self.db,
            current_owner=self.owner,
        )

        self.assertEqual(result.total_reviews, 1)
        self.assertEqual(len(result.reviews), 1)
        self.assertEqual(result.reviews[0].feedback_id, 11)
        # Should resolve to friendly integer order_id 2024
        self.assertEqual(result.reviews[0].order_id, order_uuid)


if __name__ == "__main__":
    unittest.main()
