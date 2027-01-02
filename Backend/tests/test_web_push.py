import json
import os
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

from fastapi import HTTPException, Response
from pywebpush import WebPushException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api.v1.routes import order as order_routes
from app.api.v1.routes.web_push import (
    get_subscription_status,
    get_vapid_public_key,
    read_push_preferences,
    subscribe_restaurant_push,
    trigger_internal_order_push,
    unsubscribe_restaurant_push,
    write_push_preferences,
)
from app.main import app as fastapi_app
from app.models.customer import Customer
from app.models.customer_feedback import CustomerFeedback  # noqa: F401 registers SQLite INET compile rule
from app.models.offer import Offer  # noqa: F401 registers FK table
from app.models.restaurant import Restaurant
from app.models.restaurant_owner import RestaurantOwner
from app.models.web_push import (
    WebPushCampaign,
    WebPushDeliveryLog,
    WebPushPreference,
    WebPushSubscription,
)
from app.schemas.notifications import (
    InternalOrderPushRequest,
    PushPreferencesUpdateRequest,
    PushSubscribeRequest,
    PushSubscriptionKeys,
    PushUnsubscribeRequest,
)
from app.services.web_push import (
    MAX_PAYLOAD_BYTES,
    send_push_to_customer,
    send_push_to_restaurant,
    validate_push_endpoint,
)


class RestaurantWebPushTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
        )
        RestaurantOwner.__table__.create(self.engine)
        Restaurant.__table__.create(self.engine)
        Customer.__table__.create(self.engine)
        Offer.__table__.create(self.engine)
        WebPushSubscription.__table__.create(self.engine)
        WebPushPreference.__table__.create(self.engine)
        WebPushCampaign.__table__.create(self.engine)
        WebPushDeliveryLog.__table__.create(self.engine)

        self.db = sessionmaker(bind=self.engine)()

        self.owner_id = uuid4()
        self.other_owner_id = uuid4()
        self.restaurant_id = uuid4()
        self.other_restaurant_id = uuid4()
        self.customer_id = 101

        self.owner = RestaurantOwner(
            id=self.owner_id,
            name="Owner One",
            email="owner1@example.com",
            phone="+919876543210",
            password_hash="hash1",
            is_active=True,
            is_verified=True,
        )
        self.other_owner = RestaurantOwner(
            id=self.other_owner_id,
            name="Owner Two",
            email="owner2@example.com",
            phone="+919876543211",
            password_hash="hash2",
            is_active=True,
            is_verified=True,
        )
        self.restaurant = Restaurant(
            id=self.restaurant_id,
            owner_id=self.owner_id,
            name="Kitchen One",
            phone="+919876543210",
            email="k1@example.com",
            address_line1="Road 1",
            city="Hyderabad",
            state="Telangana",
            postal_code="500034",
            is_deleted=False,
            is_active=True,
        )
        self.other_restaurant = Restaurant(
            id=self.other_restaurant_id,
            owner_id=self.other_owner_id,
            name="Kitchen Two",
            phone="+919876543211",
            email="k2@example.com",
            address_line1="Road 2",
            city="Hyderabad",
            state="Telangana",
            postal_code="500034",
            is_deleted=False,
            is_active=True,
        )
        self.customer = Customer(
            customer_id=self.customer_id,
            name="Customer One",
            mobile="+919999999999",
            email="cust1@example.com",
        )
        self.db.add_all(
            [
                self.owner,
                self.other_owner,
                self.restaurant,
                self.other_restaurant,
                self.customer,
            ]
        )
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_routes_registered_in_openapi(self):
        paths = fastapi_app.openapi()["paths"]
        self.assertIn("/api/v1/notifications/vapid-public-key", paths)
        self.assertIn("/api/v1/notifications/subscribe", paths)
        self.assertIn("/api/v1/notifications/unsubscribe", paths)
        self.assertIn("/api/v1/notifications/subscription-status", paths)
        self.assertIn("/api/v1/notifications/preferences", paths)
        self.assertIn("/internal/push/order-event", paths)

    def test_vapid_public_key_endpoint(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("VAPID_PUBLIC_KEY", None)
            with self.assertRaises(HTTPException) as ctx:
                get_vapid_public_key(Response())
            self.assertEqual(ctx.exception.status_code, 503)

        resp = Response()
        with patch.dict(os.environ, {"VAPID_PUBLIC_KEY": "test-pub-key"}, clear=False):
            out = get_vapid_public_key(resp)
        self.assertEqual(out.public_key, "test-pub-key")
        self.assertEqual(resp.headers.get("Cache-Control"), "no-store")

    def test_validate_push_endpoint_ssrf_checks(self):
        invalid_urls = [
            "http://fcm.googleapis.com/fcm/send/abc",
            "https://localhost/push",
            "https://push.local/abc",
            "https://metadata.internal/abc",
            "https://127.0.0.1/push",
            "https://169.254.169.254/latest/meta-data",
            "https://10.0.0.5/push",
            "https://[::1]/push",
            "https://user:pass@fcm.googleapis.com/fcm/send/abc",
        ]
        for bad_url in invalid_urls:
            with self.assertRaises(HTTPException):
                validate_push_endpoint(bad_url)

        valid = "https://fcm.googleapis.com/fcm/send/abc123_XYZ"
        self.assertEqual(validate_push_endpoint(valid), valid)

    def test_multi_device_subscribe_status_and_ownership_isolated_unsubscribe(self):
        ep1 = "https://fcm.googleapis.com/fcm/send/device-one"
        ep2 = "https://fcm.googleapis.com/fcm/send/device-two"

        res1 = subscribe_restaurant_push(
            PushSubscribeRequest(
                endpoint=ep1,
                keys=PushSubscriptionKeys(p256dh="p256dh_key_1", auth="auth_key_1"),
                device_info="Desktop Chrome",
                browser_info="Chrome",
            ),
            db=self.db,
            owner=self.owner,
        )
        res2 = subscribe_restaurant_push(
            PushSubscribeRequest(
                endpoint=ep2,
                keys=PushSubscriptionKeys(p256dh="p256dh_key_2", auth="auth_key_2"),
                device_info="Android Edge",
                browser_info="Edge",
            ),
            db=self.db,
            owner=self.owner,
        )
        self.assertTrue(res1.is_active)
        self.assertTrue(res2.is_active)

        status_res = get_subscription_status(
            endpoint=ep1,
            db=self.db,
            owner=self.owner,
        )
        self.assertTrue(status_res.subscribed)
        self.assertEqual(status_res.active_count, 2)
        self.assertTrue(status_res.endpoint_active)
        dumped = json.dumps([item.model_dump(mode="json") for item in status_res.subscriptions])
        self.assertNotIn("p256dh_key_1", dumped)
        self.assertNotIn("auth_key_1", dumped)

        # Other owner cannot deactivate Owner One's subscription
        cross_unsub = unsubscribe_restaurant_push(
            payload=PushUnsubscribeRequest(subscription_id=res1.subscription_id),
            db=self.db,
            owner=self.other_owner,
        )
        self.assertEqual(cross_unsub.deactivated_count, 0)

        # Owner One deactivates device 1 only
        own_unsub = unsubscribe_restaurant_push(
            payload=PushUnsubscribeRequest(endpoint=ep1),
            db=self.db,
            owner=self.owner,
        )
        self.assertEqual(own_unsub.deactivated_count, 1)

        after_status = get_subscription_status(
            endpoint=ep1,
            db=self.db,
            owner=self.owner,
        )
        self.assertTrue(after_status.subscribed)
        self.assertEqual(after_status.active_count, 1)
        self.assertFalse(after_status.endpoint_active)

    def test_preferences_update_and_enforcement(self):
        defaults = read_push_preferences(db=self.db, owner=self.owner)
        self.assertTrue(defaults.order_updates)
        self.assertTrue(defaults.delivery_updates)

        subscribe_restaurant_push(
            PushSubscribeRequest(
                endpoint="https://fcm.googleapis.com/fcm/send/pref-device",
                keys=PushSubscriptionKeys(p256dh="p256_pref", auth="auth_pref"),
            ),
            db=self.db,
            owner=self.owner,
        )

        updated = write_push_preferences(
            PushPreferencesUpdateRequest(order_updates=False),
            db=self.db,
            owner=self.owner,
        )
        self.assertFalse(updated.order_updates)
        self.assertTrue(updated.delivery_updates)

        with patch.dict(
            os.environ,
            {
                "VAPID_PUBLIC_KEY": "pub",
                "VAPID_PRIVATE_KEY": "priv",
                "VAPID_SUBJECT": "mailto:test@example.com",
                "TESTING": "false",
                "DISABLE_WEB_PUSH": "false",
            },
            clear=False,
        ), patch("app.services.web_push.webpush") as mock_wp:
            res = send_push_to_restaurant(
                restaurant_id=self.restaurant_id,
                event_name="NEW_ORDER",
                order_id="ord-pref-1",
                dedup_key="NEW_ORDER:ord-pref-1",
                db=self.db,
            )

        self.assertEqual(res["sent"], 0)
        self.assertEqual(res["skipped"], 1)
        mock_wp.assert_not_called()

    def test_deduplication_payload_cap_and_410_deactivation(self):
        sub_active = WebPushSubscription(
            role="CUSTOMER",
            customer_id=self.customer_id,
            endpoint="https://fcm.googleapis.com/fcm/send/cust-ok",
            p256dh="cust_p256_ok",
            auth="cust_auth_ok",
            is_active=True,
        )
        sub_expired = WebPushSubscription(
            role="CUSTOMER",
            customer_id=self.customer_id,
            endpoint="https://fcm.googleapis.com/fcm/send/cust-expired",
            p256dh="cust_p256_exp",
            auth="cust_auth_exp",
            is_active=True,
        )
        self.db.add_all([sub_active, sub_expired])
        self.db.commit()

        gone_response = MagicMock()
        gone_response.status_code = 410
        gone_exc = WebPushException("Gone")
        gone_exc.response = gone_response

        ok_response = MagicMock()
        ok_response.status_code = 201

        def side_effect(subscription_info, **kwargs):
            if subscription_info["endpoint"].endswith("cust-expired"):
                raise gone_exc
            return ok_response

        long_body = "x" * 6000
        with patch.dict(
            os.environ,
            {
                "VAPID_PUBLIC_KEY": "pub",
                "VAPID_PRIVATE_KEY": "priv",
                "VAPID_SUBJECT": "mailto:test@example.com",
                "TESTING": "false",
                "DISABLE_WEB_PUSH": "false",
            },
            clear=False,
        ), patch("app.services.web_push.webpush", side_effect=side_effect) as mock_wp:
            first = send_push_to_customer(
                customer_id=self.customer_id,
                event_name="ORDER_ACCEPTED",
                order_id="ord-410",
                dedup_key="ORDER_ACCEPTED:ord-410",
                extra_data={"body": long_body},
                db=self.db,
            )
            # Replay with exact same dedup_key should skip the active sub
            second = send_push_to_customer(
                customer_id=self.customer_id,
                event_name="ORDER_ACCEPTED",
                order_id="ord-410",
                dedup_key="ORDER_ACCEPTED:ord-410",
                extra_data={"body": long_body},
                db=self.db,
            )

        self.assertEqual(first["sent"], 1)
        self.assertEqual(first["expired"], 1)
        self.assertEqual(second["sent"], 0)
        self.assertEqual(second["skipped"], 1)
        self.assertEqual(mock_wp.call_count, 2)

        sent_payload = mock_wp.call_args_list[0].kwargs["data"]
        self.assertLess(len(sent_payload.encode("utf-8")), MAX_PAYLOAD_BYTES)

        self.db.refresh(sub_expired)
        self.db.refresh(sub_active)
        self.assertFalse(sub_expired.is_active)
        self.assertTrue(sub_active.is_active)

    def test_internal_order_event_secret_verification_and_dispatch(self):
        payload = InternalOrderPushRequest(
            event="RIDER_ASSIGNED",
            order_id="ord-int-1",
            role="BOTH",
            customer_id=self.customer_id,
            restaurant_id=self.restaurant_id,
        )

        with patch.dict(os.environ, {"INTERNAL_PUSH_SECRET": "top-secret"}, clear=False):
            with self.assertRaises(HTTPException) as missing_ctx:
                trigger_internal_order_push(payload=payload, x_internal_secret=None, db=self.db)
            self.assertEqual(missing_ctx.exception.status_code, 401)

            with self.assertRaises(HTTPException) as bad_ctx:
                trigger_internal_order_push(payload=payload, x_internal_secret="wrong", db=self.db)
            self.assertEqual(bad_ctx.exception.status_code, 403)

            with patch("app.api.v1.routes.web_push.send_push_to_customer", return_value={"sent": 1}) as mock_cust, \
                 patch("app.api.v1.routes.web_push.send_push_to_restaurant", return_value={"sent": 1}) as mock_rest:
                out = trigger_internal_order_push(
                    payload=payload,
                    x_internal_secret="top-secret",
                    db=self.db,
                )

        self.assertEqual(out["status"], "ok")
        mock_cust.assert_called_once()
        mock_rest.assert_called_once()

    def test_order_status_routes_trigger_customer_web_push_and_survive_push_errors(self):
        order_id = uuid4()
        transitions = [
            ("accept_order", "ORDERED", "ORDER_ACCEPTED"),
            ("mark_order_preparing", "ACCEPTED", "PREPARING"),
            ("mark_order_ready", "PREPARING", "READY_FOR_PICKUP"),
            ("reject_order", "ORDERED", "ORDER_REJECTED"),
        ]

        for fn_name, start_status, expected_event in transitions:
            fake_order = SimpleNamespace(
                order_id=order_id,
                order_number="ORD-888",
                customer_id=self.customer_id,
                restaurant_id=self.restaurant_id,
                order_status=start_status,
                cancellation_status=None,
                created_at=datetime.now(timezone.utc),
                updated_at=None,
            )
            fake_db = MagicMock()
            query_mock = fake_db.query.return_value
            query_mock.filter.return_value.first.side_effect = [self.restaurant, fake_order]

            with patch("app.api.v1.routes.order.get_restaurant_availability", return_value={"status": "ONLINE"}), \
                 patch("app.api.v1.routes.order.notify_order_status_change") as mock_ws, \
                 patch("app.api.v1.routes.order.send_push_to_customer") as mock_push, \
                 patch("app.api.v1.routes.order.get_restaurant_order", return_value={"ok": True}):
                fn = getattr(order_routes, fn_name)
                res = fn(order_id=order_id, db=fake_db, owner=self.owner)

            self.assertEqual(res, {"ok": True})
            fake_db.commit.assert_called_once()
            mock_ws.assert_called_once()
            mock_push.assert_called_once()
            self.assertEqual(mock_push.call_args.kwargs["event_name"], expected_event)
            self.assertEqual(mock_push.call_args.kwargs["customer_id"], self.customer_id)
            self.assertEqual(mock_push.call_args.kwargs["dedup_key"], f"{expected_event}:{order_id}")

        # Verify push failure (mocked pywebpush raising) does not fail accept_order
        fake_order = SimpleNamespace(
            order_id=order_id,
            order_number="ORD-889",
            customer_id=self.customer_id,
            restaurant_id=self.restaurant_id,
            order_status="ORDERED",
            cancellation_status=None,
            created_at=datetime.now(timezone.utc),
            updated_at=None,
        )
        fake_db = MagicMock()
        fake_db.query.return_value.filter.return_value.first.side_effect = [self.restaurant, fake_order]
        self.db.add(
            WebPushSubscription(
                role="CUSTOMER",
                customer_id=self.customer_id,
                endpoint="https://fcm.googleapis.com/fcm/send/cust-err",
                p256dh="cust_p256_err",
                auth="cust_auth_err",
                is_active=True,
            )
        )
        self.db.commit()

        with patch.dict(
            os.environ,
            {
                "VAPID_PUBLIC_KEY": "pub",
                "VAPID_PRIVATE_KEY": "priv",
                "TESTING": "false",
                "DISABLE_WEB_PUSH": "false",
            },
            clear=False,
        ), patch("app.api.v1.routes.order.get_restaurant_availability", return_value={"status": "ONLINE"}), \
             patch("app.services.web_push.webpush", side_effect=RuntimeError("boom")), \
             patch("app.api.v1.routes.order.notify_order_status_change"), \
             patch("app.api.v1.routes.order.get_restaurant_order", return_value={"ok": True}):
            res = order_routes.accept_order(order_id=order_id, db=fake_db, owner=self.owner)
        self.assertEqual(res, {"ok": True})


if __name__ == "__main__":
    unittest.main()
