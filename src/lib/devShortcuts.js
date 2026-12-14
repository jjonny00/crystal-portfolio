// src/lib/devShortcuts.js
//
// The single-letter debug shortcuts (U hide UI, P performance, L legibility,
// A animation debug, C crystal debug; listed in the shortcuts dialog's
// developer group while they answer) are for working on the site,
// not for reading it. Live for everyone, they fired whenever a reader's keys hit
// those letters: speech input saying a word, a screen reader's own single-key
// navigation passed through, a stray key. That is WCAG 2.1.4 (Character Key
// Shortcuts), and one of them (U) hides the whole interface.
//
// So they answer only in a dev build, or once the dev affordances have been
// revealed on the page (App's corner tap target, which calls setDevShortcutsRevealed).

let revealed = false;

export const setDevShortcutsRevealed = (value) => {
  revealed = Boolean(value);
};

export const devShortcutsEnabled = () => Boolean(import.meta.env.DEV) || revealed;
