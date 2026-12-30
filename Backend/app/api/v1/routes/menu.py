from datetime import datetime, timezone
import logging
from typing import Literal
import uuid
from uuid import UUID

from botocore.exceptions import ClientError
from fastapi import APIRouter, Body, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import get_current_owner
from app.db.database import get_db
from app.models.media_upload import MediaUpload
from app.models.menu_category import MenuCategory
from app.models.menu_item import MenuItem
from app.models.menu_item_image import MenuItemImage
from app.models.offer import OfferItem
from app.models.order_item import OrderItem
from app.models.restaurant import Restaurant
from app.models.restaurant_owner import RestaurantOwner
from app.schemas.menu import (
    CategoryAvailabilityResponse,
    CategoryAvailabilityUpdateRequest,
    CategoryCreateRequest,
    CategoryResponse,
    MenuItemAvailabilityUpdateRequest,
    MenuItemCreateRequest,
    MenuItemResponse,
    MenuItemUpdateRequest,
)
from app.services.s3_service import (
    delete_s3_object,
    extract_s3_key,
    generate_public_url,
    generate_upload_url,
    get_object_metadata,
    resolve_media_url,
)

logger = logging.getLogger(__name__)

MAX_MENU_ITEM_IMAGES = 4

router = APIRouter(
    prefix="/menu",
    tags=["Menu Management"],
)


class MenuImageUploadRequest(BaseModel):
    content_type: Literal[
        "image/jpeg",
        "image/png",
        "image/webp",
    ]
    file_size_bytes: int = Field(gt=0, le=5 * 1024 * 1024)


class MenuItemImageUpdateRequest(BaseModel):
    object_key: str


@router.post("/images/upload-url")
def create_menu_image_upload_url(
    request: MenuImageUploadRequest,
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    restaurant = (
        db.query(Restaurant)
        .filter(Restaurant.owner_id == owner.id)
        .first()
    )

    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found",
        )

    extension_by_type = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
    }

    object_key = (
        f"restaurants/{restaurant.id}/menu/"
        f"{uuid.uuid4()}.{extension_by_type[request.content_type]}"
    )

    try:
        upload_url = generate_upload_url(
            object_key=object_key,
            content_type=request.content_type,
        )
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to generate image upload URL",
        )

    upload = MediaUpload(
        restaurant_id=restaurant.id,
        object_key=object_key,
        media_type="MENU_IMAGE",
        content_type=request.content_type,
        file_size_bytes=request.file_size_bytes,
        status="PENDING",
    )

    db.add(upload)
    db.commit()

    return {
        "upload_url": upload_url,
        "object_key": object_key,
        "content_type": request.content_type,
        "expires_in": 300,
    }


@router.post("/images/confirm")
def confirm_menu_image_upload(
    object_key: str | None = None,
    payload: dict | None = Body(None),
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    key = object_key or (payload.get("object_key") if isinstance(payload, dict) else None)
    if not key:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Field 'object_key' is required",
        )

    restaurant = (
        db.query(Restaurant)
        .filter(Restaurant.owner_id == owner.id)
        .first()
    )
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found",
        )

    upload = (
        db.query(MediaUpload)
        .filter(
            MediaUpload.object_key == key,
            MediaUpload.restaurant_id == restaurant.id,
            MediaUpload.media_type == "MENU_IMAGE",
            MediaUpload.status == "PENDING",
        )
        .first()
    )

    if not upload:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Upload record not found or already confirmed",
        )

    try:
        metadata = get_object_metadata(key)
    except ClientError as e:
        error_code = e.response.get("Error", {}).get("Code")
        if error_code in ("404", "NoSuchKey"):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Uploaded image not found in storage",
            )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to verify image with storage service",
        )
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to verify image with storage service",
        )

    content_length = metadata.get("ContentLength", 0)
    if content_length <= 0 or content_length > 5 * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid image file size (must be between 1 byte and 5MB)",
        )

    s3_content_type = metadata.get("ContentType")
    if s3_content_type and s3_content_type != upload.content_type:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Content-Type mismatch: expected {upload.content_type}, got {s3_content_type}",
        )

    upload.file_size_bytes = content_length
    upload.status = "CONFIRMED"
    upload.confirmed_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(upload)

    return {
        "message": "Image upload confirmed successfully",
        "object_key": upload.object_key,
        "image_url": generate_public_url(upload.object_key),
        "media_type": upload.media_type,
        "content_type": upload.content_type,
        "file_size_bytes": upload.file_size_bytes,
        "status": upload.status,
        "confirmed_at": upload.confirmed_at.isoformat() if upload.confirmed_at else None,
    }



