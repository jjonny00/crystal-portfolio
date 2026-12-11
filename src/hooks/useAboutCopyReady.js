// src/hooks/useAboutCopyReady.js
//
// About's copy comes in as the camera settles into About's orbit, not as the
// scroll lands on the section (which is the moment the camera sets off). The
// camera says when it will land (lib/projectRouteClock's aboutArrival): a timed
// move into About gives its landing time, and the copy starts a little before
// it, so it is coming in as the camera eases into the orbit; a plain chase gives
// only its settle, and the copy starts then. Called once, in App, which brings
// About's scrim and the nav's blur in on the same answer.

import { useEffect, useState, useSyncExternalStore } from 'react';
import { getAboutArrival, subscribeAboutArrival } from '../lib/projectRouteClock';
import { MQ_REDUCED_MOTION } from '../config/breakpoints';
import { useMediaQuery } from './useMediaQuery';

// How long before a timed move lands the copy is let in. AboutSection's own
// spring waits 160ms more, so the fade starts ~140ms before the camera lands
// and is most of the way in as the orbit begins.
const LEAD_MS = 300;
// If the camera never says (a frozen or missing canvas), the copy comes anyway.
const MAX_WAIT_MS = 3000;

export function useAboutCopyReady(onAbout) {
  const arrival = useSyncExternalStore(subscribeAboutArrival, getAboutArrival, getAboutArrival);
  const reducedMotion = useMediaQuery(MQ_REDUCED_MOTION);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!onAbout) {
      setReady(false);
      return undefined;
    }
    // Reduced motion has no move to wait out.
    if (reducedMotion || arrival?.settled) {
      setReady(true);
      return undefined;
    }
    const wait = arrival?.landsAt != null
      ? arrival.landsAt - LEAD_MS - performance.now()
      : MAX_WAIT_MS;
    if (wait <= 0) {
      setReady(true);
      return undefined;
    }
    const timeoutId = setTimeout(() => setReady(true), wait);
    return () => clearTimeout(timeoutId);
  }, [onAbout, arrival, reducedMotion]);

  return onAbout && ready;
}
