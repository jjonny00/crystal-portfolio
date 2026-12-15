// src/keyboard/AccessibilityNavButton.jsx
//
// The nav's last item, after CONTACT: the accessibility dialog
// (AccessibilityDialog, also `?`). The icon is the universal access figure in a
// circle (after the UN's accessibility logo), the sign for access in general
// that operating systems use for their accessibility settings. In the nav's
// own ink and opacity, so it follows a case study's palette and the scene's
// blend as the labels do. Hidden on touch-only screens (accessibility.css): the
// dialog is mostly keyboard shortcuts, and the phone nav has no room for it.
//
// `aria-keyshortcuts` tells assistive tech the button has a key, `?`, and the
// tooltip shows it: both only while single-key shortcuts are on (the dialog's
// setting), so neither names a key that does nothing.

import React from 'react';
import { setAccessibilityDialogOpen, useCharacterKeysEnabled } from './shortcutPrefs';
import './accessibility.css';

// Tabler Icons' "accessible" (outline, v3.58.0), as published: its paths and
// stroke unchanged, less the transparent bounding-box path.
// Tabler Icons, MIT License, Copyright (c) 2020-2026 Paweł Kuna.
// https://github.com/tabler/tabler-icons
export const AccessibilityIcon = ({ width = 26 }) => (
  <svg
    width={width}
    height={width}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0" />
    <path d="M10 16.5l2 -3l2 3m-2 -3v-2l3 -1m-6 0l3 1" />
    <path d="M11.5 7.5a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0" fill="currentColor" />
  </svg>
);

const AccessibilityNavButton = ({ color = null, size = 26 }) => {
  const characterKeys = useCharacterKeysEnabled();
  return (
    <button
      type="button"
      className="site-nav__a11y"
      aria-label="Accessibility"
      aria-haspopup="dialog"
      aria-keyshortcuts={characterKeys ? '?' : undefined}
      title={characterKeys ? 'Accessibility (?)' : 'Accessibility'}
      onClick={() => setAccessibilityDialogOpen(true)}
      style={color ? { color } : undefined}
    >
      <AccessibilityIcon width={size} />
    </button>
  );
};

export default AccessibilityNavButton;