@router.post(
    "/categories",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_category(
    request: CategoryCreateRequest,
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    # 1. Derive restaurant from authenticated owner
    restaurant = (
        db.query(Restaurant)
        .filter(Restaurant.owner_id == owner.id)
        .first()
    )

    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found for this owner. Please complete registration first.",
        )

    # 2. Validate & normalize name (strip whitespace)
    trimmed_name = request.name.strip()
    if not trimmed_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Category name cannot be empty",
        )

    # 3. Check duplicate category name within this restaurant (case-insensitive)
    existing_category = (
        db.query(MenuCategory)
        .filter(
            MenuCategory.restaurant_id == restaurant.id,
            MenuCategory.is_deleted.is_(False),
            func.lower(MenuCategory.name) == func.lower(trimmed_name),
        )
        .first()
    )

    if existing_category:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Category '{trimmed_name}' already exists for your restaurant",
        )

    # 4. Automatically determine next display_order
    max_order = (
        db.query(func.max(MenuCategory.display_order))
        .filter(
            MenuCategory.restaurant_id == restaurant.id,
            MenuCategory.is_deleted.is_(False),
        )
        .scalar()
    )
    next_order = (max_order or 0) + 1

    # 5. Insert into vgf_menu_categories
    category = MenuCategory(
        restaurant_id=restaurant.id,
        name=trimmed_name,
        display_order=next_order,
        is_active=True,
        is_deleted=False,
        status="ACTIVE",
    )

    db.add(category)
    db.commit()
    db.refresh(category)

    return category


@router.get(
    "/categories",
    response_model=list[CategoryResponse],
)
def list_categories(
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    # 1. Derive restaurant from authenticated owner
    restaurant = (
        db.query(Restaurant)
        .filter(Restaurant.owner_id == owner.id)
        .first()
    )

    if not restaurant:
        return []

    # 2. Query categories ordered by display_order (include inactive categories so eye toggle persists)
    categories = (
        db.query(MenuCategory)
        .filter(
            MenuCategory.restaurant_id == restaurant.id,
            MenuCategory.is_deleted.is_(False),
        )
        .order_by(MenuCategory.display_order.asc(), MenuCategory.created_at.asc())
        .all()
    )

    return categories


@router.patch(
    "/categories/{category_id}/availability",
    response_model=CategoryAvailabilityResponse,
)
def update_category_availability(
    category_id: UUID,
    request: CategoryAvailabilityUpdateRequest,
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    category = (
        db.query(MenuCategory)
        .join(Restaurant, Restaurant.id == MenuCategory.restaurant_id)
        .filter(
            MenuCategory.id == category_id,
            Restaurant.owner_id == owner.id,
            MenuCategory.is_deleted.is_(False),
        )
        .first()
    )

    if not category:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Category not found for your restaurant.",
        )

    target_availability = "AVAILABLE" if request.is_active else "TEMP_UNAVAILABLE"
    category.is_active = request.is_active
    category.status = "ACTIVE" if request.is_active else "INACTIVE"

    items_updated = (
        db.query(MenuItem)
        .filter(
            MenuItem.category_id == category.id,
            MenuItem.restaurant_id == category.restaurant_id,
            MenuItem.is_deleted.is_(False),
        )
        .update(
            {
                MenuItem.availability_status: target_availability,
                MenuItem.updated_at: datetime.now(timezone.utc),
            },
            synchronize_session=False,
        )
    )

    try:
        db.commit()
        db.refresh(category)
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to update category availability.",
        )

    return CategoryAvailabilityResponse(
        id=category.id,
        name=category.name,
        display_order=category.display_order,
        is_active=category.is_active,
        items_updated=items_updated,
        availability_status=target_availability,
    )


