// src/keyboard/KeyboardNavButton.jsx
//
// The nav's last item, after CONTACT: a keyboard that opens the shortcuts list
// (KeyboardHelp, also `?`). In the nav's own ink and opacity, so it follows a
// case study's palette and the scene's blend as the labels do. Not on a screen
// with nothing but touch (keyboard.css).

import React from 'react';
import { setKeyboardHelpOpen } from './shortcutPrefs';
import './keyboard.css';

export const KeyboardIcon = ({ width = 26 }) => (
  <svg
    width={width}
    height={(width * 16) / 22}
    viewBox="0 0 22 16"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <rect x="0.75" y="0.75" width="20.5" height="14.5" rx="3" stroke="currentColor" strokeWidth="1.5" />
    <path
      d="M5 5h1M8.5 5h1M12 5h1M15.5 5h1M5 8h1M8.5 8h1M12 8h1M15.5 8h1M7 11.25h8"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

const KeyboardNavButton = ({ color = null, size = 26 }) => (
  <button
    type="button"
    className="site-nav__keys"
    aria-label="Keyboard shortcuts"
    aria-haspopup="dialog"
    title="Keyboard shortcuts (?)"
    onClick={() => setKeyboardHelpOpen(true)}
    style={color ? { color } : undefined}
  >
    <KeyboardIcon width={size} />
  </button>
);

export default KeyboardNavButton;
