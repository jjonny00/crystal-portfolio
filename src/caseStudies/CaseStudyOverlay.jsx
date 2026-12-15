// src/caseStudies/CaseStudyOverlay.jsx
//
// Mounts a case study over the portfolio. It is a self-contained scrolling
// layer: the crystal scene, the scroll-driven camera, and the project sections
// underneath keep their state untouched, so closing a case study returns the
// reader exactly where they were.
//
// Sits below the top navigation (z-index 10000) so the site nav stays usable
// and visible, matching the reference designs.
//
// Entry runs in two beats: the project colour washes up first (a plain backdrop
// that is present before the lazily-loaded case study arrives), then the hero
// content fades in on a stagger. Exit fades the whole layer out, revealing the
// crystal — which has already resumed rendering by then.

import React, { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getCaseStudyEntry, hasCaseStudy, loadCaseStudy } from './registry';
import {
  backgroundColorForTone,
  foregroundColorForTone,
  normalizeCaseStudyColors,
} from './system/caseStudyTheme';
import { CaseStudyExitContext } from './system/caseStudyExit';
import { CaseStudyNavContext } from './system/caseStudyNav';
import {
  CASE_STUDY_ENTER,
  CASE_STUDY_EXIT_MS,
  caseStudyEnterCssVars,
  caseStudyOpaqueAtMs,
} from './transitionTiming';

// Exported so the nav scrim can be placed between this layer and the nav — it
// has to blur the case study's content without blurring the bar it sits under.
export const OVERLAY_Z_INDEX = 9000;

// Vertical probe point used to work out which section tone the fixed top nav is
// sitting on, so the nav can recolour itself for contrast.
const NAV_PROBE_Y = 44;

// A section that shows the scene through it keeps the renderer awake this far
// outside the viewport, so the crystal is already drawing by the time it scrolls
// back into view rather than thawing into an empty frame.
const SCENE_KEEPALIVE_MARGIN = 240;

// React.lazy components must be stable across renders or the tree remounts on
// every parent update; cache one per slug.
const lazyComponentCache = new Map();

// Case studies whose module has already arrived (preloadCaseStudy). Rendered
// directly rather than through React.lazy, which would still suspend for one
// pass and blank the layer even though the code is in hand. That pass matters
// for a deep link: the page is already on screen from the prerendered HTML, and
// the app has to take it over without a flash of nothing.
const resolvedComponentCache = new Map();

/**
 * Fetches a case study's module ahead of rendering it. The prerender awaits it so
 * renderToString gets the whole page; the client awaits it before mounting on a
 * /work/<slug> deep link.
 */
export const preloadCaseStudy = (slug) =>
  loadCaseStudy(slug).then((module) => {
    resolvedComponentCache.set(slug, module.default);
    return module.default;
  });

/**
 * The layer's scrollbar: always the same two colours — the project colour as the
 * track, the second colour as the thumb (tone b's pair, swapped) — whatever
 * section is on screen. It
 * used to follow the section under the nav, which flipped the bar's colours at
 * every tone change. Opaque, too: a see-through track showed the scene loading
 * behind it, and the portfolio's own scrollbar underneath. caseStudy.css
 * applies these.
 */
const scrollbarColorsFor = (colors) => ({
  '--cs-scrollbar-track': foregroundColorForTone('b', colors),
  '--cs-scrollbar-thumb': backgroundColorForTone('b', colors),
});

const getLazyCaseStudy = (slug) => {
  if (!lazyComponentCache.has(slug)) {
    lazyComponentCache.set(
      slug,
      lazy(() => loadCaseStudy(slug))
    );
  }
  return lazyComponentCache.get(slug);
};