@router.delete(
    "/categories/{category_id}",
    status_code=status.HTTP_200_OK,
)
def delete_category(
    category_id: UUID,
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    # 1. Find category belonging to authenticated owner's restaurant
    category = (
        db.query(MenuCategory)
        .join(Restaurant, Restaurant.id == MenuCategory.restaurant_id)
        .filter(
            MenuCategory.id == category_id,
            Restaurant.owner_id == owner.id,
            MenuCategory.is_deleted.is_(False),
        )
        .first()
    )

    if not category:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Category not found for your restaurant.",
        )

    # 2. Fetch all non-deleted items in this category
    items = (
        db.query(MenuItem)
        .filter(
            MenuItem.category_id == category.id,
            MenuItem.is_deleted.is_(False),
        )
        .all()
    )

    # Collect unique image keys (cover + multi-image gallery) before soft-deleting items
    item_ids = [item.id for item in items]
    image_keys = {
        item.image_key
        for item in items
        if item.image_key
    }
    if item_ids and _has_menu_item_images_table(db):
        extra_keys = (
            db.query(MenuItemImage.object_key)
            .filter(MenuItemImage.menu_item_id.in_(item_ids))
            .all()
        )
        for (obj_key,) in extra_keys:
            if obj_key:
                image_keys.add(obj_key)

    # 3. Soft-delete category
    category.is_deleted = True
    category.is_active = False
    category.status = "DELETED"

    # Soft-delete items belonging to this category
    for item in items:
        item.is_deleted = True
        item.is_active = False

    try:
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Failed to delete category: %s", category_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to delete category.",
        )

    # 4. Clean up S3 images
    logger.info(
        "Initiating S3 image cleanup for category %s. Image keys collected: %s",
        category.id,
        image_keys,
    )
    images_deleted, images_skipped, images_pending = _cleanup_unused_s3_keys(
        db=db,
        restaurant_id=category.restaurant_id,
        raw_keys=image_keys,
    )

    # 5. Return result
    return {
        "message": "Category deleted successfully",
        "id": str(category.id),
        "items_deleted": len(items),
        "images_deleted": images_deleted,
        "images_skipped": images_skipped,
        "image_cleanup_pending": images_pending > 0,
        "images_pending": images_pending,
    }


def _has_menu_item_images_table(db: Session) -> bool:
    """Return True if vgf_menu_item_images exists on the session's active connection."""
    conn = db.connection()
    return bool(inspect(conn).has_table(MenuItemImage.__tablename__))


def _load_item_images_map(
    db: Session,
    item_ids: list[UUID],
) -> dict[UUID, list[MenuItemImage]]:
    """Batch-load ordered MenuItemImage rows keyed by menu_item_id."""
    if not item_ids or not _has_menu_item_images_table(db):
        return {}
    rows = (
        db.query(MenuItemImage)
        .filter(MenuItemImage.menu_item_id.in_(item_ids))
        .order_by(MenuItemImage.display_order.asc(), MenuItemImage.created_at.asc())
        .all()
    )
    grouped: dict[UUID, list[MenuItemImage]] = {}
    for row in rows:
        grouped.setdefault(row.menu_item_id, []).append(row)
    return grouped


def _get_item_images(db: Session, menu_item: MenuItem) -> list[MenuItemImage]:
    """Load ordered MenuItemImage rows for a single menu item."""
    return _load_item_images_map(db, [menu_item.id]).get(menu_item.id, [])


def _validate_confirmed_menu_image(
    db: Session,
    restaurant_id: UUID,
    raw_object_key: str,
) -> str:
    """Verify key belongs to restaurant's menu folder and is confirmed in MediaUpload."""
    object_key = (raw_object_key or "").strip()
    expected_prefix = f"restaurants/{restaurant_id}/menu/"
    if not object_key.startswith(expected_prefix):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid image key for this restaurant.",
        )

    confirmed_upload = (
        db.query(MediaUpload)
        .filter(
            MediaUpload.object_key == object_key,
            MediaUpload.restaurant_id == restaurant_id,
            MediaUpload.media_type == "MENU_IMAGE",
            MediaUpload.status == "CONFIRMED",
        )
        .first()
    )
    if not confirmed_upload:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Image upload must be confirmed before attaching it to a menu item.",
        )
    return object_key


def _sync_primary_image_fields(
    menu_item: MenuItem,
    images: list[MenuItemImage],
) -> list[MenuItemImage]:
    """Re-index display_order and keep MenuItem.image_key synced to the first image."""
    ordered = sorted(images, key=lambda img: (img.display_order, img.created_at or datetime.min.replace(tzinfo=timezone.utc)))
    for idx, img in enumerate(ordered):
        img.display_order = idx
        img.is_primary = idx == 0
    menu_item.image_key = ordered[0].object_key if ordered else None
    return ordered


def _build_candidate_keys(raw_key: str, clean_key: str) -> list[str]:
    """Return deduplicated stored variants of an S3 key for DB lookups."""
    candidates = list(dict.fromkeys(k for k in (raw_key, clean_key) if k))
    if clean_key.startswith("restaurants/"):
        public_url = generate_public_url(clean_key)
        if public_url not in candidates:
            candidates.append(public_url)
    return candidates


