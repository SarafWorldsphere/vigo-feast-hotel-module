-- Support up to 4 ordered images per menu item while keeping vgf_menu_items.image_key synced to the cover image.
CREATE TABLE IF NOT EXISTS vgf_menu_item_images (
    id UUID PRIMARY KEY,
    menu_item_id UUID NOT NULL REFERENCES vgf_menu_items(id) ON DELETE CASCADE,
    restaurant_id UUID NOT NULL REFERENCES vgf_restaurants(id) ON DELETE CASCADE,
    object_key TEXT NOT NULL,
    display_order INTEGER NOT NULL DEFAULT 0,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_vgf_menu_item_images_item_order
    ON vgf_menu_item_images (menu_item_id, display_order);

CREATE INDEX IF NOT EXISTS ix_vgf_menu_item_images_object_key
    ON vgf_menu_item_images (object_key);

-- Backfill existing single image_key values once for items that have no rows in vgf_menu_item_images yet.
INSERT INTO vgf_menu_item_images (
    id,
    menu_item_id,
    restaurant_id,
    object_key,
    display_order,
    is_primary,
    created_at
)
SELECT
    md5(mi.id::text || ':' || mi.image_key)::uuid,
    mi.id,
    mi.restaurant_id,
    mi.image_key,
    0,
    TRUE,
    COALESCE(mi.created_at, NOW())
FROM vgf_menu_items mi
WHERE mi.image_key IS NOT NULL
  AND BTRIM(mi.image_key) <> ''
  AND NOT EXISTS (
      SELECT 1
      FROM vgf_menu_item_images img
      WHERE img.menu_item_id = mi.id
  );
