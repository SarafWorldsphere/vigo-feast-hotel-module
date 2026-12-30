import { useState, useEffect, useRef, useMemo } from 'react';
import { useApp } from '@/context/AppContext';
import { MenuItem, MenuItemImage, ItemAvailability, Category, Offer } from '@/data/mockData';
import { FoodImage } from '@/components/ui/FoodImage';
import { FoodImageCarousel } from '@/components/ui/FoodImageCarousel';
import {
  Plus, Search, GripVertical, Eye, EyeOff, Clock, Star, X,
  ChevronUp, ChevronDown, Pencil, Trash2, Check, ImagePlus, Leaf, Drumstick, Egg,
  Loader2, AlertCircle, Upload, Tag, Percent,
} from 'lucide-react';
import {
  MenuItemCreateRequest,
  apiCreateMenuImageUploadUrl,
  apiConfirmMenuImageUpload,
  apiAddMenuItemImage,
  apiDeleteMenuItemImage,
  uploadFileToPresignedUrl,
  MenuImageContentType,
} from '@/services/api';

function isOfferActive(offer: Offer): boolean {
  if (!offer.isActive) return false;
  if (offer.status && offer.status.toUpperCase() !== 'ACTIVE') return false;
  const now = new Date();
  if (offer.startAt && new Date(offer.startAt) > now) return false;
  if (offer.endAt && new Date(offer.endAt) < now) return false;
  return true;
}

function doesOfferApplyToItem(
  item: MenuItem,
  offer: Offer,
  categories: Category[]
): boolean {
  if (!isOfferActive(offer)) return false;

  const hasItemFilters =
    (offer.menuItemIds && offer.menuItemIds.length > 0) ||
    (offer.applicableItems && offer.applicableItems.length > 0);

  const hasCategoryFilters =
    (offer.categoryIds && offer.categoryIds.length > 0) ||
    (offer.applicableCategories && offer.applicableCategories.length > 0);

  // If storewide offer with no item or category restrictions: applies to ALL items!
  if (!hasItemFilters && !hasCategoryFilters) {
    return true;
  }

  // Check direct item match (by ID or Name)
  if (hasItemFilters) {
    const itemIdStr = String(item.id).toLowerCase();
    const itemName = item.name.trim().toLowerCase();

    const matchesId = offer.menuItemIds?.some(
      (id) => String(id).toLowerCase() === itemIdStr
    );
    const matchesName = offer.applicableItems?.some(
      (name) => name.trim().toLowerCase() === itemName
    );

    if (matchesId || matchesName) {
      return true;
    }
  }

  // Check category match (by Category ID or Category Name)
  if (hasCategoryFilters) {
    const itemCatId = item.category_id ? String(item.category_id).toLowerCase() : '';
    const itemCatName = (item.category || '').trim().toLowerCase();

    const matchedCategory = categories.find(
      (c) =>
        c.name.trim().toLowerCase() === itemCatName ||
        (itemCatId && String(c.id).toLowerCase() === itemCatId)
    );
    const resolvedCatId = matchedCategory ? String(matchedCategory.id).toLowerCase() : itemCatId;
    const resolvedCatName = matchedCategory ? matchedCategory.name.trim().toLowerCase() : itemCatName;

    const matchesCatId = offer.categoryIds?.some((id) => {
      const strId = String(id).toLowerCase();
      return strId === itemCatId || strId === resolvedCatId;
    });

    const matchesCatName = offer.applicableCategories?.some((catName) => {
      const lower = catName.trim().toLowerCase();
      return (
        lower === itemCatName ||
        lower === resolvedCatName ||
        lower.replace(/s$/, '') === itemCatName.replace(/s$/, '') ||
        lower.replace(/s$/, '') === resolvedCatName.replace(/s$/, '')
      );
    });

    if (matchesCatId || matchesCatName) {
      return true;
    }
  }

  return false;
}

function calculateDiscountedPrice(itemPrice: number, offer: Offer): number {
  if (offer.offerType === 'PERCENTAGE') {
    let discount = (itemPrice * Number(offer.discountValue)) / 100;
    if (offer.maxDiscountAmount && Number(offer.maxDiscountAmount) > 0) {
      discount = Math.min(discount, Number(offer.maxDiscountAmount));
    }
    return Math.max(0, Math.round((itemPrice - discount) * 100) / 100);
  }
  if (offer.offerType === 'FLAT' || offer.offerType === 'COMBO' || offer.offerType === 'ITEM') {
    if (offer.discountValue > 0) {
      let discount = Number(offer.discountValue);
      if (offer.maxDiscountAmount && Number(offer.maxDiscountAmount) > 0) {
        discount = Math.min(discount, Number(offer.maxDiscountAmount));
      }
      return Math.max(0, itemPrice - discount);
    }
  }
  return itemPrice;
}