def _is_s3_key_in_use(
    db: Session,
    candidate_keys: list[str],
    exclude_item_id: UUID | None = None,
) -> bool:
    """Return True if any active menu item or item image still references candidate_keys."""
    item_query = db.query(MenuItem.id).filter(
        MenuItem.image_key.in_(candidate_keys),
        MenuItem.is_deleted.is_(False),
    )
    if exclude_item_id is not None:
        item_query = item_query.filter(MenuItem.id != exclude_item_id)
    if item_query.first() is not None:
        return True

    if _has_menu_item_images_table(db):
        img_query = (
            db.query(MenuItemImage.id)
            .join(MenuItem, MenuItem.id == MenuItemImage.menu_item_id)
            .filter(
                MenuItemImage.object_key.in_(candidate_keys),
                MenuItem.is_deleted.is_(False),
            )
        )
        if exclude_item_id is not None:
            img_query = img_query.filter(MenuItemImage.menu_item_id != exclude_item_id)
        if img_query.first() is not None:
            return True

    return False


def _cleanup_unused_s3_keys(
    db: Session,
    restaurant_id: UUID,
    raw_keys: set[str] | list[str],
    exclude_item_id: UUID | None = None,
) -> tuple[int, int, int]:
    """Delete unreferenced S3 objects and update MediaUpload tracking rows."""
    images_deleted = 0
    images_skipped = 0
    images_pending = 0
    seen_clean: set[str] = set()

    for raw_key in raw_keys:
        if not raw_key:
            continue
        clean_key = extract_s3_key(raw_key)
        if not clean_key:
            logger.info("Key %r is not an S3 key; skipping S3 deletion.", raw_key)
            images_skipped += 1
            continue
        if clean_key in seen_clean:
            continue
        seen_clean.add(clean_key)

        candidate_keys = _build_candidate_keys(raw_key, clean_key)
        if _is_s3_key_in_use(db, candidate_keys, exclude_item_id=exclude_item_id):
            logger.info(
                "Image key %s is still in use by another active menu item; skipping deletion.",
                clean_key,
            )
            images_skipped += 1
            continue

        upload_records = (
            db.query(MediaUpload)
            .filter(
                MediaUpload.restaurant_id == restaurant_id,
                MediaUpload.object_key.in_(candidate_keys),
            )
            .all()
        )
        try:
            was_deleted = bool(delete_s3_object(clean_key))
            now_utc = datetime.now(timezone.utc)
            for record in upload_records:
                record.status = "DELETED"
                record.deleted_at = now_utc
            db.commit()
            if was_deleted:
                images_deleted += 1
            else:
                images_skipped += 1
        except Exception:
            db.rollback()
            images_pending += 1
            logger.exception("Failed to delete S3 image: %s", clean_key)
            try:
                db.query(MediaUpload).filter(
                    MediaUpload.restaurant_id == restaurant_id,
                    MediaUpload.object_key.in_(candidate_keys),
                ).update(
                    {"status": "DELETION_PENDING"},
                    synchronize_session=False,
                )
                db.commit()
            except Exception:
                db.rollback()
                logger.exception(
                    "Failed to mark MediaUpload as DELETION_PENDING for key %s",
                    clean_key,
                )

    return images_deleted, images_skipped, images_pending


def build_menu_item_response(
    item: MenuItem,
    images: list[MenuItemImage] | None = None,
) -> dict:
    data = MenuItemResponse.model_validate(item).model_dump()
    serialized_images: list[dict] = []

    if images:
        ordered = sorted(
            images,
            key=lambda img: (img.display_order, img.created_at or datetime.min.replace(tzinfo=timezone.utc)),
        )
        for idx, img in enumerate(ordered):
            resolved = resolve_media_url(img.object_key)
            if resolved:
                serialized_images.append(
                    {
                        "id": str(img.id),
                        "image_url": resolved,
                        "display_order": img.display_order,
                        "is_primary": idx == 0,
                    }
                )

    if serialized_images:
        data["images"] = serialized_images
        data["image_url"] = serialized_images[0]["image_url"]
    else:
        fallback_url = resolve_media_url(item.image_key) if item.image_key else None
        data["image_url"] = fallback_url
        data["images"] = (
            [
                {
                    "id": "primary",
                    "image_url": fallback_url,
                    "display_order": 0,
                    "is_primary": True,
                }
            ]
            if fallback_url
            else []
        )
    return data


