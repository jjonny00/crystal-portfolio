// src/keyboard/KeyboardHelp.jsx
//
// The shortcuts dialog. The nav's keyboard button (KeyboardNavButton) opens it,
// and so does `?` (useSceneKeyboard, SimpleApp). One component for both versions
// of the site: `mode` picks the list, since Simple view leaves movement to the
// browser's own scrolling and the scene moves between sections.
//
// The dialog is a native <dialog> opened with showModal(): the browser keeps
// focus inside it, makes the page behind inert, and closes it on Escape.

import React, { useEffect, useId, useRef } from 'react';
import {
  setCharacterKeysEnabled,
  setKeyboardHelpOpen,
  useCharacterKeysEnabled,
  useKeyboardHelpOpen,
} from './shortcutPrefs';
import './keyboard.css';

// Keys whose glyph a screen reader would read badly, or not at all.
const KEY_NAMES = {
  '↑': 'Up arrow',
  '↓': 'Down arrow',
  '←': 'Left arrow',
  '→': 'Right arrow',
  '?': 'Question mark',
};

const Key = ({ children }) =>
  KEY_NAMES[children] ? (
    <kbd className="kbd-help__key">
      <span aria-hidden="true">{children}</span>
      <span className="visually-hidden">{KEY_NAMES[children]}</span>
    </kbd>
  ) : (
    <kbd className="kbd-help__key">{children}</kbd>
  );

// A row's keys: alternatives in an array ('or' between them), a range as a
// string with an en dash ('1–6'), a chord as 'Shift+Space'.
const Keys = ({ keys }) => (
  <span className="kbd-help__keys">
    {keys.map((key, index) => {
      const range = key.split('–');
      const chord = key.split('+');
      let body;
      if (range.length === 2) {
        body = (
          <>
            <Key>{range[0]}</Key>
            <span className="kbd-help__joiner" aria-hidden="true">–</span>
            <span className="visually-hidden"> to </span>
            <Key>{range[1]}</Key>
          </>
        );
      } else if (chord.length === 2 && chord[1]) {
        body = (
          <>
            <Key>{chord[0]}</Key>
            <span className="kbd-help__joiner" aria-hidden="true">+</span>
            <span className="visually-hidden"> plus </span>
            <Key>{chord[1]}</Key>
          </>
        );
      } else {
        body = <Key>{key}</Key>;
      }
      return (
        <React.Fragment key={key}>
          {index > 0 && (
            <>
              <span className="kbd-help__or" aria-hidden="true">/</span>
              <span className="visually-hidden"> or </span>
            </>
          )}
          {body}
        </React.Fragment>
      );
    })}
  </span>
);

// `character`: a printable-key shortcut, which the setting below turns off.
const SCENE_GROUPS = [
  {
    title: 'Moving around',
    rows: [
      { keys: ['↓', 'Page Down', 'Space'], action: 'Next section' },
      { keys: ['↑', 'Page Up', 'Shift+Space'], action: 'Previous section' },
      { keys: ['Home'], action: 'Back to the start' },
      { keys: ['End'], action: 'About' },
      { keys: ['Tab', 'Shift+Tab'], action: 'Move between links and buttons' },
    ],
  },
  {
    title: 'Projects',
    rows: [
      { keys: ['←', '→'], action: 'Previous or next project' },
      { keys: ['1–6'], action: 'Go to a project', character: true },
      { keys: ['Enter'], action: 'Open the project’s case study' },
      { keys: ['Esc'], action: 'Step back a level' },
    ],
  },
];

const SIMPLE_GROUPS = [
  {
    title: 'Moving around',
    rows: [
      { keys: ['↓', '↑', 'Page Down', 'Page Up', 'Space'], action: 'Scroll the page' },
      { keys: ['Home', 'End'], action: 'Top or bottom of the page' },
      { keys: ['Tab', 'Shift+Tab'], action: 'Move between links and buttons' },
      { keys: ['Enter'], action: 'Open the focused project or link' },
    ],
  },
  {
    title: 'Projects',
    rows: [
      { keys: ['1–6'], action: 'Jump to a project on the home page', character: true },
      { keys: ['Esc'], action: 'Leave a case study or the comics wall' },
    ],
  },
];

/**
 * @param {'scene'|'simple'} mode  which list to show
 */
const KeyboardHelp = ({ mode = 'scene' }) => {
  const open = useKeyboardHelpOpen();
  const characterKeys = useCharacterKeysEnabled();
  const dialogRef = useRef(null);
  const returnFocusRef = useRef(null);
  const titleId = useId();
  const settingId = useId();
  const groups = mode === 'simple' ? SIMPLE_GROUPS : SCENE_GROUPS;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnFocusRef.current = document.activeElement;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // However it closed (Escape, the button, the backdrop), the store hears of it
  // and focus goes back where it was.
  const handleClose = () => {
    setKeyboardHelpOpen(false);
    const back = returnFocusRef.current;
    returnFocusRef.current = null;
    if (back?.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true });
  };

  // A click on the backdrop lands on the dialog element itself.
  const handleDialogClick = (event) => {
    if (event.target === dialogRef.current) setKeyboardHelpOpen(false);
  };

  return (
    <>
      <dialog
        ref={dialogRef}
        className="kbd-help"
        aria-labelledby={titleId}
        onClose={handleClose}
        onClick={handleDialogClick}
      >
        <div className="kbd-help__inner">
          <div className="kbd-help__header">
            <h2 id={titleId} className="type-headline-sm kbd-help__title">
              Keyboard shortcuts
            </h2>
            <button
              type="button"
              className="kbd-help__close"
              aria-label="Close"
              onClick={() => setKeyboardHelpOpen(false)}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
                <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          {groups.map((group) => (
            <section key={group.title} className="kbd-help__group" aria-label={group.title}>
              <h3 className="type-caption-caps kbd-help__group-title">{group.title}</h3>
              <dl className="kbd-help__list">
                {group.rows.map((row) => (
                  <div
                    key={row.action}
                    className="kbd-help__row"
                    data-off={row.character && !characterKeys ? '' : undefined}
                  >
                    <dt>
                      <Keys keys={row.keys} />
                    </dt>
                    <dd className="type-body-sm">
                      {row.action}
                      {row.character && !characterKeys && <span className="kbd-help__off"> (off)</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}

          <div className="kbd-help__setting">
            <input
              id={settingId}
              type="checkbox"
              checked={characterKeys}
              onChange={(event) => setCharacterKeysEnabled(event.target.checked)}
              aria-describedby={`${settingId}-hint`}
            />
            <div>
              <label htmlFor={settingId} className="type-body-sm kbd-help__setting-label">
                Single-key shortcuts
              </label>
              <p id={`${settingId}-hint`} className="type-caption kbd-help__setting-hint">
                1–6, and ? for this list. Turn them off if they get in the way of speech input
                or your screen reader’s own keys; the keyboard button in the nav still opens
                this list.
              </p>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
};

export default KeyboardHelp;
