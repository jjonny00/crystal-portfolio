// src/keyboard/shortcutPrefs.js
//
// The reader's keyboard settings, kept in localStorage, and the accessibility
// dialog's open state (AccessibilityDialog.jsx), both as small stores React reads through useSyncExternalStore.
//
// Character keys (J, K, 1-6, ?) can be turned off from the accessibility dialog. WCAG 2.1.4:
// a shortcut on a printable character alone fires on speech input and on a
// screen reader's single-key navigation, so the reader must be able to stop
// it. Arrows, Page Up/Down, Home, End, Enter and Escape are not character keys
// and stay on.

import { useSyncExternalStore } from 'react';

const CHARACTER_KEYS_STORAGE_KEY = 'crystalCharacterKeys';

const readCharacterKeys = () => {
  try {
    return window.localStorage.getItem(CHARACTER_KEYS_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
};

let characterKeysOn = typeof window === 'undefined' ? true : readCharacterKeys();
let dialogOpen = false;
const listeners = new Set();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const characterKeysEnabled = () => characterKeysOn;

export const setCharacterKeysEnabled = (on) => {
  characterKeysOn = Boolean(on);
  try {
    if (characterKeysOn) window.localStorage.removeItem(CHARACTER_KEYS_STORAGE_KEY);
    else window.localStorage.setItem(CHARACTER_KEYS_STORAGE_KEY, 'off');
  } catch {
    // Storage refused (private mode): the choice holds for this page.
  }
  emit();
};

export const useCharacterKeysEnabled = () =>
  useSyncExternalStore(subscribe, characterKeysEnabled, () => true);

export const isAccessibilityDialogOpen = () => dialogOpen;

export const setAccessibilityDialogOpen = (open) => {
  if (dialogOpen === Boolean(open)) return;
  dialogOpen = Boolean(open);
  emit();
};

export const useAccessibilityDialogOpen = () =>
  useSyncExternalStore(subscribe, isAccessibilityDialogOpen, () => false);
