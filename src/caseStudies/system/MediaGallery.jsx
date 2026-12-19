// src/caseStudies/system/MediaGallery.jsx
//
// Arranges several media items in one slot. Every item routes through
// CaseStudyMedia, so enlargement, lazy loading, alt text, and aspect-ratio
// reservation behave identically to a standalone image — and opening one item
// hands the whole set to the viewer so a reader can page through it.

import React, { useMemo } from 'react';
import CaseStudyMedia from './CaseStudyMedia';
import { useMediaViewer } from './MediaViewer';
import { CaseStudyInline } from './CaseStudyText';

// 4-up is two by two below 1200px, where four across would be too narrow.
export const GALLERY_LAYOUTS = ['2-up', '3-up', '4-up', 'stacked'];

const MediaGallery = ({
  items: suppliedItems = [],
  layout = '2-up',
  /** One caption describing the whole set; items may still caption themselves. */
  caption = null,
  expandable = true,
  fit = 'cover',
  aspectRatio = null,
  className = '',
  ...rest
}) => {
  const usableLayout = GALLERY_LAYOUTS.includes(layout) ? layout : '2-up';
  const viewer = useMediaViewer();
  // An asset slot with nothing to show is null (assetSlots.js): left out.
  const items = useMemo(() => suppliedItems.filter(Boolean), [suppliedItems]);

  const slides = useMemo(
    () =>
      items
        .filter((item) => item && item.src)
        .map((item) => ({
          src: item.fullSrc || item.src,
          alt: item.alt || '',
          caption: typeof item.caption === 'string' ? item.caption : undefined,
        })),
    [items]
  );

  if (!items.length) return null;

  return (
    <figure className={`cs-media ${className}`.trim()} {...rest}>
      <div className="cs-gallery" data-layout={usableLayout}>
        {items.map((item, index) => {
          // The viewer index only counts items that actually have a source.
          const slideIndex = items
            .slice(0, index)
            .filter((candidate) => candidate && candidate.src).length;

          // An item's `key` identifies it in content; it is React's key here,
          // not a prop to spread onto the media (as in MediaRail).
          const { key: itemKey, ...media } = item || {};

          return (
            <CaseStudyMedia
              key={itemKey || media.src || `item-${index}`}
              fit={fit}
              aspectRatio={aspectRatio}
              expandable={expandable}
              onExpand={slides.length ? () => viewer.open(slides, slideIndex) : null}
              {...media}
            />
          );
        })}
      </div>

      {caption && (
        <figcaption className="type-caption cs-caption cs-media__caption">
          {typeof caption === 'string' ? <CaseStudyInline text={caption} /> : caption}
        </figcaption>
      )}
    </figure>
  );
};

export default MediaGallery;
