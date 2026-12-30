'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MenuItemImage } from '@/data/mockData';
import { FoodImage } from './FoodImage';

interface FoodImageCarouselProps {
  images?: (MenuItemImage | string)[];
  fallbackImage?: string | null;
  name: string;
  className?: string;
}

/**
 * Displays a swipeable/navigable carousel when a menu item has multiple images,
 * falling back cleanly to a single FoodImage when 0 or 1 image is present.
 */
export function FoodImageCarousel({
  images,
  fallbackImage,
  name,
  className = '',
}: FoodImageCarouselProps) {
  const imageUrls = useMemo(() => {
    const resolved: string[] = [];
    if (Array.isArray(images)) {
      const sorted = [...images].sort((a, b) => {
        const orderA = typeof a === 'string' ? 0 : a.display_order;
        const orderB = typeof b === 'string' ? 0 : b.display_order;
        return orderA - orderB;
      });
      for (const entry of sorted) {
        const url = typeof entry === 'string' ? entry : entry?.image_url;
        if (url && url !== 'placeholder' && !resolved.includes(url)) {
          resolved.push(url);
        }
      }
    }
    if (resolved.length === 0 && fallbackImage && fallbackImage !== 'placeholder') {
      resolved.push(fallbackImage);
    }
    return resolved;
  }, [images, fallbackImage]);

  const [activeIndex, setActiveIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  useEffect(() => {
    if (activeIndex >= imageUrls.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, imageUrls.length]);

  if (imageUrls.length <= 1) {
    return <FoodImage image={imageUrls[0] ?? fallbackImage} name={name} className={className} />;
  }

  const goPrev = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    setActiveIndex((prev) => (prev === 0 ? imageUrls.length - 1 : prev - 1));
  };

  const goNext = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    setActiveIndex((prev) => (prev === imageUrls.length - 1 ? 0 : prev + 1));
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;

    if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy)) {
      e.stopPropagation();
      if (dx < 0) {
        setActiveIndex((prev) => (prev === imageUrls.length - 1 ? 0 : prev + 1));
      } else {
        setActiveIndex((prev) => (prev === 0 ? imageUrls.length - 1 : prev - 1));
      }
    }
  };

  return (
    <div
      className={`relative overflow-hidden select-none group/carousel ${className}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Slide track */}
      <div
        className="flex h-full w-full transition-transform duration-300 ease-out"
        style={{ transform: `translateX(-${activeIndex * 100}%)` }}
      >
        {imageUrls.map((url, idx) => (
          <div key={`${url}-${idx}`} className="w-full h-full shrink-0">
            <FoodImage image={url} name={`${name} (${idx + 1}/${imageUrls.length})`} className="w-full h-full" />
          </div>
        ))}
      </div>

      {/* Top-left count pill (leaves top-right availability, bottom-left rating, bottom-right offer clear) */}
      <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded-full bg-black/55 backdrop-blur-sm text-white text-[10px] font-semibold pointer-events-none">
        {activeIndex + 1}/{imageUrls.length}
      </div>

      {/* Prev / Next arrows */}
      <button
        type="button"
        onClick={goPrev}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            goPrev(e);
          }
        }}
        aria-label={`Previous photo for ${name}`}
        className="absolute left-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-hover/carousel:opacity-100 focus:opacity-100"
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={goNext}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            goNext(e);
          }
        }}
        aria-label={`Next photo for ${name}`}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-hover/carousel:opacity-100 focus:opacity-100"
      >
        <ChevronRight className="w-4 h-4" />
      </button>

      {/* Bottom indicator dots */}
      <div
        className="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-black/40 backdrop-blur-sm px-2 py-1 rounded-full"
        onClick={(e) => e.stopPropagation()}
      >
        {imageUrls.map((_, idx) => (
          <button
            key={idx}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setActiveIndex(idx);
            }}
            aria-label={`Show photo ${idx + 1} of ${imageUrls.length}`}
            className={`rounded-full transition-all ${
              idx === activeIndex
                ? 'w-3 h-1.5 bg-white'
                : 'w-1.5 h-1.5 bg-white/55 hover:bg-white/80'
            }`}
          />
        ))}
      </div>
    </div>
  );
}
