// src/components/sections/HeroSection.jsx

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { animated, easings, useSprings } from '@react-spring/web';

import useProjectHeadlineColor from '../../hooks/useProjectHeadlineColor';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { MQ_REDUCED_MOTION } from '../../config/breakpoints';
import { getIntroTimeline, subscribeIntroTimeline } from '../../lib/introTimeline';
import { getHeroReformStart } from '../../lib/heroReformClock';
import { HERO_RETURN_CINEMATIC } from '../../config/heroOverviewCinematicConfig';
import Headline from '../ui/Headline';
import Cta from '../ui/Cta';
import '../../styles/hero-section.css';
// The intro, long and short. Same shape as a project's `mobile` block in
// data/projects.js: the phone gets its own tighter cut rather than the desktop
// paragraph reflowed down a narrow column. Shared with the prerendered page.
import {
  HERO_BODY_COPY as BODY_COPY,
  HERO_BODY_EMPHASIS,
  HERO_CTA_LABEL,
  HERO_HEADLINE_LINES,
} from '../../data/siteCopy';

const EMPHASIS_PATTERN = new RegExp(`\\b(${HERO_BODY_EMPHASIS.join('|')})\\b`);

/** The copy with its emphasised words in <strong>. */
const withEmphasis = (text) => text
  .split(EMPHASIS_PATTERN)
  .map((part, index) => (index % 2 ? <strong key={index}>{part}</strong> : part));

// The copy comes in a piece at a time: the headline's two lines, then the
// paragraph, then the CTA. Each entry is [starts at (ms), rise length (ms), fade
// length (ms)]: the headline lines rise into place on the rise length but keep
// fading in for longer; the paragraph and CTA only fade, slowly (rise 0).
//
// On the first load the schedule is timed against the camera intro
// (lib/introTimeline, from the moment the camera starts moving): the first line a
// second in, the second a beat after, and the paragraph and CTA once the camera
// has settled on the hero (the intro is 4.4s and its last stretch is
// imperceptibly slow).
const INTRO_SCHEDULE = [[1000, 800, 1600], [2200, 800, 1600], [4300, 0, 1600], [4900, 0, 1600]];
// Coming back to the hero, or arriving with no intro: the same order, close together.
// While the crystal is reforming (back from the index), it starts once the reform
// is HERO_RETURN_CINEMATIC.headlineAt of the way through its time, not as the
// scroll settles, so the headline comes in as the fragments close up.
const QUICK_SCHEDULE = [[150, 600, 1000], [270, 600, 1000], [600, 0, 1000], [900, 0, 1000]];
const PIECE_COUNT = INTRO_SCHEDULE.length;
const quickScheduleStart = () => {
  const now = performance.now();
  const reformStart = getHeroReformStart();
  if (reformStart == null) return now;
  return Math.max(now, reformStart + HERO_RETURN_CINEMATIC.reformSeconds * 1000 * HERO_RETURN_CINEMATIC.headlineAt);
};
// Shown without waiting if the intro was expected but never starts.
const INTRO_START_FALLBACK_MS = 2000;
const HIDE_MS = 300;
// Hidden, a headline line goes back to where its next rise starts this long
// after it began to fade: a beat after it is out of sight, never during.
const RESET_AFTER_HIDE_MS = HIDE_MS + 200;
const RISE_PX = 24;

/**
 * Hero Section Component
 * Full viewport introduction with crystal metaphor.
 *
 * The CTA's arrow is the anchor the vertical energy line is measured from
 * (`data-hero-rail-anchor`) — see VerticalEnergyLine.jsx. Keeping the CTA in
 * normal flow rather than absolutely positioned is what lets the rail derive its
 * x and starting y from layout instead of viewport coordinates.
 */