@router.post(
    "/items",
    response_model=MenuItemResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_menu_item(
    request: MenuItemCreateRequest,
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    # 1. Get restaurant belonging to logged-in owner
    restaurant = (
        db.query(Restaurant)
        .filter(Restaurant.owner_id == owner.id)
        .first()
    )

    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found for this owner. Please complete registration first.",
        )

    # 2. Verify or resolve category belonging to this restaurant
    category = None

    if request.category_id:
        category = (
            db.query(MenuCategory)
            .filter(
                MenuCategory.id == request.category_id,
                MenuCategory.restaurant_id == restaurant.id,
                MenuCategory.is_deleted.is_(False),
            )
            .first()
        )

    if not category and request.category_name:
        trimmed_cat = request.category_name.strip()
        category = (
            db.query(MenuCategory)
            .filter(
                func.lower(MenuCategory.name) == trimmed_cat.lower(),
                MenuCategory.restaurant_id == restaurant.id,
                MenuCategory.is_deleted.is_(False),
            )
            .first()
        )
        # If not found by name, create it for this restaurant
        if not category and trimmed_cat:
            max_cat_order = (
                db.query(func.max(MenuCategory.display_order))
                .filter(
                    MenuCategory.restaurant_id == restaurant.id,
                    MenuCategory.is_deleted.is_(False),
                )
                .scalar()
            ) or 0

            category = MenuCategory(
                restaurant_id=restaurant.id,
                name=trimmed_cat,
                display_order=max_cat_order + 1,
                is_active=True,
                is_deleted=False,
                status="ACTIVE",
            )
            db.add(category)
            db.commit()
            db.refresh(category)

    if not category:
        # Fallback to the first active category of the restaurant, or create a default "Main Course"
        category = (
            db.query(MenuCategory)
            .filter(
                MenuCategory.restaurant_id == restaurant.id,
                MenuCategory.is_active.is_(True),
                MenuCategory.is_deleted.is_(False),
            )
            .order_by(MenuCategory.display_order.asc())
            .first()
        )
        if not category:
            category = MenuCategory(
                restaurant_id=restaurant.id,
                name="Main Course",
                display_order=1,
                is_active=True,
                is_deleted=False,
                status="ACTIVE",
            )
            db.add(category)
            db.commit()
            db.refresh(category)

    ordered_keys: list[str] = []
    if request.image_keys:
        for raw_key in request.image_keys:
            trimmed = raw_key.strip()
            if trimmed and trimmed not in ordered_keys:
                ordered_keys.append(trimmed)
    elif request.image_key and request.image_key.strip():
        ordered_keys.append(request.image_key.strip())

    if len(ordered_keys) > MAX_MENU_ITEM_IMAGES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Maximum {MAX_MENU_ITEM_IMAGES} images are allowed per menu item.",
        )

    validated_keys = [
        _validate_confirmed_menu_image(db, restaurant.id, key)
        for key in ordered_keys
    ]

    # 3. Find the next display order inside this category
    max_order = (
        db.query(func.max(MenuItem.display_order))
        .filter(
            MenuItem.restaurant_id == restaurant.id,
            MenuItem.category_id == category.id,
            MenuItem.is_deleted.is_(False),
        )
        .scalar()
    )

    next_order = (max_order or 0) + 1

    has_images_table = bool(validated_keys) and _has_menu_item_images_table(db)
    new_item_id = uuid.uuid4()

    # 4. Create menu item row in database (first uploaded image is cover)
    menu_item = MenuItem(
        id=new_item_id,
        restaurant_id=restaurant.id,
        category_id=category.id,
        name=request.name,
        description=request.description,
        image_key=validated_keys[0] if validated_keys else None,
        base_price=request.base_price,
        food_type=request.food_type,
        preparation_time_minutes=request.preparation_time_minutes,
        availability_status="AVAILABLE",
        display_order=next_order,
        is_active=True,
        is_deleted=False,
    )

    db.add(menu_item)
    db.flush()

    created_images: list[MenuItemImage] = []
    if has_images_table:
        for idx, key in enumerate(validated_keys):
            img_row = MenuItemImage(
                menu_item_id=menu_item.id,
                restaurant_id=restaurant.id,
                object_key=key,
                display_order=idx,
                is_primary=(idx == 0),
            )
            db.add(img_row)
            created_images.append(img_row)

    db.commit()
    db.refresh(menu_item)

    return build_menu_item_response(menu_item, created_images)


