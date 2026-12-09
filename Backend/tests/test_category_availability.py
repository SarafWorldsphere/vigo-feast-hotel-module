import unittest
from decimal import Decimal
from unittest.mock import MagicMock
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api.v1.routes.menu import list_categories, update_category_availability
from app.models.customer_feedback import CustomerFeedback  # noqa: F401 registers SQLite INET compile rule
from app.models.menu_category import MenuCategory
from app.models.menu_item import MenuItem
from app.models.restaurant import Restaurant
from app.schemas.menu import CategoryAvailabilityUpdateRequest


class CategoryAvailabilityTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Restaurant.__table__.create(self.engine)
        MenuCategory.__table__.create(self.engine)
        MenuItem.__table__.create(self.engine)
        self.db = sessionmaker(bind=self.engine)()

        self.owner_id = uuid4()
        self.restaurant_id = uuid4()
        self.cat_starters_id = uuid4()
        self.cat_biryani_id = uuid4()

        self.db.add(
            Restaurant(
                id=self.restaurant_id,
                owner_id=self.owner_id,
                name="Test Kitchen",
                phone="+919876543210",
                email="test@example.com",
                address_line1="Road 1",
                city="Hyderabad",
                state="Telangana",
                postal_code="500034",
                is_deleted=False,
                is_active=True,
            )
        )
        self.db.add_all([
            MenuCategory(
                id=self.cat_starters_id,
                restaurant_id=self.restaurant_id,
                name="Starters",
                display_order=1,
                is_active=True,
                is_deleted=False,
            ),
            MenuCategory(
                id=self.cat_biryani_id,
                restaurant_id=self.restaurant_id,
                name="Biryani",
                display_order=2,
                is_active=True,
                is_deleted=False,
            ),
        ])

        self.starter_1 = MenuItem(
            id=uuid4(),
            restaurant_id=self.restaurant_id,
            category_id=self.cat_starters_id,
            name="Paneer Tikka",
            base_price=Decimal("220.00"),
            food_type="VEG",
            preparation_time_minutes=15,
            availability_status="AVAILABLE",
            is_active=True,
            is_deleted=False,
        )
        self.starter_2 = MenuItem(
            id=uuid4(),
            restaurant_id=self.restaurant_id,
            category_id=self.cat_starters_id,
            name="Chicken 65",
            base_price=Decimal("260.00"),
            food_type="NON_VEG",
            preparation_time_minutes=15,
            availability_status="AVAILABLE",
            is_active=True,
            is_deleted=False,
        )
        self.biryani_1 = MenuItem(
            id=uuid4(),
            restaurant_id=self.restaurant_id,
            category_id=self.cat_biryani_id,
            name="Chicken Biryani",
            base_price=Decimal("320.00"),
            food_type="NON_VEG",
            preparation_time_minutes=20,
            availability_status="AVAILABLE",
            is_active=True,
            is_deleted=False,
        )
        self.db.add_all([self.starter_1, self.starter_2, self.biryani_1])
        self.db.commit()

        self.owner_mock = MagicMock()
        self.owner_mock.id = self.owner_id

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_hiding_category_marks_all_its_items_unavailable_in_db(self):
        res = update_category_availability(
            category_id=self.cat_starters_id,
            request=CategoryAvailabilityUpdateRequest(is_active=False),
            owner=self.owner_mock,
            db=self.db,
        )
        self.assertFalse(res.is_active)
        self.assertEqual(res.items_updated, 2)
        self.assertEqual(res.availability_status, "TEMP_UNAVAILABLE")

        self.db.refresh(self.starter_1)
        self.db.refresh(self.starter_2)
        self.db.refresh(self.biryani_1)
        self.assertEqual(self.starter_1.availability_status, "TEMP_UNAVAILABLE")
        self.assertEqual(self.starter_2.availability_status, "TEMP_UNAVAILABLE")
        self.assertEqual(self.biryani_1.availability_status, "AVAILABLE")

        # Category remains listed (with is_active=False) so UI keeps showing EyeOff state after reload
        categories = list_categories(owner=self.owner_mock, db=self.db)
        starters = next(c for c in categories if c.id == self.cat_starters_id)
        self.assertFalse(starters.is_active)

    def test_showing_category_marks_all_its_items_available_in_db(self):
        update_category_availability(
            category_id=self.cat_starters_id,
            request=CategoryAvailabilityUpdateRequest(is_active=False),
            owner=self.owner_mock,
            db=self.db,
        )
        res = update_category_availability(
            category_id=self.cat_starters_id,
            request=CategoryAvailabilityUpdateRequest(is_active=True),
            owner=self.owner_mock,
            db=self.db,
        )
        self.assertTrue(res.is_active)
        self.assertEqual(res.items_updated, 2)
        self.assertEqual(res.availability_status, "AVAILABLE")

        self.db.refresh(self.starter_1)
        self.db.refresh(self.starter_2)
        self.assertEqual(self.starter_1.availability_status, "AVAILABLE")
        self.assertEqual(self.starter_2.availability_status, "AVAILABLE")

    def test_other_owner_cannot_update_category_availability(self):
        other_owner = MagicMock()
        other_owner.id = uuid4()
        with self.assertRaises(HTTPException) as ctx:
            update_category_availability(
                category_id=self.cat_starters_id,
                request=CategoryAvailabilityUpdateRequest(is_active=False),
                owner=other_owner,
                db=self.db,
            )
        self.assertEqual(ctx.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
