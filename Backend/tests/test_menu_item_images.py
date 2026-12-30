import unittest
from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import MagicMock, patch
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api.v1.routes.menu import (
    MenuItemImageUpdateRequest,
    add_menu_item_image,
    create_menu_item,
    delete_category,
    delete_menu_item,
    delete_menu_item_image,
    list_menu_items,
)
from app.models.customer_feedback import CustomerFeedback  # registers SQLite INET compile rule
from app.models.media_upload import MediaUpload
from app.models.menu_category import MenuCategory
from app.models.menu_item import MenuItem
from app.models.menu_item_image import MenuItemImage
from app.models.offer import Offer, OfferItem
from app.models.order_item import OrderItem
from app.models.restaurant import Restaurant
from app.schemas.menu import MenuItemCreateRequest
from app.services import s3_service


class MenuItemMultiImageEndpointTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Restaurant.__table__.create(self.engine)
        MenuCategory.__table__.create(self.engine)
        MenuItem.__table__.create(self.engine)
        MenuItemImage.__table__.create(self.engine)
        MediaUpload.__table__.create(self.engine)
        Offer.__table__.create(self.engine)
        OfferItem.__table__.create(self.engine)
        OrderItem.__table__.create(self.engine)
        self.db = sessionmaker(bind=self.engine)()

        self.owner_id = uuid4()
        self.restaurant_id = uuid4()
        self.category_id = uuid4()

        self.restaurant = Restaurant(
            id=self.restaurant_id,
            owner_id=self.owner_id,
            name="Vigo Feast Kitchen",
            description="Authentic cuisine",
            phone="+919876543210",
            email="kitchen@example.com",
            address_line1="Road 12, Banjara Hills",
            city="Hyderabad",
            state="Telangana",
            postal_code="500034",
            is_deleted=False,
            is_active=True,
        )
        self.db.add(self.restaurant)

        self.category = MenuCategory(
            id=self.category_id,
            restaurant_id=self.restaurant_id,
            name="Starters",
            display_order=1,
            is_active=True,
            is_deleted=False,
        )
        self.db.add(self.category)
        self.db.commit()

        self.owner_mock = MagicMock()
        self.owner_mock.id = self.owner_id
        self.owner_mock.owner_id = self.owner_id

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def _create_confirmed_upload(self, ext: str = "jpg") -> str:
        key = f"restaurants/{self.restaurant_id}/menu/{uuid4()}.{ext}"
        self.db.add(
            MediaUpload(
                restaurant_id=self.restaurant_id,
                object_key=key,
                media_type="MENU_IMAGE",
                content_type=f"image/{'jpeg' if ext == 'jpg' else ext}",
                file_size_bytes=12345,
                status="CONFIRMED",
                confirmed_at=datetime.now(timezone.utc),
            )
        )
        self.db.commit()
        return key

    def test_create_list_and_delete_multi_image_promotes_next_cover(self):
        k1 = self._create_confirmed_upload("jpg")
        k2 = self._create_confirmed_upload("png")
        k3 = self._create_confirmed_upload("webp")

        created = create_menu_item(
            request=MenuItemCreateRequest(
                category_id=self.category_id,
                name="Paneer Tikka",
                base_price=Decimal("240.00"),
                food_type="VEG",
                preparation_time_minutes=15,
                image_keys=[k1, k2, k3],
            ),
            owner=self.owner_mock,
            db=self.db,
        )

        base = f"https://{s3_service.AWS_S3_BUCKET}.s3.{s3_service.AWS_REGION}.amazonaws.com"
        self.assertEqual(created["image_url"], f"{base}/{k1}")
        self.assertEqual(len(created["images"]), 3)
        self.assertTrue(created["images"][0]["is_primary"])
        self.assertEqual([img["image_url"] for img in created["images"]], [f"{base}/{k1}", f"{base}/{k2}", f"{base}/{k3}"])

        listed = list_menu_items(owner=self.owner_mock, db=self.db)
        self.assertEqual(len(listed), 1)
        self.assertEqual(len(listed[0]["images"]), 3)

        # Delete cover image (k1) -> k2 becomes new cover + primary
        cover_image_id = created["images"][0]["id"]
        mock_s3 = MagicMock()
        with patch.object(s3_service, "_s3", mock_s3):
            del_res = delete_menu_item_image(
                item_id=created["id"],
                image_id=UUID(cover_image_id),
                owner=self.owner_mock,
                db=self.db,
            )

        self.assertTrue(del_res["success"])
        self.assertTrue(del_res["image_deleted"])
        self.assertEqual(del_res["item"]["image_url"], f"{base}/{k2}")
        self.assertEqual(len(del_res["item"]["images"]), 2)
        self.assertTrue(del_res["item"]["images"][0]["is_primary"])
        self.assertEqual(del_res["item"]["images"][0]["display_order"], 0)

        db_item = self.db.query(MenuItem).filter(MenuItem.id == created["id"]).first()
        self.assertEqual(db_item.image_key, k2)
        mock_s3.delete_object.assert_called_once_with(
            Bucket=s3_service.AWS_S3_BUCKET,
            Key=k1,
        )

    def test_add_menu_item_image_enforces_limit_of_4_and_preserves_legacy_cover(self):
        legacy_key = self._create_confirmed_upload("jpg")
        legacy_item = MenuItem(
            id=uuid4(),
            restaurant_id=self.restaurant_id,
            category_id=self.category_id,
            name="Legacy Biryani",
            base_price=Decimal("300.00"),
            food_type="NON_VEG",
            preparation_time_minutes=20,
            image_key=legacy_key,
            availability_status="AVAILABLE",
            is_active=True,
            is_deleted=False,
        )
        self.db.add(legacy_item)
        self.db.commit()

        k2 = self._create_confirmed_upload("png")
        k3 = self._create_confirmed_upload("webp")
        k4 = self._create_confirmed_upload("jpg")
        k5 = self._create_confirmed_upload("jpg")

        res2 = add_menu_item_image(
            item_id=legacy_item.id,
            request=MenuItemImageUpdateRequest(object_key=k2),
            owner=self.owner_mock,
            db=self.db,
        )
        self.assertEqual(len(res2["images"]), 2)
        base = f"https://{s3_service.AWS_S3_BUCKET}.s3.{s3_service.AWS_REGION}.amazonaws.com"
        self.assertEqual(res2["image_url"], f"{base}/{legacy_key}")

        add_menu_item_image(
            item_id=legacy_item.id,
            request=MenuItemImageUpdateRequest(object_key=k3),
            owner=self.owner_mock,
            db=self.db,
        )
        res4 = add_menu_item_image(
            item_id=legacy_item.id,
            request=MenuItemImageUpdateRequest(object_key=k4),
            owner=self.owner_mock,
            db=self.db,
        )
        self.assertEqual(len(res4["images"]), 4)

        with self.assertRaises(HTTPException) as ctx:
            add_menu_item_image(
                item_id=legacy_item.id,
                request=MenuItemImageUpdateRequest(object_key=k5),
                owner=self.owner_mock,
                db=self.db,
            )
        self.assertEqual(ctx.exception.status_code, 400)

    def test_delete_menu_item_and_delete_category_clean_up_all_multi_images(self):
        k1 = self._create_confirmed_upload("jpg")
        k2 = self._create_confirmed_upload("png")
        shared_k = self._create_confirmed_upload("webp")

        item1 = create_menu_item(
            request=MenuItemCreateRequest(
                category_id=self.category_id,
                name="Item One",
                base_price=Decimal("150.00"),
                food_type="VEG",
                preparation_time_minutes=10,
                image_keys=[k1, k2, shared_k],
            ),
            owner=self.owner_mock,
            db=self.db,
        )
        # Keep shared_k active on another item in a second category
        other_cat = MenuCategory(
            id=uuid4(),
            restaurant_id=self.restaurant_id,
            name="Specials",
            display_order=2,
            is_active=True,
            is_deleted=False,
        )
        self.db.add(other_cat)
        self.db.commit()

        create_menu_item(
            request=MenuItemCreateRequest(
                category_id=other_cat.id,
                name="Item Two",
                base_price=Decimal("200.00"),
                food_type="VEG",
                preparation_time_minutes=12,
                image_keys=[shared_k],
            ),
            owner=self.owner_mock,
            db=self.db,
        )

        mock_s3 = MagicMock()
        with patch.object(s3_service, "_s3", mock_s3):
            res = delete_menu_item(
                item_id=item1["id"],
                owner=self.owner_mock,
                db=self.db,
            )

        self.assertTrue(res["deleted_from_db"])
        self.assertTrue(res["image_deleted"])
        deleted_keys = [c.kwargs["Key"] for c in mock_s3.delete_object.call_args_list]
        self.assertEqual(set(deleted_keys), {k1, k2})
        self.assertNotIn(shared_k, deleted_keys)

        # Now deleting other_cat deletes shared_k from S3 too
        mock_s3.reset_mock()
        with patch.object(s3_service, "_s3", mock_s3):
            cat_res = delete_category(
                category_id=other_cat.id,
                owner=self.owner_mock,
                db=self.db,
            )
        self.assertEqual(cat_res["images_deleted"], 1)
        mock_s3.delete_object.assert_called_once_with(
            Bucket=s3_service.AWS_S3_BUCKET,
            Key=shared_k,
        )


if __name__ == "__main__":
    unittest.main()
