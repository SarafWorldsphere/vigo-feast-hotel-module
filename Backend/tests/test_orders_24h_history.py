import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import Column, Date, DateTime, Integer, Numeric, String, Time, BigInteger, Boolean, create_engine
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import declarative_base, sessionmaker

from app.api.v1.routes import order as order_routes
from app.models.menu_item import MenuItem
from app.models.order import Order
from app.models.order_item import OrderItem
from app.models.restaurant import Restaurant
from app.models.restaurant_owner import RestaurantOwner


class Order24HourHistoryTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
        )
        RestaurantOwner.__table__.create(self.engine)
        Restaurant.__table__.create(self.engine)
        MenuItem.__table__.create(self.engine)

        # Create minimal vgf_orders + vgf_order_items tables without Postgres nextval server_default
        with self.engine.begin() as conn:
            conn.exec_driver_sql(
                """
                CREATE TABLE vgf_orders (
                    id VARCHAR NOT NULL,
                    order_id UUID NOT NULL PRIMARY KEY,
                    order_number VARCHAR(100) NOT NULL,
                    customer_id BIGINT NOT NULL,
                    restaurant_id UUID,
                    rider_id BIGINT,
                    order_status VARCHAR(50) NOT NULL,
                    subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0,
                    gst_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
                    delivery_charge NUMERIC(10, 2) NOT NULL DEFAULT 0,
                    discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
                    total_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
                    cancellation_status VARCHAR(50),
                    delivery_eta DATETIME,
                    offer_id BIGINT,
                    commission_rate NUMERIC(5, 4),
                    commission_amount NUMERIC(10, 2),
                    commission_tax_rate NUMERIC(5, 4),
                    commission_tax_amount NUMERIC(10, 2),
                    restaurant_discount_amount NUMERIC(10, 2),
                    platform_discount_amount NUMERIC(10, 2),
                    other_fee_amount NUMERIC(10, 2),
                    financial_finalized_at DATETIME,
                    created_at DATETIME NOT NULL,
                    updated_at DATETIME NOT NULL,
                    franchisee_id UUID,
                    added_by VARCHAR(100),
                    added_date DATE,
                    added_time TIME,
                    added_ip VARCHAR(45),
                    last_updated_by VARCHAR(100),
                    last_updated_date DATE,
                    last_updated_time TIME,
                    last_updated_ip VARCHAR(45),
                    is_active BOOLEAN DEFAULT 1,
                    is_deleted BOOLEAN DEFAULT 0
                )
                """
            )
        OrderItem.__table__.create(self.engine)

        self.db = sessionmaker(bind=self.engine)()
        self.owner_id = uuid4()
        self.restaurant_id = uuid4()

        self.db.add(
            RestaurantOwner(
                id=self.owner_id,
                name="Owner",
                email="owner@test.com",
                phone="+919876543210",
                password_hash="hash",
                is_active=True,
                is_verified=True,
            )
        )
        self.db.add(
            Restaurant(
                id=self.restaurant_id,
                owner_id=self.owner_id,
                name="Test Kitchen",
                phone="+919876543210",
                email="kitchen@test.com",
                address_line1="Road 1",
                city="Hyderabad",
                state="Telangana",
                postal_code="500034",
                is_active=True,
                is_deleted=False,
            )
        )
        self.db.commit()
        self.owner = SimpleNamespace(id=self.owner_id)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_get_restaurant_orders_includes_delivered_within_24h_and_excludes_older(self):
        now = datetime.now(timezone.utc)
        recent_id = uuid4()
        old_id = uuid4()

        self.db.add_all(
            [
                Order(
                    id=str(recent_id),
                    order_id=recent_id,
                    order_number="ORD-RECENT",
                    customer_id=58,
                    restaurant_id=self.restaurant_id,
                    order_status="DELIVERED",
                    subtotal=Decimal("100.00"),
                    gst_amount=Decimal("5.00"),
                    delivery_charge=Decimal("20.00"),
                    discount_amount=Decimal("0.00"),
                    total_amount=Decimal("125.00"),
                    created_at=now - timedelta(hours=25),
                    updated_at=now - timedelta(hours=20),
                    is_deleted=False,
                ),
                Order(
                    id=str(old_id),
                    order_id=old_id,
                    order_number="ORD-OLD",
                    customer_id=58,
                    restaurant_id=self.restaurant_id,
                    order_status="DELIVERED",
                    subtotal=Decimal("100.00"),
                    gst_amount=Decimal("5.00"),
                    delivery_charge=Decimal("20.00"),
                    discount_amount=Decimal("0.00"),
                    total_amount=Decimal("125.00"),
                    created_at=now - timedelta(hours=30),
                    updated_at=now - timedelta(hours=26),
                    is_deleted=False,
                ),
            ]
        )
        self.db.commit()

        with patch("app.api.v1.routes.order.get_restaurant_availability", return_value={"status": "ONLINE"}):
            res = order_routes.get_restaurant_orders(db=self.db, owner=self.owner)

        returned_ids = {str(o.order_id) for o in res.orders}
        self.assertIn(str(recent_id), returned_ids)
        self.assertNotIn(str(old_id), returned_ids)


if __name__ == "__main__":
    unittest.main()
