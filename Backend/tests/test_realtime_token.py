import os
import unittest
from unittest.mock import MagicMock, patch
from uuid import uuid4

from fastapi import HTTPException, Response
from jose import jwt
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api.v1.routes.realtime import create_realtime_token
from app.main import app as fastapi_app
from app.models.customer_feedback import CustomerFeedback  # noqa: F401 registers SQLite INET compile rule
from app.models.restaurant import Restaurant


class RealtimeTokenTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Restaurant.__table__.create(self.engine)
        self.db = sessionmaker(bind=self.engine)()

        self.owner_id = uuid4()
        self.restaurant_id = uuid4()
        self.db.add(
            Restaurant(
                id=self.restaurant_id,
                owner_id=self.owner_id,
                name="Realtime Kitchen",
                phone="+919876543210",
                email="rt@example.com",
                address_line1="Road 1",
                city="Hyderabad",
                state="Telangana",
                postal_code="500034",
                is_deleted=False,
                is_active=True,
            )
        )
        self.db.commit()

        self.owner = MagicMock()
        self.owner.id = self.owner_id

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_route_is_mounted_at_api_v1_realtime_token(self):
        paths = fastapi_app.openapi()["paths"]
        self.assertIn("/api/v1/realtime/token", paths)
        self.assertIn("post", paths["/api/v1/realtime/token"])

    def test_returns_503_when_secret_missing(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("REALTIME_TOKEN_SECRET", None)
            with self.assertRaises(HTTPException) as ctx:
                create_realtime_token(response=Response(), owner=self.owner, db=self.db)
            self.assertEqual(ctx.exception.status_code, 503)

    def test_returns_signed_jwt_and_no_store_header(self):
        secret = "unit-test-realtime-secret-key"
        resp = Response()
        with patch.dict(os.environ, {"REALTIME_TOKEN_SECRET": secret}, clear=False):
            data = create_realtime_token(response=resp, owner=self.owner, db=self.db)

        self.assertEqual(resp.headers.get("Cache-Control"), "no-store")
        self.assertEqual(data["expires_in"], 300)
        self.assertEqual(data["restaurant_id"], str(self.restaurant_id))

        decoded = jwt.decode(
            data["token"],
            secret,
            algorithms=["HS256"],
            audience="vigofeast-realtime",
            issuer="vigofeast-restaurant",
        )
        self.assertEqual(decoded["sub"], str(self.owner_id))
        self.assertEqual(decoded["role"], "restaurant")
        self.assertEqual(decoded["restaurant_id"], str(self.restaurant_id))
        self.assertEqual(decoded["rooms"], [f"restaurant:{self.restaurant_id}"])
        self.assertEqual(decoded["type"], "realtime")


if __name__ == "__main__":
    unittest.main()