@router.get(
    "/items",
    response_model=list[MenuItemResponse],
)
def list_menu_items(
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    restaurant = (
        db.query(Restaurant)
        .filter(Restaurant.owner_id == owner.id)
        .first()
    )

    if not restaurant:
        return []

    items = (
        db.query(MenuItem)
        .filter(
            MenuItem.restaurant_id == restaurant.id,
            MenuItem.is_deleted.is_(False),
        )
        .order_by(
            MenuItem.display_order.asc(),
            MenuItem.created_at.desc(),
        )
        .all()
    )

    images_map = _load_item_images_map(db, [item.id for item in items])
    return [build_menu_item_response(item, images_map.get(item.id)) for item in items]


@router.patch(
    "/items/{item_id}/availability",
    response_model=MenuItemResponse,
)
def update_menu_item_availability(
    item_id: UUID,
    request: MenuItemAvailabilityUpdateRequest,
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    # 1. Single query: verify item exists and belongs to the authenticated owner's restaurant
    menu_item = (
        db.query(MenuItem)
        .join(Restaurant, Restaurant.id == MenuItem.restaurant_id)
        .filter(
            MenuItem.id == item_id,
            Restaurant.owner_id == owner.id,
            MenuItem.is_deleted.is_(False),
        )
        .first()
    )

    if not menu_item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Menu item not found for your restaurant.",
        )

    # 2. Update availability and commit
    menu_item.availability_status = request.availability_status
    db.commit()

    return build_menu_item_response(menu_item, _get_item_images(db, menu_item))


@router.patch(
    "/items/{item_id}",
    response_model=MenuItemResponse,
)
def update_menu_item(
    item_id: UUID,
    request: MenuItemUpdateRequest,
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    # 1. Find menu item belonging to authenticated owner
    menu_item = (
        db.query(MenuItem)
        .join(Restaurant, Restaurant.id == MenuItem.restaurant_id)
        .filter(
            MenuItem.id == item_id,
            Restaurant.owner_id == owner.id,
            MenuItem.is_deleted.is_(False),
        )
        .first()
    )

    if not menu_item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Menu item not found for your restaurant.",
        )

    # 2. Update category if provided
    if request.category_id:
        category = (
            db.query(MenuCategory)
            .filter(
                MenuCategory.id == request.category_id,
                MenuCategory.restaurant_id == menu_item.restaurant_id,
                MenuCategory.is_deleted.is_(False),
            )
            .first()
        )
        if not category:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Selected category not found.",
            )
        menu_item.category_id = category.id
    elif request.category_name:
        trimmed_cat = request.category_name.strip()
        category = (
            db.query(MenuCategory)
            .filter(
                func.lower(MenuCategory.name) == trimmed_cat.lower(),
                MenuCategory.restaurant_id == menu_item.restaurant_id,
                MenuCategory.is_deleted.is_(False),
            )
            .first()
        )
        if not category and trimmed_cat:
            max_cat_order = (
                db.query(func.max(MenuCategory.display_order))
                .filter(MenuCategory.restaurant_id == menu_item.restaurant_id)
                .scalar()
            )
            category = MenuCategory(
                restaurant_id=menu_item.restaurant_id,
                name=trimmed_cat,
                display_order=(max_cat_order or 0) + 1,
                is_active=True,
                is_deleted=False,
                status="ACTIVE",
            )
            db.add(category)
            db.commit()
            db.refresh(category)
        if category:
            menu_item.category_id = category.id

    # 3. Update other fields if provided
    if request.name is not None:
        menu_item.name = request.name
    if request.description is not None:
        menu_item.description = request.description
    if request.base_price is not None:
        menu_item.base_price = request.base_price
    if request.food_type is not None:
        menu_item.food_type = request.food_type
    if request.preparation_time_minutes is not None:
        menu_item.preparation_time_minutes = request.preparation_time_minutes

    try:
        db.commit()
        db.refresh(menu_item)
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to update menu item.",
        )

    return build_menu_item_response(menu_item, _get_item_images(db, menu_item))


