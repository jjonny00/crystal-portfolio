// src/caseStudies/system/MediaViewer.jsx
//
// The one place the app knows which lightbox library it uses.
//
// Case-study components only ever call `useMediaViewer().open(slides, index)`
// with our own slide shape, so the implementation behind this boundary can be
// swapped without touching a single case study. The implementation module is
// lazily imported, which keeps the library and its stylesheet out of the
// initial bundle until a reader actually enlarges something.

import React, {
  Suspense,
  createContext,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

const LightboxImpl = lazy(() => import('./MediaViewerLightbox.jsx'));

const MediaViewerContext = createContext(null);

const EMPTY_STATE = { slides: [], index: 0, options: {} };

/**
 * Our slide shape (deliberately not the library's):
 *   { src, alt, caption, note, width, height }
 *   { type: 'video', src, poster, alt, caption, note, width, height }
 * `src` should be the highest-resolution source available for that item.
 * `note` is a second line under the caption. A video plays muted, looping and
 * inline, from its poster.
 *
 * open(slides, index, options): `options.pixelated` draws the set with hard
 * pixel edges (pixel art, already scaled up by whole numbers).
 */
export const MediaViewerProvider = ({ children }) => {
  const [state, setState] = useState(EMPTY_STATE);
  // True from the moment the viewer starts its exit fade until it unmounts.
  const [closing, setClosing] = useState(false);
  const triggerRef = useRef(null);

  const open = useCallback((slides, index = 0, options = {}) => {
    const usable = (Array.isArray(slides) ? slides : [slides]).filter(
      (slide) => slide && slide.src
    );
    if (!usable.length) return;

    // Remember what opened the viewer so focus can be handed back on close.
    triggerRef.current =
      typeof document !== 'undefined' ? document.activeElement : null;

    setClosing(false);
    setState({
      slides: usable,
      index: Math.min(Math.max(index, 0), usable.length - 1),
      options,
    });
  }, []);

  const close = useCallback(() => {
    setClosing(false);
    setState(EMPTY_STATE);
    const trigger = triggerRef.current;
    triggerRef.current = null;
    if (trigger && typeof trigger.focus === 'function') {
      trigger.focus({ preventScroll: true });
    }
  }, []);

  const isOpen = state.slides.length > 0;

  // Published on the document rather than handed upward: the viewer sits deep
  // inside a case study, and the things that need to know it is open — the site
  // nav, above every layer — are nowhere near it in the tree. An attribute of
  // our own, not the library's classes, so this survives swapping the lightbox.
  // 'closing' through the viewer's exit fade, so what steps back for it (the
  // nav's items, the facet map, the frame's scrimmed corners) comes back with
  // the fade rather than after it.
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;

    const root = document.documentElement;
    root.dataset.mediaViewer = closing ? 'closing' : 'open';
    return () => {
      delete root.dataset.mediaViewer;
    };
  }, [isOpen, closing]);

  const value = useMemo(() => ({ open, close, isOpen }), [open, close, isOpen]);

  return (
    <MediaViewerContext.Provider value={value}>
      {children}
      {isOpen && (
        <Suspense fallback={null}>
          <LightboxImpl
            slides={state.slides}
            index={state.index}
            pixelated={Boolean(state.options?.pixelated)}
            onClose={close}
            onExiting={() => setClosing(true)}
          />
        </Suspense>
      )}
    </MediaViewerContext.Provider>
  );
};

const NOOP_VIEWER = Object.freeze({ open: () => {}, close: () => {}, isOpen: false });

/**
 * Returns `{ open, close, isOpen }`. Outside a provider these are inert, so a
 * section component can be rendered standalone (tests, storybook) without
 * blowing up.
 */
export const useMediaViewer = () => {
  const context = useContext(MediaViewerContext);
  return context || NOOP_VIEWER;
};

export default MediaViewerProvider;
