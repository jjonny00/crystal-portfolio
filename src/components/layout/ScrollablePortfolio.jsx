// src/components/layout/ScrollablePortfolio.jsx

import React, { useEffect, useRef, useState } from 'react';
import HeroSection from '../sections/HeroSection';
import ProjectFocusSection from '../sections/ProjectFocusSection';
import AboutSection from '../sections/AboutSection';
import { projects } from '../../data/projects';
import { useLayoutConfig } from '../../hooks/useLayoutConfig';
import { useHoverCapable } from '../../hooks/useHoverCapable';
import {
  PROJECT_SECTIONS_FLOW_ATTR,
  consumeLayoutShiftScroll,
  isSectionInFlow,
  setProjectSectionsInFlow
} from '../../navigation/projectSectionsFlow';

const SECTION_SETTLE_DELAY_MS = 220;

const ScrollablePortfolio = ({
  snapSpeed = 'medium',
  hideContent = false,
  viewMode = 'overview',
  activeProjectId = null,
  onActiveProjectChange = null,
  onOpenCaseStudy = null,
  onBackToProject = null,
  onSettledSectionChange = null,
  // About's link into the art wall (App opens it over the scene).
  onOpenArtWall = null,
  onOpenRetrospective = null,
  // A project whose preview copy stays down though its section is settled: the
  // camera is passing through it on the way into its case study (App's
  // Follow Development from Learning to Make Games).
  heldProjectId = null,
  // The camera has come to About (App's useAboutCopyReady): About's copy waits
  // for it, as its scrim does.
  aboutReady = true,
  // The section a deep link lands on (/about, /work/<slug>). Seeded so the first
  // report up is where the reader is arriving rather than a passing 'hero'.
  initialSettledSectionId = 'hero',
  // False while the content sits behind the loader: a section animates in when it
  // turns visible, and that should happen as the loader uncovers it.
  revealed = true
}) => {
  const { variant } = useLayoutConfig();
  const hoverCapable = useHoverCapable();
  const isMobileViewport = variant === 'mobile';
  const containerRef = useRef(null);
  const settleTimeoutRef = useRef(null);

  const [settledSectionId, setSettledSectionId] = useState(initialSettledSectionId);
  // The project sections are in the scroll only while a project is up (see
  // navigation/projectSectionsFlow). Rendered once; switched on the DOM after.
  const [initialProjectsInFlow] = useState(() => Boolean(initialSettledSectionId?.startsWith('project-')));
  const overviewInteractionMode = settledSectionId === 'overview';
  // About's copy waits for the camera to come to About, not just the scroll
  // (App's aboutReady, which brings its scrim in with it). Gated on this
  // component's own settle too, so it goes as soon as the scroll leaves.
  const aboutCopyReady = revealed && settledSectionId === 'about' && aboutReady;

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      const container = document.querySelector('.scroll-container');
      if (container) {
        container.classList.remove('fast-snap', 'medium-snap', 'slow-snap', 'extra-slow-snap', 'no-snap');

        const speedClass = snapSpeed === 'no-snap'
          ? 'no-snap'
          : `${snapSpeed}-snap`;
        container.classList.add(speedClass);

        if (import.meta.env.DEV) console.log('🎯 Applied snap speed:', snapSpeed);
      }
    }, 100);

    return () => clearTimeout(timeoutId);
  }, [snapSpeed]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const sections = Array.from(container.querySelectorAll(':scope > div > section[id]'));
    if (!sections.length) return undefined;

    const getClosestSectionId = () => {
      const containerRect = container.getBoundingClientRect();
      const viewportMidpoint = containerRect.top + containerRect.height / 2;

      let closestId = sections[0].id;
      let closestDistance = Number.POSITIVE_INFINITY;

      sections.forEach((section) => {
        if (!isSectionInFlow(section)) return;
        const rect = section.getBoundingClientRect();
        const sectionMidpoint = rect.top + rect.height / 2;
        const distance = Math.abs(sectionMidpoint - viewportMidpoint);

        if (distance < closestDistance) {
          closestDistance = distance;
          closestId = section.id;
        }
      });

      return closestId;
    };

    const scheduleSettle = () => {
      // The project sections coming or going, with the page held still around
      // the reader: nothing has moved on screen, so nothing unsettles.
      if (consumeLayoutShiftScroll(container.scrollTop)) return;
      const candidateId = getClosestSectionId();

      setSettledSectionId(null);

      if (settleTimeoutRef.current) {
        clearTimeout(settleTimeoutRef.current);
      }

      settleTimeoutRef.current = setTimeout(() => {
        setSettledSectionId(candidateId);
      }, SECTION_SETTLE_DELAY_MS);
    };

    scheduleSettle();

    container.addEventListener('scroll', scheduleSettle, { passive: true });

    return () => {
      container.removeEventListener('scroll', scheduleSettle);
      if (settleTimeoutRef.current) {
        clearTimeout(settleTimeoutRef.current);
      }
    };
  }, []);

  // Settled on the hero, the overview or About: the project sections leave the
  // scroll, so from the overview the next section down is About. Choosing a
  // project puts them back (UnifiedCrystalScene, App's landProjectInScene).
  useEffect(() => {
    if (settledSectionId === 'hero' || settledSectionId === 'overview' || settledSectionId === 'about') {
      setProjectSectionsInFlow(false);
    }
  }, [settledSectionId]);

  // Relay the settled section up so App-level UI (e.g. the About scrim) can stay
  // perfectly in sync with the section the content layer has settled on — this is
  // the same signal that drives each section's `visible` prop, so it responds
  // identically to scrolling and to nav-click jumps.
  useEffect(() => {
    onSettledSectionChange?.(settledSectionId);
  }, [onSettledSectionChange, settledSectionId]);

  useEffect(() => {
    if (!onActiveProjectChange) return;
    if (!settledSectionId || settledSectionId === 'hero' || settledSectionId === 'overview' || settledSectionId === 'about') {
      onActiveProjectChange(null);
      return;
    }

    if (settledSectionId.startsWith('project-')) {
      onActiveProjectChange(settledSectionId.replace('project-', ''));
    }
  }, [onActiveProjectChange, settledSectionId]);

  useEffect(() => {
    const container = document.querySelector('.scroll-container');
    if (!container) return;

    const handleWheel = (e) => {
      // Full-bleed layers over the portfolio (the case-study overlay) own their
      // own scrolling — relaying their wheel events here would scroll both.
      if (e.target.closest?.('.cs-overlay')) return;
      if (!e.target.closest('.scroll-container')) {
        container.scrollBy({ top: e.deltaY });
      }
    };

    window.addEventListener('wheel', handleWheel, { passive: true });
    return () => window.removeEventListener('wheel', handleWheel);
  }, []);

  return (
    <div
      ref={containerRef}
      className="scroll-container"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: '100vh',
        overflowY: 'auto',
        overflowX: 'hidden',
        // Deliberately no z-index. This was 10, sitting above the canvas at 1 and
        // the scrims at 5 — but a z-index makes this container a stacking
        // context, and a stacking context is an isolation boundary: copy inside
        // it can only blend with what is painted inside it, which is nothing.
        // The whole fixed stack (canvas, scrims, energy line) gave up its
        // z-indexes together, and they now paint in the order App renders them —
        // the same order they were in — so the layers stay put and the copy can
        // reach the scene behind it. See legibility.css.
        WebkitOverflowScrolling: 'touch',
        backgroundColor: 'transparent',
        // The settled overview hands pointer input to the 3D canvas underneath so
        // the fragments can be hovered and clicked. That hand-off only makes sense
        // for a mouse: the canvas is fixed-position and is not an ancestor of this
        // container, so on touch any gesture it swallows is a gesture this
        // container never sees — scrolling stops dead and there is no swipe left to
        // get back out of the overview. Touch keeps this container live and reaches
        // the crystal through OverviewTouchPicker instead.
        pointerEvents: overviewInteractionMode && hoverCapable ? 'none' : 'auto',
        margin: 0,
        padding: 0,
        boxSizing: 'border-box',
        opacity: hideContent ? 0 : 1
      }}
    >
      <div
        {...{ [PROJECT_SECTIONS_FLOW_ATTR]: initialProjectsInFlow ? 'true' : 'false' }}
        style={{
          width: '100%',
          position: 'relative',
          opacity: hideContent ? 0 : 1
        }}
      >
        <section
          id="hero"
          className="scroll-section"
          data-headline-color="#FFFCEE"
          style={{
            height: '100vh',
            minHeight: '100vh',
            maxHeight: '100vh',
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            width: '100%',
            margin: 0,
            padding: 0,
            boxSizing: 'border-box',
            pointerEvents: 'auto'
          }}
        >
        </section>

        {/* The hero's copy, in a layer of its own that holds still at the top of
            the screen for the whole scroll (hero-section.css, .hero-layer), so
            leaving the hero fades the copy out where it stands rather than
            scrolling it away. After #hero so it paints over that section, before
            the rest so they paint over it; it takes no room in the scroll, and
            hidden it is inert, so nothing under it loses a click. */}
        <div className="hero-layer">
          <HeroSection visible={revealed && settledSectionId === 'hero'} isMobile={isMobileViewport} />
        </div>

        <section
          id="overview"
          className="scroll-section"
          style={{
            scrollSnapAlign: 'start',
            scrollSnapStop: 'normal',
            height: '100vh',
            minHeight: '100vh',
            maxHeight: '100vh',
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            width: '100%',
            margin: 0,
            padding: 0,
            boxSizing: 'border-box',
            pointerEvents: 'none'
          }}
        />

        {projects.map((project) => {
          const sectionId = `project-${project.facetKey || project.id}`;
          return (
            <section
              key={project.id}
              id={sectionId}
              className="scroll-section project"
              data-headline-color={project.color}
              style={{
                height: '100vh',
                minHeight: '100vh',
                maxHeight: '100vh',
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                width: '100%',
                margin: 0,
                padding: 0,
                boxSizing: 'border-box',
                pointerEvents: 'auto'
              }}
            >
              <ProjectFocusSection
                project={project}
                isMobile={isMobileViewport}
                visible={
                  revealed &&
                  settledSectionId === sectionId &&
                  heldProjectId !== (project.facetKey || project.id)
                }
                viewMode={viewMode}
                isActiveProject={activeProjectId === (project.facetKey || project.id)}
                onOpenCaseStudy={onOpenCaseStudy}
                onBackToProject={onBackToProject}
              />
            </section>
          );
        })}

        <section
          id="about"
          className="scroll-section"
          style={{
            height: '100vh',
            minHeight: '100vh',
            maxHeight: '100vh',
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            width: '100%',
            margin: 0,
            padding: 0,
            boxSizing: 'border-box',
            pointerEvents: 'auto'
          }}
        >
          <AboutSection
            visible={aboutCopyReady}
            isMobile={isMobileViewport}
            onOpenArtWall={onOpenArtWall}
            onOpenRetrospective={onOpenRetrospective}
          />
        </section>
      </div>
    </div>
  );
};

export default ScrollablePortfolio;