@router.post(
    "/items/{item_id}/images",
    response_model=MenuItemResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_menu_item_image(
    item_id: UUID,
    request: MenuItemImageUpdateRequest,
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    """Attach an additional confirmed S3 menu image to an item (max 4, first = cover)."""
    menu_item = (
        db.query(MenuItem)
        .join(Restaurant, Restaurant.id == MenuItem.restaurant_id)
        .filter(
            MenuItem.id == item_id,
            Restaurant.owner_id == owner.id,
            MenuItem.is_deleted.is_(False),
        )
        .first()
    )
    if not menu_item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Menu item not found for your restaurant.",
        )

    if not _has_menu_item_images_table(db):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Multi-image storage table is not initialized.",
        )

    validated_key = _validate_confirmed_menu_image(
        db=db,
        restaurant_id=menu_item.restaurant_id,
        raw_object_key=request.object_key,
    )

    existing_images = _get_item_images(db, menu_item)

    # Preserve pre-existing legacy cover image row if not yet backfilled into child table
    if not existing_images and menu_item.image_key:
        legacy_key = menu_item.image_key.strip()
        if legacy_key and legacy_key != validated_key:
            legacy_row = MenuItemImage(
                menu_item_id=menu_item.id,
                restaurant_id=menu_item.restaurant_id,
                object_key=legacy_key,
                display_order=0,
                is_primary=True,
            )
            db.add(legacy_row)
            existing_images.append(legacy_row)

    if any(img.object_key == validated_key for img in existing_images):
        return build_menu_item_response(menu_item, existing_images)

    if len(existing_images) >= MAX_MENU_ITEM_IMAGES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Maximum {MAX_MENU_ITEM_IMAGES} images are allowed per menu item.",
        )

    next_order = len(existing_images)
    new_image = MenuItemImage(
        menu_item_id=menu_item.id,
        restaurant_id=menu_item.restaurant_id,
        object_key=validated_key,
        display_order=next_order,
        is_primary=(next_order == 0),
    )
    db.add(new_image)
    existing_images.append(new_image)
    ordered_images = _sync_primary_image_fields(menu_item, existing_images)

    try:
        db.commit()
        db.refresh(menu_item)
        db.refresh(new_image)
    except Exception:
        db.rollback()
        logger.exception("Failed to attach image %s to menu item %s", validated_key, item_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to add menu item image.",
        )

    return build_menu_item_response(menu_item, ordered_images)


@router.delete(
    "/items/{item_id}/images/{image_id}",
    status_code=status.HTTP_200_OK,
)
def delete_menu_item_image(
    item_id: UUID,
    image_id: UUID,
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    """Remove a single image from a menu item, promote the next image to cover, and clean up S3."""
    menu_item = (
        db.query(MenuItem)
        .join(Restaurant, Restaurant.id == MenuItem.restaurant_id)
        .filter(
            MenuItem.id == item_id,
            Restaurant.owner_id == owner.id,
            MenuItem.is_deleted.is_(False),
        )
        .first()
    )
    if not menu_item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Menu item not found for your restaurant.",
        )

    if not _has_menu_item_images_table(db):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Menu item image not found.",
        )

    target_image = (
        db.query(MenuItemImage)
        .filter(
            MenuItemImage.id == image_id,
            MenuItemImage.menu_item_id == menu_item.id,
        )
        .first()
    )
    if not target_image:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Menu item image not found.",
        )

    restaurant_id = menu_item.restaurant_id
    deleted_key = target_image.object_key

    db.delete(target_image)
    db.flush()

    remaining_images = (
        db.query(MenuItemImage)
        .filter(MenuItemImage.menu_item_id == menu_item.id)
        .order_by(MenuItemImage.display_order.asc(), MenuItemImage.created_at.asc())
        .all()
    )
    ordered_images = _sync_primary_image_fields(menu_item, remaining_images)

    try:
        db.commit()
        db.refresh(menu_item)
    except Exception:
        db.rollback()
        logger.exception("Failed to delete image %s on menu item %s", image_id, item_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to delete menu item image.",
        )

    deleted_count, _, pending_count = _cleanup_unused_s3_keys(
        db=db,
        restaurant_id=restaurant_id,
        raw_keys=[deleted_key],
    )

    return {
        "success": True,
        "message": "Menu item image deleted successfully",
        "item_id": str(item_id),
        "image_id": str(image_id),
        "image_deleted": deleted_count > 0,
        "image_cleanup_pending": pending_count > 0,
        "item": build_menu_item_response(menu_item, ordered_images),
    }


