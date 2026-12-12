// src/components/three/WebGLContextWatch.jsx
//
// Inside the <Canvas>. A browser can take the WebGL context away at any time (a
// GPU reset, memory pressure, a phone backgrounding the tab). three asks for it
// back (its own listener calls preventDefault), and most of the time it returns
// and the scene carries on. If it has not come back after RESTORE_GRACE_MS of
// the page being visible, the scene is gone for good: hand the reader Simple
// view (src/simple/viewMode.js) rather than a frozen or empty frame.
//
// Only time on screen counts: a hidden tab gets its context back when it is shown
// again, not before.
//
// The listeners come off when the canvas unmounts. That matters: react-three-fiber
// force-loses the context itself when <Canvas> unmounts (a renderScale change, a
// Restart), after this component's cleanup has run, and that loss is not a failure.

import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { reportSceneFailure } from '../../simple/viewMode';
import { createLogger } from '../../utils/logger';

const logger = createLogger('webgl');

const RESTORE_GRACE_MS = 5000;

const WebGLContextWatch = () => {
  const gl = useThree((state) => state.gl);

  useEffect(() => {
    const canvas = gl.domElement;
    let lost = false;
    let timeoutId = null;

    const clear = () => {
      if (timeoutId !== null) clearTimeout(timeoutId);
      timeoutId = null;
    };

    const arm = () => {
      clear();
      if (!lost || document.hidden) return;
      timeoutId = setTimeout(() => {
        timeoutId = null;
        if (!lost) return;
        if (document.hidden) return;
        reportSceneFailure(new Error('WebGL context lost and not restored'));
      }, RESTORE_GRACE_MS);
    };

    const onLost = () => {
      logger.warn('WebGL context lost; waiting for it to be restored.');
      lost = true;
      arm();
    };
    const onRestored = () => {
      logger.warn('WebGL context restored.');
      lost = false;
      clear();
    };
    const onVisibility = () => arm();

    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    document.addEventListener('visibilitychange', onVisibility);

    if (import.meta.env.DEV) {
      // __loseWebGLContext() loses the scene's context; __loseWebGLContext(2000)
      // gives it back after two seconds (under the grace period, so the scene
      // should carry on).
      globalThis.__loseWebGLContext = (restoreAfterMs = null) => {
        const ext = gl.getContext().getExtension('WEBGL_lose_context');
        if (!ext) return;
        ext.loseContext();
        if (restoreAfterMs != null) setTimeout(() => ext.restoreContext(), restoreAfterMs);
      };
    }

    return () => {
      clear();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      document.removeEventListener('visibilitychange', onVisibility);
      if (import.meta.env.DEV) delete globalThis.__loseWebGLContext;
    };
  }, [gl]);

  return null;
};

export default WebGLContextWatch;