const HeroSection = ({
  visible = true,
  onScrollHint = null
}) => {
  useProjectHeadlineColor();
  const reducedMotion = useMediaQuery(MQ_REDUCED_MOTION);
  const introTimeline = useSyncExternalStore(subscribeIntroTimeline, getIntroTimeline, getIntroTimeline);

  // How many pieces are in (0-4), and the schedule bringing them in. A schedule is
  // fixed when the hero becomes visible and runs to the end, so the intro landing
  // part-way through never reshuffles it; hiding the hero resets it.
  const [shownCount, setShownCount] = useState(0);
  const [schedule, setSchedule] = useState(QUICK_SCHEDULE);
  const sessionRef = useRef({ scheduled: false, timers: [] });

  useEffect(() => {
    const session = sessionRef.current;
    const clearTimers = () => {
      session.timers.forEach(clearTimeout);
      session.timers = [];
    };
    if (!visible) {
      clearTimers();
      session.scheduled = false;
      setShownCount(0);
      return;
    }
    if (session.scheduled) return;

    const run = (steps, startedAt) => {
      clearTimers();
      session.scheduled = true;
      setSchedule(steps);
      steps.forEach(([at], index) => {
        session.timers.push(setTimeout(
          () => setShownCount((count) => Math.max(count, index + 1)),
          Math.max(0, startedAt + at - performance.now()),
        ));
      });
    };

    if (introTimeline.phase === 'running') {
      run(INTRO_SCHEDULE, introTimeline.startedAt);
    } else if (introTimeline.phase === 'pending') {
      // Behind the loader the camera has not started yet: wait for it (this effect
      // runs again when it does), but not forever.
      if (!session.timers.length) {
        session.timers.push(setTimeout(() => run(QUICK_SCHEDULE, performance.now()), INTRO_START_FALLBACK_MS));
      }
    } else {
      run(QUICK_SCHEDULE, quickScheduleStart());
    }
  }, [visible, introTimeline]);

  useEffect(() => () => sessionRef.current.timers.forEach(clearTimeout), []);

  const [springs] = useSprings(PIECE_COUNT, (index) => {
    const shown = index < shownCount;
    const [, riseMs, fadeMs] = schedule[index];
    return {
      opacity: shown ? 1 : 0,
      y: shown || reducedMotion || !riseMs ? 0 : RISE_PX,
      // Leaving only fades: the copy holds still where it stands (.hero-layer),
      // and a line drops back to where its next rise starts once it is out of
      // sight, not while it fades.
      delay: (key) => (!shown && key === 'y' ? RESET_AFTER_HIDE_MS : 0),
      immediate: (key) => !shown && key === 'y',
      // The fade on a gentler curve than the rise, so the longer fade reads as a
      // fade rather than a quick pop with a long, invisible tail.
      config: (key) => ({
        duration: shown ? (key === 'opacity' ? fadeMs : riseMs) : HIDE_MS,
        easing: key === 'opacity' ? easings.easeOutSine : easings.easeOutCubic,
      }),
    };
  }, [shownCount, schedule, reducedMotion]);
  const pieceStyle = (index) => ({
    opacity: springs[index].opacity,
    transform: springs[index].y.to((y) => `translateY(${y}px)`),
  });

  const handleScrollHint = () => {
    if (onScrollHint) {
      onScrollHint();
      return;
    }

    // `.scroll-container` is the real scroller (see scroll-snap.css), not the
    // document — scrolling the window here would do nothing.
    const container = document.querySelector('.scroll-container');
    const overview = document.getElementById('overview');

    if (container && overview) {
      container.scrollTo({ top: overview.offsetTop, behavior: 'smooth' });
      return;
    }

    window.scrollTo({ top: window.innerHeight, behavior: 'smooth' });
  };

  // The CTA's ↓ carries the rail anchor: the vertical line runs down out of
  // it, measured by offsetLeft/offsetWidth (VerticalEnergyLine). Its box is
  // the arrow at rest, its shaft its centre; the 5px it extends engaged is
  // reserved below it (cta.css), so the line's start never moves.
  const railAnchor = { 'data-hero-rail-anchor': '' };

  return (
    // Inert while it is not the section on screen: its copy fades out but stays
    // in place, and Tab or a screen reader would still find it there.
    <div className="hero-section" inert={visible ? undefined : ''}>
      <div className="hero-section__content">
        <div className="hero-section__headline-block">
          {/* Phones: the scrim under the copy (hero-section.css), from a little
              above the headline to the screen's foot. It comes and goes with
              the headline's first line, so the intro's crystal is never
              darkened before there is copy to hold. */}
          <animated.div
            className="hero-section__scrim"
            aria-hidden="true"
            style={{ opacity: springs[0].opacity }}
          />
          {/* Block, not Headline's default inline-block: the lines are sized to
              the column, so the heading's box should be the column too. */}
          {/* The type class goes on each line, not the heading: the lines are two
              sizes, and the style's -0.02em tracking resolves to px where it is
              declared, so set on the heading it would track both at the heading's
              own size. */}
          <Headline as="h1" className="hero-section__title" style={{ display: 'block' }}>
            <span className="visually-hidden">Jon Shaw: </span>
            {/* A space between the lines: they are blocks, so it changes nothing
                on screen, but without it the heading reads "SYSTEMSBENEATH". */}
            {HERO_HEADLINE_LINES.map((line, index) => (
              <React.Fragment key={line}>
                {index > 0 && ' '}
                <animated.span
                  style={pieceStyle(index)}
                  className={`type-headline-lg hero-section__title-line hero-section__title-line--${index + 1}`}
                >
                  {line}
                </animated.span>
              </React.Fragment>
            ))}
          </Headline>
        </div>

        <animated.div style={pieceStyle(2)} className="hero-section__body-block">
          <p className="type-body-lg hero-section__body-copy">
            {withEmphasis(BODY_COPY)}
          </p>
        </animated.div>

        <animated.div style={pieceStyle(3)} className="hero-section__cta-block">
          {/* The arrow and the label are one target; the vertical line
              running on down from the arrow is a layer of its own
              (VerticalEnergyLine) and takes no clicks. */}
          <Cta
            variant="primary"
            arrow="down"
            arrowProps={railAnchor}
            className="hero-section__cta"
            onClick={handleScrollHint}
          >
            {HERO_CTA_LABEL}
          </Cta>
        </animated.div>
      </div>
    </div>
  );
};

export default HeroSection;