@router.patch(
    "/items/{item_id}/image",
    response_model=MenuItemResponse,
)
def update_menu_item_image(
    item_id: UUID,
    request: MenuItemImageUpdateRequest,
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    # 1. Find menu item belonging to authenticated owner
    menu_item = (
        db.query(MenuItem)
        .join(Restaurant, Restaurant.id == MenuItem.restaurant_id)
        .filter(
            MenuItem.id == item_id,
            Restaurant.owner_id == owner.id,
            MenuItem.is_deleted.is_(False),
        )
        .first()
    )

    if not menu_item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Menu item not found for your restaurant.",
        )

    # 2. Validate that the new key belongs to this restaurant and is confirmed
    validated_key = _validate_confirmed_menu_image(
        db=db,
        restaurant_id=menu_item.restaurant_id,
        raw_object_key=request.object_key,
    )

    # 3. Replace cover image reference (and primary row in vgf_menu_item_images if present)
    menu_item.image_key = validated_key
    existing_images = _get_item_images(db, menu_item)
    if _has_menu_item_images_table(db):
        if existing_images:
            existing_images[0].object_key = validated_key
            existing_images[0].is_primary = True
        else:
            primary_row = MenuItemImage(
                menu_item_id=menu_item.id,
                restaurant_id=menu_item.restaurant_id,
                object_key=validated_key,
                display_order=0,
                is_primary=True,
            )
            db.add(primary_row)
            existing_images = [primary_row]

    try:
        db.commit()
        db.refresh(menu_item)
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to update menu item image.",
        )

    # 4. Return updated menu item
    return build_menu_item_response(menu_item, existing_images)


@router.delete(
    "/items/{item_id}",
    status_code=status.HTTP_200_OK,
)
def delete_menu_item(
    item_id: UUID,
    owner: RestaurantOwner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    # 1. Verify that the item exists and belongs to the authenticated owner's restaurant
    menu_item = (
        db.query(MenuItem)
        .join(Restaurant, Restaurant.id == MenuItem.restaurant_id)
        .filter(
            MenuItem.id == item_id,
            Restaurant.owner_id == owner.id,
            Restaurant.is_deleted.is_(False),
            MenuItem.is_deleted.is_(False),
        )
        .first()
    )

    if not menu_item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Menu item not found for your restaurant.",
        )

    # 2. Preserve all image keys & restaurant reference before mutating/deleting the item row
    restaurant_id = menu_item.restaurant_id
    collected_keys: list[str] = []
    if menu_item.image_key:
        collected_keys.append(menu_item.image_key)
    has_images_table = _has_menu_item_images_table(db)
    if has_images_table:
        extra_images = _get_item_images(db, menu_item)
        for img in extra_images:
            if img.object_key and img.object_key not in collected_keys:
                collected_keys.append(img.object_key)
        db.query(MenuItemImage).filter(
            MenuItemImage.menu_item_id == item_id
        ).delete(synchronize_session=False)

    # Remove any offer-item mappings referencing this menu item
    db.query(OfferItem).filter(
        OfferItem.menu_item_id == item_id
    ).delete(synchronize_session=False)

    # 3. Hard-delete from database when no historical orders reference this item;
    # otherwise soft-delete so past order records and receipts remain intact.
    has_order_history = (
        db.query(OrderItem.order_item_id)
        .filter(OrderItem.menu_item_id == item_id)
        .first()
        is not None
    )

    hard_deleted = False
    if not has_order_history:
        try:
            db.delete(menu_item)
            db.commit()
            hard_deleted = True
        except IntegrityError:
            db.rollback()
            logger.info(
                "Falling back to soft-delete for menu item %s due to database references.",
                item_id,
            )
            menu_item = (
                db.query(MenuItem)
                .filter(MenuItem.id == item_id)
                .first()
            )
            if not menu_item:
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail="Failed to delete menu item.",
                )
            if has_images_table:
                db.query(MenuItemImage).filter(
                    MenuItemImage.menu_item_id == item_id
                ).delete(synchronize_session=False)
            db.query(OfferItem).filter(
                OfferItem.menu_item_id == item_id
            ).delete(synchronize_session=False)
        except Exception:
            db.rollback()
            logger.exception("Failed to delete menu item from database: %s", item_id)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to delete menu item.",
            )

    if not hard_deleted:
        menu_item.is_deleted = True
        menu_item.is_active = False
        menu_item.image_key = None
        try:
            db.commit()
        except Exception:
            db.rollback()
            logger.exception("Failed to delete menu item from database: %s", item_id)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to delete menu item.",
            )

    # 4. Delete unused images from S3 (skipping keys still shared by other active items)
    deleted_count, _, pending_count = _cleanup_unused_s3_keys(
        db=db,
        restaurant_id=restaurant_id,
        raw_keys=collected_keys,
        exclude_item_id=item_id,
    )

    # 5. Return the result
    return {
        "success": True,
        "message": "Menu item deleted successfully",
        "item_id": str(item_id),
        "deleted_from_db": hard_deleted,
        "image_deleted": deleted_count > 0,
        "image_cleanup_pending": pending_count > 0,
    }