export function MenuPage() {
  const { menuItems, categories, offers, loadOffers, loadCategories, updateMenuItem, removeMenuItem, updateMenuItemAvailability, addMenuItem, createMenuItem, reorderCategories, toggleCategoryVisible, addCategory, addToast } = useApp();

  useEffect(() => {
    loadCategories();
    loadOffers();
  }, [loadCategories, loadOffers]);

  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [deletingItem, setDeletingItem] = useState<MenuItem | null>(null);
  const [isDeletingItem, setIsDeletingItem] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [draggedCategory, setDraggedCategory] = useState<number | null>(null);
  const [dragOverCategory, setDragOverCategory] = useState<number | null>(null);
  const [updatingAvailabilityId, setUpdatingAvailabilityId] = useState<string | null>(null);
  const [updatingCategoryId, setUpdatingCategoryId] = useState<string | null>(null);

  const itemsWithOffersCount = useMemo(() => {
    return menuItems.filter(item => offers.some(off => doesOfferApplyToItem(item, off, categories))).length;
  }, [menuItems, offers, categories]);

  const filteredItems = menuItems.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(search.toLowerCase());
    let matchesCategory = false;
    if (activeCategory === 'all') {
      matchesCategory = true;
    } else if (activeCategory === '__offers__') {
      matchesCategory = offers.some(off => doesOfferApplyToItem(item, off, categories));
    } else {
      const selectedCat = categories.find(
        (c) => c.name.trim().toLowerCase() === activeCategory.trim().toLowerCase()
      );
      matchesCategory = selectedCat
        ? Boolean(item.category_id && item.category_id === selectedCat.id) ||
        item.category.trim().toLowerCase() === selectedCat.name.trim().toLowerCase()
        : item.category.trim().toLowerCase() === activeCategory.trim().toLowerCase();
    }
    return matchesSearch && matchesCategory;
  });

  const handleDragStart = (index: number) => setDraggedCategory(index);
  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    setDragOverCategory(index);
  };
  const handleDrop = (index: number) => {
    if (draggedCategory === null || draggedCategory === index) return;
    const newCategories = [...categories];
    const [moved] = newCategories.splice(draggedCategory, 1);
    newCategories.splice(index, 0, moved);
    reorderCategories(newCategories);
    setDraggedCategory(null);
    setDragOverCategory(null);
    addToast({ type: 'success', title: 'Categories reordered', message: 'New order saved' });
  };

  const availabilityConfig: Record<ItemAvailability, { label: string; bg: string; text: string }> = {
    AVAILABLE: { label: 'Available', bg: 'bg-emerald-50 dark:bg-emerald-500/10', text: 'text-emerald-700 dark:text-emerald-400' },
    OUT_OF_STOCK: { label: 'Not Available', bg: 'bg-red-50 dark:bg-red-500/10', text: 'text-red-700 dark:text-red-400' },
    TEMP_UNAVAILABLE: { label: 'Not Available', bg: 'bg-amber-50 dark:bg-amber-500/10', text: 'text-amber-700 dark:text-amber-400' },
  };

  const toggleAvailability = async (item: MenuItem) => {
    if (updatingAvailabilityId === item.id) return;

    // Toggle between AVAILABLE and TEMP_UNAVAILABLE (Not Available)
    const next: ItemAvailability = item.availability === 'AVAILABLE' ? 'TEMP_UNAVAILABLE' : 'AVAILABLE';
    const previous = item.availability;

    setUpdatingAvailabilityId(item.id);

    // Instant optimistic UI update (0ms perceived delay)
    updateMenuItem(item.id, { availability: next });
    addToast({
      type: next === 'AVAILABLE' ? 'success' : 'info',
      title: next === 'AVAILABLE' ? 'Item is now Available' : 'Item marked Not Available',
      message: item.name,
    });

    try {
      await updateMenuItemAvailability(item.id, next);
    } catch (error) {
      // Roll back to previous state if the network request fails
      updateMenuItem(item.id, { availability: previous });
      addToast({
        type: 'error',
        title: 'Availability update failed',
        message: error instanceof Error ? error.message : 'Please try again',
      });
    } finally {
      setUpdatingAvailabilityId(null);
    }
  };

  const handleAddItem = async (newItem: Partial<MenuItem> | MenuItem) => {
    setIsAddingItem(false);
    addToast({ type: 'success', title: 'Item added', message: (newItem as MenuItem).name });
    await loadCategories();
  };

  const handleAddCategory = async (name: string, visible: boolean) => {
    await addCategory(name, visible);
    await loadCategories();
    setShowCategoryModal(false);
  };

  const handleToggleCategoryVisibility = async (cat: Category) => {
    if (updatingCategoryId === cat.id) return;
    const nextVisible = !cat.visible;
    setUpdatingCategoryId(cat.id);
    try {
      await toggleCategoryVisible(cat.id);
      addToast({
        type: nextVisible ? 'success' : 'info',
        title: nextVisible ? 'Category items marked Available' : 'Category items marked Not Available',
        message: cat.name,
      });
    } catch (error) {
      addToast({
        type: 'error',
        title: 'Category update failed',
        message: error instanceof Error ? error.message : 'Please try again',
      });
    } finally {
      setUpdatingCategoryId(null);
    }
  };

  const handleRequestDeleteItem = (itemToDelete: MenuItem) => {
    setDeleteError('');
    setDeletingItem(itemToDelete);
  };

  const handleConfirmDeleteItem = async () => {
    if (!deletingItem || isDeletingItem) return;
    const targetItem = deletingItem;
    setDeleteError('');
    setIsDeletingItem(true);

    try {
      const result = await removeMenuItem(targetItem.id);
      if (editingItem?.id === targetItem.id) {
        setEditingItem(null);
      }
      setDeletingItem(null);
      void loadOffers();
      if (result?.image_cleanup_pending) {
        addToast({
          type: 'warning',
          title: 'Item deleted (image cleanup pending)',
          message: `${targetItem.name} was deleted from the database, but its S3 image could not be removed automatically.`,
        });
      } else {
        addToast({
          type: 'success',
          title: 'Item deleted',
          message: targetItem.name,
        });
      }
    } catch (err: any) {
      const msg = err?.message || 'Failed to delete menu item. Please try again.';
      setDeleteError(msg);
      addToast({
        type: 'error',
        title: 'Delete failed',
        message: msg,
      });
    } finally {
      setIsDeletingItem(false);
    }
  };

  return (
    <div className="animate-fade-in space-y-4">
      {/* Search bar */}
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search menu items..."
          className="input pl-10"
        />
      </div>

      {/* Categories */}
      <div className="card p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-xs font-semibold text-gray-500 dark:text-gray-400">CATEGORIES — DRAG TO REORDER</h3>
          <button
            onClick={() => setShowCategoryModal(true)}
            className="btn-ghost text-xs p-1.5 shrink-0 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Add Category
          </button>
        </div>
        {categories.length === 0 ? (
          <p className="text-xs text-gray-400 dark:text-gray-500 py-3 text-center">
            No categories in database yet. Click &quot;Add Category&quot; to organize your menu.
          </p>
        ) : (
          <div className="space-y-1">
            {categories.map((cat, index) => (
              <div
                key={cat.id}
                draggable
                onDragStart={() => handleDragStart(index)}
                onDragOver={(e) => handleDragOver(e, index)}
                onDrop={() => handleDrop(index)}
                onDragEnd={() => { setDraggedCategory(null); setDragOverCategory(null); }}
                className={`flex items-center gap-3 p-2.5 rounded-xl transition-all ${dragOverCategory === index ? 'bg-brand-50 dark:bg-brand-500/10 border-2 border-dashed border-brand-400' : 'hover:bg-gray-50 dark:hover:bg-gray-800/50'
                  } ${draggedCategory === index ? 'opacity-40' : ''}`}
              >
                <GripVertical className="w-4 h-4 text-gray-300 dark:text-gray-600 cursor-grab active:cursor-grabbing" />
                <button
                  type="button"
                  onClick={() => handleToggleCategoryVisibility(cat)}
                  disabled={updatingCategoryId === cat.id}
                  title={cat.visible ? 'Mark all items in this category unavailable' : 'Mark all items in this category available'}
                  aria-label={cat.visible ? `Hide ${cat.name} and mark items unavailable` : `Show ${cat.name} and mark items available`}
                  className={`p-1 rounded-lg transition-colors disabled:opacity-50 ${cat.visible ? 'text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-500/10' : 'text-gray-300 dark:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                >
                  {cat.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
                <span className={`text-sm font-medium flex-1 min-w-0 truncate ${cat.visible ? 'text-gray-900 dark:text-white' : 'text-gray-400 dark:text-gray-600 line-through'}`}>
                  {cat.name}
                </span>
                <span className="text-xs text-gray-400 dark:text-gray-500 shrink-0">{cat.itemCount} items</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Category filter pills + Add Item button */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5 w-full sm:flex-1">
          <button
            onClick={() => setActiveCategory('all')}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-all ${activeCategory === 'all'
              ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900'
              : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
              }`}
          >
            All Items
          </button>
          {itemsWithOffersCount > 0 && (
            <button
              onClick={() => setActiveCategory('__offers__')}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all flex items-center gap-1.5 ${activeCategory === '__offers__'
                ? 'bg-orange-600 text-white shadow-sm'
                : 'bg-orange-50 dark:bg-orange-500/10 text-orange-700 dark:text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-500/20 border border-orange-200 dark:border-orange-500/30'
                }`}
            >
              <Tag className="w-3.5 h-3.5" />
              On Offer
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${activeCategory === '__offers__'
                ? 'bg-white/25 text-white'
                : 'bg-orange-200 dark:bg-orange-900/50 text-orange-800 dark:text-orange-300'
                }`}>
                {itemsWithOffersCount}
              </span>
            </button>
          )}
          {categories.filter(c => c.visible).map(cat => (
            <button
              key={cat.id}
              onClick={() => setActiveCategory(cat.name)}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-all ${activeCategory === cat.name
                ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
        <button
          onClick={() => setIsAddingItem(true)}
          className="btn-primary text-sm w-full sm:w-auto shrink-0 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" /> Add Item
        </button>
      </div>

      {/* Items grid */}
      {filteredItems.length === 0 ? (
        <div className="card p-10 text-center flex flex-col items-center justify-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-brand-50 dark:bg-brand-500/10 flex items-center justify-center text-brand-600 dark:text-brand-400">
            <Plus className="w-6 h-6" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-gray-900 dark:text-white">
              {search ? 'No dishes match your search' : 'No menu items in database'}
            </h4>
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1 max-w-sm">
              {search
                ? `No items found matching "${search}". Try searching for something else.`
                : 'Your menu has no items yet. Click "Add Item" to add dishes directly to your database.'}
            </p>
          </div>
          {!search && (
            <button
              onClick={() => setIsAddingItem(true)}
              className="btn-primary text-xs px-4 py-2 mt-1"
            >
              <Plus className="w-4 h-4" /> Add Item
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {filteredItems.map((item, i) => {
            const avail = availabilityConfig[item.availability];
            const itemOffers = offers.filter((off) => doesOfferApplyToItem(item, off, categories));
            const bestOffer = itemOffers[0];
            const discountedPrice = bestOffer ? calculateDiscountedPrice(item.price, bestOffer) : item.price;
            const hasPriceDiscount = discountedPrice < item.price;

            return (
              <div
                key={item.id}
                onClick={() => toggleAvailability(item)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleAvailability(item);
                  }
                }}
                className="card overflow-hidden hover:shadow-elevated transition-all duration-200 hover:-translate-y-0.5 animate-slide-up group cursor-pointer select-none"
                style={{ animationDelay: `${i * 30}ms` }}
              >
                <div className="relative h-32 overflow-hidden">
                  <FoodImageCarousel
                    images={item.images}
                    fallbackImage={item.image_url || item.image}
                    name={item.name}
                    className="w-full h-full"
                  />
                  <div className="absolute top-2 right-2 z-10">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleAvailability(item);
                      }}
                      disabled={updatingAvailabilityId === item.id}
                      className={`badge ${avail.bg} ${avail.text} backdrop-blur-sm shadow-sm transition-all hover:scale-105 disabled:opacity-60 disabled:cursor-wait`}
                    >
                      {updatingAvailabilityId === item.id ? 'Updating…' : avail.label}
                    </button>
                  </div>
                  <div className="absolute bottom-2 left-2 z-10 flex items-center gap-1 bg-black/50 backdrop-blur-sm rounded-full px-2 py-0.5">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    <span className="text-xs text-white font-medium">{item.rating}</span>
                  </div>
                  {itemOffers.length > 0 && (
                    <div className="absolute bottom-2 right-2 z-10 flex items-center gap-1 bg-gradient-to-r from-orange-500 to-amber-500 text-white font-bold text-[10px] px-2 py-0.5 rounded-full shadow-md backdrop-blur-sm">
                      <Tag className="w-2.5 h-2.5" />
                      <span>
                        {bestOffer.discountValue > 0
                          ? (bestOffer.offerType === 'PERCENTAGE'
                            ? `${bestOffer.discountValue}% OFF`
                            : `₹${bestOffer.discountValue} OFF`)
                          : bestOffer.offerType === 'COMBO'
                            ? 'COMBO'
                            : 'OFFER'}
                      </span>
                    </div>
                  )}
                </div>
                <div className="p-3">
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <h4 className="text-sm font-semibold text-gray-900 dark:text-white leading-tight">{item.name}</h4>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingItem(item);
                        }}
                        className="text-gray-400 hover:text-brand-500 transition-colors p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800"
                        title="Edit dish"
                        aria-label={`Edit ${item.name}`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRequestDeleteItem(item);
                        }}
                        disabled={isDeletingItem && deletingItem?.id === item.id}
                        className="text-gray-400 hover:text-red-500 transition-colors p-1 rounded hover:bg-red-50 dark:hover:bg-red-500/10 disabled:opacity-50"
                        title="Delete dish"
                        aria-label={`Delete ${item.name}`}
                      >
                        {isDeletingItem && deletingItem?.id === item.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-red-500" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mb-2 line-clamp-1">{item.description}</p>
                  <div className="flex items-center justify-between">
                    <div className="flex items-baseline gap-1.5">
                      <p className="text-base font-bold text-gray-900 dark:text-white">
                        ₹{hasPriceDiscount ? discountedPrice : item.price}
                      </p>
                      {hasPriceDiscount && (
                        <span className="text-xs text-gray-400 dark:text-gray-500 line-through font-medium">
                          ₹{item.price}
                        </span>
                      )}
                    </div>
                    <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
                      <Clock className="w-3 h-3" />
                      {item.prepTime}m
                    </span>
                  </div>
                  {item.variants && item.variants.length > 0 && (
                    <div className="flex items-center gap-1 mt-2 flex-wrap">
                      {item.variants.map(v => (
                        <span key={v.name} className="badge px-1.5 py-0.5 text-[10px] bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400">
                          {v.name} ₹{v.price}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Applied Active Offers Banner */}
                  {itemOffers.length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-gray-100 dark:border-gray-800 space-y-1">
                      {itemOffers.map((off) => {
                        const discountBadge =
                          off.offerType === 'PERCENTAGE'
                            ? `${off.discountValue}% OFF`
                            : off.discountValue > 0
                              ? `₹${off.discountValue} OFF`
                              : off.offerType;

                        return (
                          <div
                            key={off.id}
                            className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-orange-50 dark:bg-orange-500/10 border border-orange-200/80 dark:border-orange-500/20 text-orange-900 dark:text-orange-200 text-xs"
                            title={`${off.name} (${discountBadge})`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="flex items-center justify-center w-3.5 h-3.5 rounded-full bg-orange-500 text-white text-[8px] font-black shrink-0">
                                %
                              </span>
                              <span className="font-semibold text-[11px] truncate">{off.name}</span>
                              {off.offerCode && (
                                <span className="px-1 py-0.2 rounded bg-orange-200/60 dark:bg-orange-900/40 text-[9px] font-mono font-bold text-orange-900 dark:text-orange-200 shrink-0">
                                  {off.offerCode}
                                </span>
                              )}
                            </div>
                            <span className="font-bold text-[11px] text-orange-600 dark:text-orange-400 shrink-0">
                              {discountBadge}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit modal */}
      {editingItem && (
        <ItemEditorModal
          key={editingItem.id}
          item={editingItem}
          categories={categories}
          onClose={() => setEditingItem(null)}
          onDelete={() => handleRequestDeleteItem(editingItem)}
          onSave={async (updates) => {
            await updateMenuItem(editingItem.id, updates);
            if (
              updates.availability &&
              updates.availability !== editingItem.availability
            ) {
              await updateMenuItemAvailability(
                editingItem.id,
                updates.availability
              );
            }
            setEditingItem(null);
            addToast({
              type: 'success',
              title: 'Item updated',
              message: updates.name || editingItem.name,
            });
          }}
        />
      )}

      {/* Add item modal */}
      {isAddingItem && (
        <ItemEditorModal
          mode="add"
          categories={categories}
          defaultCategory={
            activeCategory === 'all' || activeCategory === '__offers__'
              ? (categories[0]?.name ?? 'Main Course')
              : activeCategory
          }
          onClose={() => setIsAddingItem(false)}
          onSave={handleAddItem}
        />
      )}

      {/* Add category modal */}
      {showCategoryModal && (
        <AddCategoryModal
          onClose={() => setShowCategoryModal(false)}
          onSave={handleAddCategory}
        />
      )}

      {/* Delete menu item confirmation modal */}
      {deletingItem && (
        <DeleteItemConfirmModal
          item={deletingItem}
          isDeleting={isDeletingItem}
          error={deleteError}
          onCancel={() => {
            if (!isDeletingItem) {
              setDeletingItem(null);
              setDeleteError('');
            }
          }}
          onConfirm={handleConfirmDeleteItem}
        />
      )}
    </div>
  );
}

function AddCategoryModal({ onClose, onSave }: {
  onClose: () => void;
  onSave: (name: string, visible: boolean) => Promise<void> | void;
}) {
  const [name, setName] = useState('');
  const [visible, setVisible] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const quickPresets = ['Biryani', 'Starters', 'Main Course', 'Desserts', 'Beverages', 'Breads', 'Sides', 'Snacks'];

  const handleSubmit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Category name must not be empty');
      return;
    }
    setError('');
    setIsSubmitting(true);
    try {
      await onSave(trimmed, visible);
    } catch (err: any) {
      setError(err.message || 'Failed to save category');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm animate-fade-in" onClick={onClose} />
      <div className="relative card w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-b-none sm:rounded-2xl animate-slide-up">
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-800 sticky top-0 bg-white dark:bg-gray-900 z-10">
          <div>
            <h2 className="font-bold text-base text-gray-900 dark:text-white">Add Category</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">Organize your menu into sections</p>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="btn-ghost p-2">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 space-y-4">
          <div>
            <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">Category Name</label>
            <input
              className={`input mt-1.5 ${error ? 'border-red-500 focus:ring-red-500' : ''}`}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="e.g. Starters"
              autoFocus
              disabled={isSubmitting}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
            />
            {error && (
              <p className="text-xs text-red-500 mt-1 font-medium">{error}</p>
            )}
          </div>

          <div>
            <label className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5 block">
              Quick Suggestions (Click to Select)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {quickPresets.map((preset) => {
                const isSelected = name.trim().toLowerCase() === preset.toLowerCase();
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setName(preset);
                      if (error) setError('');
                    }}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${isSelected
                      ? 'bg-brand-500 text-white shadow-sm ring-2 ring-brand-500/20'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                      }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-800/50">
            <div className="flex items-center gap-2">
              {visible ? <Eye className="w-4 h-4 text-emerald-500" /> : <EyeOff className="w-4 h-4 text-gray-400" />}
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {visible ? 'Visible to customers' : 'Hidden from customers'}
              </span>
            </div>
            <button
              onClick={() => setVisible(v => !v)}
              className={`relative w-11 h-6 rounded-full transition-colors ${visible ? 'bg-brand-500' : 'bg-gray-300 dark:bg-gray-700'}`}
              disabled={isSubmitting}
            >
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${visible ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        </div>
        <div className="flex gap-2 p-4 border-t border-gray-200 dark:border-gray-800 sticky bottom-0 bg-white dark:bg-gray-900">
          <button onClick={onClose} disabled={isSubmitting} className="btn-secondary flex-1">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={!name.trim() || isSubmitting}
            className="btn-primary flex-1 flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Saving...
              </>
            ) : (
              <>
                <Check className="w-4 h-4" /> Save
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function ItemEditorModal({ item, mode, defaultCategory, categories = [], onClose, onSave, onDelete }: {
  item?: MenuItem;
  mode?: 'edit' | 'add';
  defaultCategory?: string;
  categories?: Category[];
  onClose: () => void;
  onSave?: (updates: Partial<MenuItem> | MenuItem) => Promise<void> | void;
  onDelete?: () => void;
}) {
  const { updateMenuItem: syncMenuItemInContext, createMenuItem, loadCategories, addToast, offers, categories: contextCategories } = useApp();
  const availableCategories = categories.length > 0 ? categories : contextCategories;
  const itemOffers = item ? offers.filter((off) => doesOfferApplyToItem(item, off, availableCategories)) : [];
  const isAdd = mode === 'add';

  const currentCategoryName = useMemo(() => {
    if (item) {
      if (item.category_id) {
        const matchedById = availableCategories.find(
          (c) => String(c.id).toLowerCase() === String(item.category_id).toLowerCase()
        );
        if (matchedById) return matchedById.name;
      }
      if (item.category) {
        const matchedByName = availableCategories.find(
          (c) => c.name.trim().toLowerCase() === item.category.trim().toLowerCase()
        );
        if (matchedByName) return matchedByName.name;
        return item.category;
      }
    }
    if (defaultCategory) {
      const matchedDefault = availableCategories.find(
        (c) => c.name.trim().toLowerCase() === defaultCategory.trim().toLowerCase()
      );
      if (matchedDefault) return matchedDefault.name;
      return defaultCategory;
    }
    return availableCategories[0]?.name || 'Main Course';
  }, [item, defaultCategory, availableCategories]);

  const [name, setName] = useState(item?.name ?? '');
  const [description, setDescription] = useState(item?.description ?? '');
  const [price, setPrice] = useState(item?.price !== undefined ? String(item.price) : '');
  const [prepTime, setPrepTime] = useState(item?.prepTime !== undefined ? String(item.prepTime) : '');
  const [availability, setAvailability] = useState<ItemAvailability>(item?.availability ?? 'AVAILABLE');
  const [category, setCategory] = useState(currentCategoryName);

  const MAX_ITEM_IMAGES = 4;

  const initialExistingImages = useMemo<MenuItemImage[]>(() => {
    if (Array.isArray(item?.images) && item.images.length > 0) {
      return [...item.images]
        .filter((img) => Boolean(img?.image_url))
        .sort((a, b) => a.display_order - b.display_order)
        .slice(0, MAX_ITEM_IMAGES);
    }
    const legacyUrl = item?.image_url || (item?.image && item.image !== 'placeholder' ? item.image : '');
    if (legacyUrl) {
      return [{ id: 'legacy', image_url: legacyUrl, display_order: 0, is_primary: true }];
    }
    return [];
  }, [item]);

  type QueuedImageStatus = 'pending' | 'requesting-url' | 'uploading' | 'confirming' | 'confirmed' | 'error';
  interface QueuedMenuImage {
    localId: string;
    file: File;
    previewUrl: string;
    status: QueuedImageStatus;
    progress: number;
    objectKey: string | null;
    error?: string;
  }

  useEffect(() => {
    if ((!category || category === 'Uncategorized') && currentCategoryName && currentCategoryName !== 'Uncategorized') {
      setCategory(currentCategoryName);
    }
  }, [category, currentCategoryName]);

  const dropdownCategories = useMemo(() => {
    const seen = new Set<string>();
    const result: { id: string; name: string }[] = [];
    const currentLower = currentCategoryName.trim().toLowerCase();

    const matchedCurrent = availableCategories.find(
      (c) =>
        (item?.category_id &&
          String(c.id).toLowerCase() === String(item.category_id).toLowerCase()) ||
        c.name.trim().toLowerCase() === currentLower
    );

    if (matchedCurrent) {
      result.push({ id: matchedCurrent.id, name: matchedCurrent.name });
      seen.add(matchedCurrent.name.trim().toLowerCase());
    } else if (currentCategoryName.trim()) {
      result.push({
        id: item?.category_id || '__current__',
        name: currentCategoryName,
      });
      seen.add(currentLower);
    }

    for (const c of availableCategories) {
      const lower = c.name.trim().toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        result.push({ id: c.id, name: c.name });
      }
    }

    return result;
  }, [availableCategories, currentCategoryName, item?.category_id]);

  const [foodType, setFoodType] = useState<'VEG' | 'NON_VEG' | 'EGG'>(item?.foodType ?? 'VEG');
  const [allergens, setAllergens] = useState<string[]>(item?.allergens ?? []);
  const [variants, setVariants] = useState(item?.variants ?? []);
  const [addOnGroups, setAddOnGroups] = useState(item?.addOnGroups ?? []);

  // Multi-image Amazon S3 upload states (up to 4 images, first-uploaded = cover)
  const [existingImages, setExistingImages] = useState<MenuItemImage[]>(initialExistingImages);
  const [queuedImages, setQueuedImages] = useState<QueuedMenuImage[]>([]);
  const [deletingImageId, setDeletingImageId] = useState<string | null>(null);
  const [fileValidationError, setFileValidationError] = useState<string | null>(null);
  const [uploadStage, setUploadStage] = useState<'idle' | 'requesting-url' | 'uploading' | 'confirming' | 'saving'>('idle');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [activeUploadIndex, setActiveUploadIndex] = useState<number>(0);
  const [activeUploadTotal, setActiveUploadTotal] = useState<number>(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const createdBlobUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const urls = createdBlobUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const totalImagesCount = existingImages.length + queuedImages.length;
  const remainingImageSlots = Math.max(0, MAX_ITEM_IMAGES - totalImagesCount);

  const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
  const ALLOWED_CONTENT_TYPES: MenuImageContentType[] = [
    'image/jpeg',
    'image/png',
    'image/webp',
  ];

  const validateImageFile = (file: File): string | null => {
    if (!ALLOWED_CONTENT_TYPES.includes(file.type as MenuImageContentType)) {
      return `${file.name}: Only JPEG, PNG, and WebP images are allowed.`;
    }
    if (file.size <= 0) {
      return `${file.name}: Selected file is empty.`;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      const sizeInMb = (file.size / (1024 * 1024)).toFixed(2);
      return `${file.name} (${sizeInMb} MB) exceeds the 5 MB limit.`;
    }
    return null;
  };

  const handleFilesSelect = (files: FileList | File[]) => {
    const incoming = Array.from(files);
    if (incoming.length === 0) return;

    if (remainingImageSlots <= 0) {
      setFileValidationError(`Maximum ${MAX_ITEM_IMAGES} images allowed per item.`);
      return;
    }

    const errors: string[] = [];
    const nextEntries: QueuedMenuImage[] = [];

    for (const file of incoming) {
      if (nextEntries.length >= remainingImageSlots) {
        errors.push(`Only ${MAX_ITEM_IMAGES} images allowed per item; extra files were skipped.`);
        break;
      }
      const validationErr = validateImageFile(file);
      if (validationErr) {
        errors.push(validationErr);
        continue;
      }
      const previewUrl = URL.createObjectURL(file);
      createdBlobUrlsRef.current.add(previewUrl);
      nextEntries.push({
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl,
        status: 'pending',
        progress: 0,
        objectKey: null,
      });
    }

    if (nextEntries.length > 0) {
      setQueuedImages((prev) => [...prev, ...nextEntries]);
      setError('');
    }
    setFileValidationError(errors.length > 0 ? errors[0] : null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRemoveQueuedImage = (localId: string) => {
    setQueuedImages((prev) => {
      const target = prev.find((q) => q.localId === localId);
      if (target && target.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
        createdBlobUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((q) => q.localId !== localId);
    });
    setFileValidationError(null);
  };

  const handleDeleteExistingImage = async (img: MenuItemImage) => {
    if (isSubmitting || deletingImageId) return;

    // Legacy single-image fallback entry without a child image UUID
    if (!item?.id || img.id === 'legacy' || img.id === 'primary') {
      const nextExisting = existingImages.filter((e) => e.id !== img.id);
      setExistingImages(nextExisting);
      return;
    }

    setDeletingImageId(img.id);
    setFileValidationError(null);
    setError('');
    try {
      const res = await apiDeleteMenuItemImage(item.id, img.id);
      const nextExisting = res.item?.images
        ? [...res.item.images].sort((a, b) => a.display_order - b.display_order)
        : existingImages.filter((e) => e.id !== img.id);

      setExistingImages(nextExisting);
      await syncMenuItemInContext(item.id, {
        images: nextExisting,
        image: nextExisting[0]?.image_url || 'placeholder',
        image_url: nextExisting[0]?.image_url,
      });
      addToast({ type: 'success', title: 'Photo removed', message: 'Menu item image deleted.' });
    } catch (err: any) {
      setError(err?.message || 'Failed to delete menu item image.');
    } finally {
      setDeletingImageId(null);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isSubmitting && remainingImageSlots > 0) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isSubmitting) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesSelect(e.dataTransfer.files);
    }
  };

  const availOptions: { value: ItemAvailability; label: string }[] = [
    { value: 'AVAILABLE', label: 'Available' },
    { value: 'TEMP_UNAVAILABLE', label: 'Temp Unavailable' },
    { value: 'OUT_OF_STOCK', label: 'Out of Stock' },
  ];

  const foodTypeOptions: { value: 'VEG' | 'NON_VEG' | 'EGG'; label: string; icon: typeof Leaf }[] = [
    { value: 'VEG', label: 'Veg', icon: Leaf },
    { value: 'NON_VEG', label: 'Non-Veg', icon: Drumstick },
    { value: 'EGG', label: 'Egg', icon: Egg },
  ];

  const commonAllergens = ['Dairy', 'Nuts', 'Gluten', 'Soy', 'Seafood', 'Sesame'];

  const toggleAllergen = (a: string) => {
    setAllergens(prev => prev.includes(a) ? prev.filter(x => x !== a) : [...prev, a]);
  };

  const handleSave = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Please enter an item name');
      return;
    }

    const parsedPrice = parseFloat(price);
    if (price === '' || isNaN(parsedPrice) || parsedPrice < 0) {
      setError('Please enter a valid price (e.g. 240)');
      return;
    }

    const parsedPrepTime = parseInt(prepTime, 10);
    if (prepTime === '' || isNaN(parsedPrepTime) || parsedPrepTime < 0) {
      setError('Please enter preparation time in minutes (e.g. 15)');
      return;
    }

    setError('');
    setIsSubmitting(true);

    const updateQueuedItem = (
      localId: string,
      patch: Partial<QueuedMenuImage>
    ) => {
      setQueuedImages((prev) =>
        prev.map((q) => (q.localId === localId ? { ...q, ...patch } : q))
      );
    };

    try {
      const pendingUploads = queuedImages.filter((q) => !q.objectKey);
      setActiveUploadTotal(pendingUploads.length);
      let completedIndex = 0;

      const confirmedEntries: { localId: string; objectKey: string }[] = [];
      for (const entry of queuedImages) {
        if (entry.objectKey) {
          confirmedEntries.push({ localId: entry.localId, objectKey: entry.objectKey });
          continue;
        }

        completedIndex += 1;
        setActiveUploadIndex(completedIndex);
        setUploadProgress(0);

        // Step A: Request Presigned Upload URL from backend
        setUploadStage('requesting-url');
        updateQueuedItem(entry.localId, { status: 'requesting-url', error: undefined });
        let uploadRes;
        try {
          uploadRes = await apiCreateMenuImageUploadUrl({
            content_type: entry.file.type as MenuImageContentType,
            file_size_bytes: entry.file.size,
          });
        } catch (err: any) {
          const msg = `Failed to generate S3 upload URL for ${entry.file.name}: ${err.message || 'Server error'}`;
          updateQueuedItem(entry.localId, { status: 'error', error: msg });
          throw new Error(msg);
        }

        // Step B: Direct PUT upload to Amazon S3
        setUploadStage('uploading');
        updateQueuedItem(entry.localId, { status: 'uploading', progress: 0 });
        try {
          await uploadFileToPresignedUrl(
            uploadRes.upload_url,
            entry.file,
            (pct) => {
              setUploadProgress(pct);
              updateQueuedItem(entry.localId, { progress: pct });
            },
            uploadRes.content_type
          );
        } catch (err: any) {
          const msg = `Failed to upload ${entry.file.name} to S3: ${err.message || 'Network error'}`;
          updateQueuedItem(entry.localId, { status: 'error', error: msg });
          throw new Error(msg);
        }

        // Step C: Confirm upload with backend
        setUploadStage('confirming');
        updateQueuedItem(entry.localId, { status: 'confirming', progress: 100 });
        try {
          const confirmRes = await apiConfirmMenuImageUpload({
            object_key: uploadRes.object_key,
          });
          if (confirmRes.status !== 'CONFIRMED') {
            throw new Error(`Image confirmation reported status '${confirmRes.status}'. Expected 'CONFIRMED'.`);
          }
          updateQueuedItem(entry.localId, {
            status: 'confirmed',
            progress: 100,
            objectKey: confirmRes.object_key,
          });
          confirmedEntries.push({ localId: entry.localId, objectKey: confirmRes.object_key });
        } catch (err: any) {
          const msg = `Failed to confirm ${entry.file.name}: ${err.message || 'Verification error'}`;
          updateQueuedItem(entry.localId, { status: 'error', error: msg });
          throw new Error(msg);
        }
      }

      // Step D: Create or Update menu item
      setUploadStage('saving');
      const matchedCat = availableCategories.find(
        (c) => c.name.trim().toLowerCase() === category.trim().toLowerCase()
      );
      if (isAdd) {
        const confirmedKeys = confirmedEntries.map((c) => c.objectKey);
        const createdItem = await createMenuItem({
          category_id: matchedCat?.id,
          category_name: matchedCat ? undefined : category,
          name: trimmedName,
          description: description.trim() || null,
          image_key: confirmedKeys[0] || undefined,
          image_keys: confirmedKeys.length > 0 ? confirmedKeys : undefined,
          base_price: parsedPrice,
          food_type: foodType,
          preparation_time_minutes: parsedPrepTime,
        });

        if (onSave) {
          await onSave(createdItem);
        } else {
          await loadCategories();
          onClose();
          addToast({ type: 'success', title: 'Menu item created', message: createdItem.name });
        }
      } else {
        let latestImages: MenuItemImage[] = existingImages;
        let resolvedCoverUrl: string | undefined = existingImages[0]?.image_url;

        if (confirmedEntries.length > 0 && item?.id) {
          for (const confirmed of confirmedEntries) {
            const imgRes = await apiAddMenuItemImage(item.id, confirmed.objectKey);
            if (Array.isArray(imgRes.images) && imgRes.images.length > 0) {
              latestImages = [...imgRes.images].sort((a, b) => a.display_order - b.display_order);
            } else if (imgRes.image_url && latestImages.length === 0) {
              latestImages = [
                {
                  id: confirmed.objectKey,
                  image_url: imgRes.image_url,
                  display_order: 0,
                  is_primary: true,
                },
              ];
            }
            resolvedCoverUrl = latestImages[0]?.image_url || imgRes.image_url || resolvedCoverUrl;

            // Remove attached item from queue so retries won't duplicate it
            setQueuedImages((prev) => prev.filter((q) => q.localId !== confirmed.localId));
          }
          setExistingImages(latestImages);
        }

        if (onSave) {
          await onSave({
            name: trimmedName,
            description: description.trim(),
            price: parsedPrice,
            category: matchedCat?.name || category,
            category_id: matchedCat?.id,
            prepTime: parsedPrepTime,
            availability,
            images: latestImages,
            image: resolvedCoverUrl || 'placeholder',
            image_url: resolvedCoverUrl,
            foodType,
            allergens,
            variants,
            addOnGroups,
          });
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to save menu item. Please try again.');
    } finally {
      setIsSubmitting(false);
      setUploadStage('idle');
      setActiveUploadIndex(0);
      setActiveUploadTotal(0);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm animate-fade-in" onClick={onClose} />
      <div className="relative card w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-b-none sm:rounded-2xl animate-slide-up">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-800 sticky top-0 bg-white dark:bg-gray-900 z-10">
          <h2 className="font-bold text-base text-gray-900 dark:text-white">{isAdd ? 'Add Item' : 'Edit Item'}</h2>
          <button onClick={onClose} disabled={isSubmitting} className="btn-ghost p-2">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {itemOffers.length > 0 && (
            <div className="p-3 rounded-xl bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 flex items-start gap-2.5">
              <Tag className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-orange-900 dark:text-orange-200">
                  Active Offer Applied ({itemOffers.length})
                </p>
                <p className="text-xs text-orange-700 dark:text-orange-300">
                  {itemOffers.map((o) => `${o.name} (${o.offerType === 'PERCENTAGE' ? `${o.discountValue}% OFF` : `₹${o.discountValue} OFF`})`).join(', ')}
                </p>
              </div>
            </div>
          )}
          {/* Multi-Image Upload & Gallery Section (max 4, first = cover) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <label className="text-xs font-medium text-gray-700 dark:text-gray-300">
                  Item Images <span className="text-[11px] font-normal text-gray-400">(Optional)</span>
                </label>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">
                  {totalImagesCount}/{MAX_ITEM_IMAGES}
                </span>
              </div>
              {totalImagesCount > 0 && (
                <span className="text-[11px] text-gray-400 dark:text-gray-500 whitespace-nowrap">
                  1st image = cover
                </span>
              )}
            </div>

            {/* Hidden multi-file input */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              disabled={isSubmitting || remainingImageSlots <= 0}
              onChange={(e) => {
                if (e.target.files) handleFilesSelect(e.target.files);
              }}
            />

            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`p-3 rounded-xl border transition-all space-y-2.5 ${isDragging
                ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-500/10'
                : 'border-gray-200 dark:border-gray-800 bg-gray-50/40 dark:bg-gray-850/40'
                }`}
            >
              {(existingImages.length > 0 || queuedImages.length > 0) ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {/* Saved existing images */}
                  {existingImages.map((img, idx) => (
                    <div
                      key={img.id}
                      className="relative aspect-square rounded-xl overflow-hidden bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 group"
                    >
                      <FoodImage image={img.image_url} name={`${name || 'Item'} ${idx + 1}`} className="w-full h-full" />
                      {idx === 0 && (
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-brand-500 text-white text-[9px] font-bold shadow-sm">
                          Cover
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteExistingImage(img)}
                        disabled={isSubmitting || deletingImageId === img.id}
                        title="Remove photo"
                        aria-label={`Remove photo ${idx + 1}`}
                        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 hover:bg-red-600 text-white flex items-center justify-center transition-colors disabled:opacity-50"
                      >
                        {deletingImageId === img.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <X className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  ))}

                  {/* Newly queued local images */}
                  {queuedImages.map((entry, idx) => {
                    const isCover = existingImages.length === 0 && idx === 0;
                    return (
                      <div
                        key={entry.localId}
                        className="relative aspect-square rounded-xl overflow-hidden bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700"
                      >
                        <img
                          src={entry.previewUrl}
                          alt={entry.file.name}
                          className="w-full h-full object-cover"
                        />
                        {isCover && (
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-brand-500 text-white text-[9px] font-bold shadow-sm">
                            Cover
                          </span>
                        )}
                        {entry.status === 'confirmed' && (
                          <span className="absolute bottom-1.5 left-1.5 w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-sm">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                        {entry.status === 'error' && (
                          <span
                            className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-semibold"
                            title={entry.error}
                          >
                            Retry
                          </span>
                        )}
                        {(entry.status === 'requesting-url' || entry.status === 'uploading' || entry.status === 'confirming') && (
                          <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center text-white p-1.5">
                            <Loader2 className="w-4 h-4 animate-spin text-brand-400 mb-0.5" />
                            <span className="text-[10px] font-bold">
                              {entry.status === 'uploading' ? `${entry.progress}%` : 'Sync...'}
                            </span>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveQueuedImage(entry.localId)}
                          disabled={isSubmitting}
                          title="Remove queued photo"
                          aria-label={`Remove ${entry.file.name}`}
                          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 hover:bg-red-600 text-white flex items-center justify-center transition-colors disabled:opacity-50"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}

                  {/* Add more slot */}
                  {remainingImageSlots > 0 && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isSubmitting}
                      className="aspect-square rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-700 hover:border-brand-500 dark:hover:border-brand-500 bg-white/60 dark:bg-gray-900/40 flex flex-col items-center justify-center gap-1 text-gray-500 dark:text-gray-400 hover:text-brand-600 dark:hover:text-brand-400 transition-colors disabled:opacity-50"
                    >
                      <ImagePlus className="w-5 h-5" />
                      <span className="text-[11px] font-medium">Add Photo</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row items-center gap-3 py-2 text-center sm:text-left">
                  <div className="w-12 h-12 rounded-xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center shrink-0 border border-gray-200 dark:border-gray-700">
                    <ImagePlus className="w-6 h-6 text-gray-400 dark:text-gray-500" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <p className="text-xs font-medium text-gray-700 dark:text-gray-300">
                      Upload up to {MAX_ITEM_IMAGES} photos for a card carousel
                    </p>
                    <p className="text-[11px] text-gray-400 dark:text-gray-500">
                      Drag & drop or choose JPEG, PNG, WebP (max 5 MB each). First image is the cover.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isSubmitting}
                    className="btn-secondary text-xs flex items-center gap-1.5 py-1.5 px-3 shrink-0 hover:border-brand-400 hover:text-brand-600 dark:hover:text-brand-400 transition-all disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload Photos
                  </button>
                </div>
              )}

              {remainingImageSlots > 0 && (existingImages.length > 0 || queuedImages.length > 0) && (
                <p className="text-[11px] text-gray-400 dark:text-gray-500">
                  You can add {remainingImageSlots} more {remainingImageSlots === 1 ? 'photo' : 'photos'} (JPEG, PNG, WebP up to 5 MB each).
                </p>
              )}

              {/* File validation error */}
              {fileValidationError && (
                <p className="text-[11px] text-red-500 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3 shrink-0" />
                  <span>{fileValidationError}</span>
                </p>
              )}
            </div>

            {/* Progress bar during direct S3 PUT */}
            {isSubmitting && uploadStage === 'uploading' && (
              <div className="space-y-1 pt-1">
                <div className="flex items-center justify-between text-[11px] text-gray-500">
                  <span>
                    Uploading photo {activeUploadIndex} of {activeUploadTotal} to Amazon S3...
                  </span>
                  <span className="font-semibold text-brand-600 dark:text-brand-400">{uploadProgress}%</span>
                </div>
                <div className="w-full h-1.5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-brand-500 rounded-full transition-all duration-150"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Stage notification banner */}
            {isSubmitting && uploadStage !== 'idle' && uploadStage !== 'uploading' && (
              <div className="flex items-center gap-2 p-2 bg-brand-50 dark:bg-brand-500/10 text-brand-700 dark:text-brand-300 rounded-lg text-xs">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-brand-500" />
                <span>
                  {uploadStage === 'requesting-url' && `Requesting S3 upload URL (${activeUploadIndex}/${activeUploadTotal})...`}
                  {uploadStage === 'confirming' && `Verifying uploaded image (${activeUploadIndex}/${activeUploadTotal})...`}
                  {uploadStage === 'saving' && 'Saving menu item to database...'}
                </span>
              </div>
            )}
          </div>

          {/* Basic info */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Name</label>
            <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Item name" />
          </div>
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Category</label>
            <select
              className="input mt-1"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              disabled={isSubmitting}
            >
              {dropdownCategories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Description</label>
            <textarea className="input mt-1 resize-none" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short description" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Price (₹)</label>
              <input
                type="text"
                inputMode="decimal"
                className="input mt-1"
                placeholder="e.g. 240"
                value={price}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '' || /^\d*\.?\d*$/.test(val)) {
                    setPrice(val);
                  }
                }}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Prep Time (min)</label>
              <input
                type="text"
                inputMode="numeric"
                className="input mt-1"
                placeholder="e.g. 15"
                value={prepTime}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '' || /^\d*$/.test(val)) {
                    setPrepTime(val);
                  }
                }}
              />
            </div>
          </div>

          {/* Food type */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Food Type</label>
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2 mt-1">
              {foodTypeOptions.map(opt => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFoodType(opt.value)}
                    className={`flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2.5 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap transition-all ${foodType === opt.value
                      ? 'bg-brand-500 text-white'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                      }`}
                  >
                    <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Allergens */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Allergen Tags</label>
            <div className="flex flex-wrap gap-2 mt-1">
              {commonAllergens.map(a => (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAllergen(a)}
                  className={`badge px-2.5 py-1.5 text-xs transition-all ${allergens.includes(a)
                    ? 'bg-brand-500 text-white'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400'
                    }`}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>

          {/* Availability */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Availability</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-1">
              {availOptions.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAvailability(opt.value)}
                  className={`px-3 py-2.5 rounded-xl text-xs sm:text-sm font-medium text-center transition-all ${availability === opt.value
                    ? 'bg-brand-500 text-white'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Variants */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Variants</label>
              <button
                onClick={() => setVariants([...variants, { name: '', price: 0 }])}
                className="btn-ghost text-xs p-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            <div className="space-y-2">
              {variants.map((v, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    className="input flex-1 min-w-0"
                    placeholder="Variant name"
                    value={v.name}
                    onChange={(e) => setVariants(prev => prev.map((x, idx) => idx === i ? { ...x, name: e.target.value } : x))}
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    className="input w-20 sm:w-24 shrink-0"
                    placeholder="₹"
                    value={v.price === 0 ? '' : v.price}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '' || /^\d*\.?\d*$/.test(val)) {
                        setVariants(prev => prev.map((x, idx) => idx === i ? { ...x, price: val === '' ? 0 : Number(val) } : x));
                      }
                    }}
                  />
                  <button
                    onClick={() => setVariants(prev => prev.filter((_, idx) => idx !== i))}
                    className="btn-ghost p-2 text-red-400 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
              {variants.length === 0 && <p className="text-xs text-gray-400 dark:text-gray-600">No variants</p>}
            </div>
          </div>

          {/* Add-on groups */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Add-on Groups</label>
              <button
                onClick={() => setAddOnGroups([...addOnGroups, { name: '', min: 0, max: 1, options: [] }])}
                className="btn-ghost text-xs p-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            <div className="space-y-3">
              {addOnGroups.map((group, gi) => (
                <div key={gi} className="p-3 rounded-xl border border-gray-200 dark:border-gray-700 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      className="input flex-1"
                      placeholder="Group name (e.g. Extra Toppings)"
                      value={group.name}
                      onChange={(e) => setAddOnGroups(prev => prev.map((x, idx) => idx === gi ? { ...x, name: e.target.value } : x))}
                    />
                    <button
                      onClick={() => setAddOnGroups(prev => prev.filter((_, idx) => idx !== gi))}
                      className="btn-ghost p-2 text-red-400"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1">
                      <label className="text-[10px] text-gray-400">Min</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="input py-1.5 text-sm"
                        value={group.min}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '' || /^\d*$/.test(val)) {
                            setAddOnGroups(prev => prev.map((x, idx) => idx === gi ? { ...x, min: val === '' ? 0 : Number(val) } : x));
                          }
                        }}
                      />
                    </div>
                    <div className="flex-1">
                      <label className="text-[10px] text-gray-400">Max</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="input py-1.5 text-sm"
                        value={group.max}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '' || /^\d*$/.test(val)) {
                            setAddOnGroups(prev => prev.map((x, idx) => idx === gi ? { ...x, max: val === '' ? 0 : Number(val) } : x));
                          }
                        }}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {group.options.map((opt, oi) => (
                      <div key={oi} className="flex items-center gap-2">
                        <input
                          className="input flex-1 py-1.5 text-sm"
                          placeholder="Option name"
                          value={opt.name}
                          onChange={(e) => setAddOnGroups(prev => prev.map((x, idx) => idx === gi ? {
                            ...x,
                            options: x.options.map((o, oidx) => oidx === oi ? { ...o, name: e.target.value } : o)
                          } : x))}
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          className="input w-20 py-1.5 text-sm"
                          placeholder="₹"
                          value={opt.price === 0 ? '' : opt.price}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '' || /^\d*\.?\d*$/.test(val)) {
                              setAddOnGroups(prev => prev.map((x, idx) => idx === gi ? {
                                ...x,
                                options: x.options.map((o, oidx) => oidx === oi ? { ...o, price: val === '' ? 0 : Number(val) } : o)
                              } : x));
                            }
                          }}
                        />
                        <button
                          onClick={() => setAddOnGroups(prev => prev.map((x, idx) => idx === gi ? {
                            ...x,
                            options: x.options.filter((_, oidx) => oidx !== oi)
                          } : x))}
                          className="btn-ghost p-1.5 text-red-400"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    <button
                      onClick={() => setAddOnGroups(prev => prev.map((x, idx) => idx === gi ? {
                        ...x,
                        options: [...x.options, { name: '', price: 0 }]
                      } : x))}
                      className="btn-ghost text-xs p-1"
                    >
                      <Plus className="w-3 h-3" /> Add Option
                    </button>
                  </div>
                </div>
              ))}
              {addOnGroups.length === 0 && <p className="text-xs text-gray-400 dark:text-gray-600">No add-on groups</p>}
            </div>
          </div>
          {/* Error Message with Retry */}
          {error && (
            <div className="p-3 bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-600 dark:text-red-400 flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 flex-1">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={handleSave}
                disabled={isSubmitting}
                className="btn-secondary text-[11px] py-1 px-2.5 shrink-0 bg-white dark:bg-gray-800 hover:bg-gray-50 border-red-300 dark:border-red-700 text-red-600 dark:text-red-400"
              >
                Retry
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-2 p-3 sm:p-4 border-t border-gray-200 dark:border-gray-800 sticky bottom-0 bg-white dark:bg-gray-900 z-10">
          {!isAdd && onDelete && (
            <button
              type="button"
              onClick={onDelete}
              disabled={isSubmitting}
              className="btn-ghost px-2.5 sm:px-3 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 shrink-0 disabled:opacity-50"
              title="Delete dish"
            >
              <Trash2 className="w-4 h-4" />
              <span className="hidden sm:inline">Delete</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="btn-secondary flex-1 px-3 text-xs sm:text-sm whitespace-nowrap disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSubmitting}
            className="btn-primary flex-1 px-3 text-xs sm:text-sm whitespace-nowrap flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  {uploadStage === 'uploading'
                    ? `Uploading ${activeUploadIndex}/${activeUploadTotal} (${uploadProgress}%)...`
                    : uploadStage === 'confirming'
                      ? 'Confirming...'
                      : uploadStage === 'requesting-url'
                        ? 'Preparing...'
                        : isAdd
                          ? 'Adding Item...'
                          : 'Saving...'}
                </span>
              </>
            ) : error ? (
              <>
                <Upload className="w-4 h-4" />
                <span>Retry</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>{isAdd ? 'Add Item' : 'Save Changes'}</span>
              </>
            )}
          </button>
        </div>
      </div>

    </div>
  );
}

function DeleteItemConfirmModal({
  item,
  isDeleting,
  error,
  onCancel,
  onConfirm,
}: {
  item: MenuItem;
  isDeleting: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-sm animate-fade-in"
        onClick={() => {
          if (!isDeleting) {
            onCancel();
          }
        }}
      />
      <div className="relative card w-full sm:max-w-sm rounded-b-none sm:rounded-2xl animate-slide-up overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-red-50 dark:bg-red-500/10 flex items-center justify-center text-red-600 dark:text-red-400">
              <Trash2 className="w-4 h-4" />
            </div>
            <h2 className="font-bold text-base text-gray-900 dark:text-white">
              Delete Menu Item
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="btn-ghost p-2 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
            Are you sure you want to delete{' '}
            <span className="font-semibold text-gray-900 dark:text-white">
              {item.name}
            </span>
            ? This will permanently delete the item from your menu and remove its image.
          </p>

          {error && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-800 text-xs text-red-600 dark:text-red-400 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="flex gap-2 p-4 border-t border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900">
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="btn-secondary flex-1 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isDeleting}
            className="btn-danger flex-1 flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {isDeleting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Deleting...</span>
              </>
            ) : (
              <>
                <Trash2 className="w-4 h-4" />
                <span>Confirm</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