const CaseStudyOverlay = ({
  project,
  open = false,
  onClose,
  onToneChange = null,
  /** Reports whether any on-screen section is showing the 3D scene through it. */
  onSceneNeededChange = null,
  /**
   * Start already open, with no wash and no entrance stagger. For arriving on a
   * case study's own URL, where the page is already showing (prerendered) and
   * animating it in again would only replay what the reader has seen. Read on
   * mount only; a later open animates as usual.
   */
  initiallyOpen = false,
  /** With `initiallyOpen`: where the reader had already scrolled the prerendered page. */
  initialScrollTop = 0,
  /**
   * With `initiallyOpen`: `{ label, onExit }` to use in place of the case study's
   * own "Close case study" for as long as the reader stays on the case study they
   * arrived on. They came from outside the site and have no project to go back
   * to. See system/caseStudyExit.js.
   */
  arrivalExit = null,
  /** How long closing fades the layer out (CASE_STUDY_RETURN_EXIT_MS going back to the project). */
  exitMs = CASE_STUDY_EXIT_MS,
  /**
   * `{ onSelectProject, onViewAllWork }`: the host's ways on from the end of the
   * case study (NextProjectSection). Without them its links are plain links.
   */
  navigation = null,
  /**
   * The page within the case study, for one that has pages of its own (the
   * devlog: 'devlog/<slug>' for an entry, null for its archive). Passed on
   * through CaseStudyNavContext; `navigation.onNavigateSubpath` moves it.
   */
  subpath = null,
  /**
   * Another layer is open over this one (Learning to Make Games over the
   * devlog): it stays mounted, where the reader left it, but inert.
   */
  covered = false,
}) => {
  const scrollRef = useRef(null);
  const slug = project?.caseStudySlug || null;
  const navProjectId = project?.facetKey || project?.id || null;
  const navContext = useMemo(
    () => ({ projectId: navProjectId, subpath, ...navigation }),
    [navProjectId, subpath, navigation]
  );
  const supported = hasCaseStudy(slug);
  const entryMode = getCaseStudyEntry(slug);

  // 'closed' -> 'entering' -> 'open' -> 'exiting' -> 'closed'. The exit phase is
  // why closing cannot just unmount: the layer has to stay up while it fades.
  const startOpen = initiallyOpen && open && supported;
  const [phase, setPhase] = useState(startOpen ? 'open' : 'closed');
  const [backdropUp, setBackdropUp] = useState(startOpen);
  // True from an instant start until the layer first closes.
  const [instant, setInstant] = useState(startOpen);
  if (instant && phase !== 'open') setInstant(false);

  const colors = useMemo(
    () => normalizeCaseStudyColors(project?.caseStudyColors),
    [project?.caseStudyColors]
  );
  // Case study heroes are tone "a", so the wash that precedes the content is the
  // hero's own background — the seam between them is invisible.
  const entryColor = backgroundColorForTone('a', colors);

  // Drive the phase from `open`. Reopening mid-exit picks the layer back up
  // rather than waiting for it to finish disappearing.
  useEffect(() => {
    if (open && supported) {
      if (phase === 'closed' || phase === 'exiting') setPhase('entering');
    } else if (phase === 'entering' || phase === 'open') {
      setPhase('exiting');
    }
  }, [open, supported, phase]);

  useEffect(() => {
    if (phase !== 'exiting') return undefined;
    const timeoutId = setTimeout(() => setPhase('closed'), exitMs);
    return () => clearTimeout(timeoutId);
    // The length it started with; a later prop change does not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Raise the colour wash one frame after mount so the transition has a 0 -> 1
  // to animate rather than starting at its end state.
  useEffect(() => {
    if (phase === 'closed') {
      setBackdropUp(false);
      return undefined;
    }
    if (phase !== 'entering') return undefined;

    const frameId = requestAnimationFrame(() => setBackdropUp(true));
    const timeoutId = setTimeout(() => setPhase('open'), caseStudyOpaqueAtMs);
    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(timeoutId);
    };
  }, [phase]);

  const mounted = phase !== 'closed';
  const exiting = phase === 'exiting';

  // Taking over a prerendered page the reader may already be partway down.
  // Before paint, so the swap never shows the top of the page.
  useLayoutEffect(() => {
    if (startOpen && initialScrollTop && scrollRef.current) {
      scrollRef.current.scrollTop = initialScrollTop;
    }
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Every open starts at the top of the case study, regardless of where the
  // reader left the previous one.
  useEffect(() => {
    if (phase === 'entering') {
      scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [phase, slug]);

  // Report the tone under the top nav so it can stay legible over both the
  // light and dark sections. The mutation observer covers the first paint after
  // the lazily-loaded case study mounts; `null` on unmount hands the nav back to
  // its normal portfolio treatment, but not until the layer has finished fading.
  useEffect(() => {
    const node = scrollRef.current;
    if (!mounted || !node) return undefined;

    const toneAt = (sections, y) => {
      for (const section of sections) {
        const rect = section.getBoundingClientRect();
        if (rect.top <= y && rect.bottom > y) return section.dataset.tone;
      }
      // (Nothing to probe yet means the case study chunk has not mounted, so
      // what is there is the colour wash: the hero's tone, 'a'.)
      return 'a';
    };

    const updateTone = () => {
      const sections = node.querySelectorAll('.cs-section[data-tone]');
      onToneChange?.(toneAt(sections, NAV_PROBE_Y));
    };

    // Sections that paint no background of their own show the crystal through
    // them, so the scene has to keep rendering while any of them is near the
    // viewport — freezing it would leave a hole where the scene should be.
    const updateSceneNeed = () => {
      if (!onSceneNeededChange) return;
      // A reveal-mode layer has no wash, so until the case study chunk mounts
      // there is nothing in it at all and the whole scene is what shows. The
      // first open of any case study fetches that chunk; freezing on the usual
      // timer while it was still arriving hid the canvas over an empty layer —
      // a flash of the bare black page.
      if (entryMode === 'reveal' && !node.querySelector('.cs-section')) {
        onSceneNeededChange(true);
        return;
      }
      const transparent = node.querySelectorAll('.cs-section[data-surface="none"]');
      const viewportHeight = window.innerHeight;
      for (const section of transparent) {
        const rect = section.getBoundingClientRect();
        if (
          rect.bottom > -SCENE_KEEPALIVE_MARGIN &&
          rect.top < viewportHeight + SCENE_KEEPALIVE_MARGIN
        ) {
          onSceneNeededChange(true);
          return;
        }
      }
      onSceneNeededChange(false);
    };

    const update = () => {
      updateTone();
      updateSceneNeed();
    };

    update();
    node.addEventListener('scroll', update, { passive: true });
    const observer = new MutationObserver(update);
    observer.observe(node, { childList: true, subtree: true });

    return () => {
      node.removeEventListener('scroll', update);
      observer.disconnect();
      onToneChange?.(null);
      onSceneNeededChange?.(false);
    };
  }, [mounted, onToneChange, onSceneNeededChange, slug, entryMode]);

  if (!mounted || !supported) return null;

  const CaseStudy = resolvedComponentCache.get(slug) || getLazyCaseStudy(slug);

  return (
    <div
      ref={scrollRef}
      className="cs-overlay"
      data-case-study={slug}
      data-phase={phase}
      data-entry={entryMode}
      data-instant={instant ? '' : undefined}
      inert={covered ? '' : undefined}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: OVERLAY_Z_INDEX,
        overflowY: 'auto',
        overflowX: 'hidden',
        WebkitOverflowScrolling: 'touch',
        overscrollBehavior: 'contain',
        // Exit fades the layer as a whole. `.cs-overlay` is viewport-sized and
        // already fixed, so becoming a containing block mid-fade does not move
        // the fixed back button inside it.
        opacity: exiting ? 0 : 1,
        transition: `opacity ${exitMs}ms ease`,
        pointerEvents: exiting ? 'none' : 'auto',
        // The stylesheet composes its stagger from these, so the CSS and the
        // phase machine can never disagree about the timing.
        ...caseStudyEnterCssVars,
        ...scrollbarColorsFor(colors),
      }}
    >
      {/* The colour wash. Inline-styled on purpose: it has to be paintable
          before the case study chunk (and its stylesheet) has loaded. Omitted in
          reveal mode, where the point is that nothing covers the scene. */}
      {entryMode !== 'reveal' && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: entryColor,
            opacity: backdropUp ? 1 : 0,
            transition: instant
              ? 'none'
              : `opacity ${CASE_STUDY_ENTER.washMs}ms ease-out ${CASE_STUDY_ENTER.offsetMs}ms`,
            pointerEvents: 'none',
          }}
        />
      )}

      <CaseStudyExitContext.Provider value={instant ? arrivalExit : null}>
        <CaseStudyNavContext.Provider value={navContext}>
          <Suspense fallback={null}>
            <CaseStudy project={project} onClose={onClose} />
          </Suspense>
        </CaseStudyNavContext.Provider>
      </CaseStudyExitContext.Provider>
    </div>
  );
};

export default CaseStudyOverlay;
