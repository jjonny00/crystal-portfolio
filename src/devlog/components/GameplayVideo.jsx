// src/devlog/components/GameplayVideo.jsx
//
// A gameplay clip in an entry.
//
//   <GameplayVideo
//     src="/media/devlog/<entry>/remnant-chain.mp4"
//     poster="/media/devlog/<entry>/remnant-chain.webp"
//     title="Three Remnants detonating in sequence"   // its accessible name
//     caption="Optional caption."
//     loop                                             // optional
//     autoPlay                                         // optional: plays muted while on screen
//     size="wide"                                      // "text" | "wide" (default) | "full"
//   />
//
// Always muted to start, always with controls, so sound is the reader's choice.
// A click anywhere on the clip plays or pauses it, and one video plays at a
// time, site-wide (lib/videoFocus.js): starting this one stops any other, and
// with autoPlay it waits rather than interrupt a video the reader chose.
// Nothing downloads until it is played (or, with autoPlay, scrolled to), and
// autoPlay is ignored for a reader who prefers reduced motion: they get the
// poster and the play button. Its shape comes from the poster, measured at
// build time; `aspectRatio` sets it by hand. Leave `src` out to hold the space
// for a clip still to come.

import React, { useEffect, useRef, useState } from 'react';
import CaseStudyMedia from '../../caseStudies/system/CaseStudyMedia';
import { MEDIA_SIZES } from './MediaFigure';
import { markAutoStart } from '../../lib/videoFocus';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

// The browser's own control bar along the bottom of the clip (scrubber,
// volume, full screen): clicks there are its, not a play/pause.
const CONTROL_BAR = 56;

// A click anywhere else on the clip plays or pauses it. Browsers' own players
// differ here (Chrome toggles a clip it has played, about 250ms later, after
// waiting to rule out a double-click; Firefox toggles at once), so the click
// is marked handled, which keeps theirs out of it, and the clip is settled
// again after their turn in case one does not listen. Full screen is the
// control bar’s button (Chrome’s double-click to full screen may go with
// its click handling).
const togglePlayback = (event) => {
  const video = event.currentTarget;
  if (event.clientY > video.getBoundingClientRect().bottom - CONTROL_BAR) return;
  event.preventDefault();
  const play = video.paused;
  const settle = () => {
    if (play && video.paused) video.play?.().catch(() => {});
    else if (!play && !video.paused) video.pause();
  };
  settle();
  setTimeout(settle, 0);
};

const usePrefersReducedMotion = () => {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.(REDUCED_MOTION_QUERY).matches
  );
  useEffect(() => {
    const query = window.matchMedia?.(REDUCED_MOTION_QUERY);
    if (!query) return undefined;
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
};

const GameplayVideo = ({
  src = null,
  poster = null,
  title = 'Gameplay video',
  caption = null,
  loop = false,
  autoPlay = false,
  aspectRatio = '16 / 9',
  size = 'wide',
  placeholder = null,
  className = '',
}) => {
  const videoRef = useRef(null);
  const reducedMotion = usePrefersReducedMotion();
  const playsWhenVisible = Boolean(src) && autoPlay && !reducedMotion;

  // Plays while at least half of it is on screen, pauses when it leaves, so a
  // clip never runs where nobody can see it.
  useEffect(() => {
    const video = videoRef.current;
    if (!playsWhenVisible || !video || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          if (!video.paused) return;
          markAutoStart(video);
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [playsWhenVisible]);

  return (
    <CaseStudyMedia
      className={`dl-media dl-media--${MEDIA_SIZES.includes(size) ? size : 'wide'} ${className}`.trim()}
      caption={caption}
      aspectRatio={aspectRatio}
      placeholder={src ? null : placeholder || title}
    >
      {src ? (
        <video
          ref={videoRef}
          className="dl-video"
          src={src}
          poster={poster || undefined}
          aria-label={title}
          muted
          playsInline
          controls
          onClick={togglePlayback}
          loop={loop}
          preload={playsWhenVisible ? 'metadata' : 'none'}
        />
      ) : null}
    </CaseStudyMedia>
  );
};

export default GameplayVideo;
