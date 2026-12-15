// src/keyboard/AccessibilityDialog.jsx
//
// The accessibility dialog. The nav's button (AccessibilityNavButton) opens it,
// and so does `?` (useSceneKeyboard, SimpleApp), which closes it again. One
// component for both versions of the site:
//
//   settings   Simple view (on or off: the choice is remembered, and the page
//              reloads into the other version; viewMode.js), and single-key
//              shortcuts (WCAG 2.1.4; shortcutPrefs.js)
//   shortcuts  the keys for where the reader is (`mode`): the scene moves
//              between sections, while a case study (or the devlog), the
//              comics wall and Simple view are pages that scroll, with J / K
//              for their sections
//
// The developer keys (U, P, L, A, C) get one small line, only where they
// answer: the scene, in a dev build or once the dev UI is revealed
// (lib/devShortcuts.js).
//
// The dialog is a native <dialog> opened with showModal(): the browser keeps
// focus inside it, makes the page behind inert, and closes it on Escape.

import React, { useEffect, useId, useRef } from 'react';
import { devShortcutsEnabled } from '../lib/devShortcuts';
import {
  SIMPLE_REASON,
  VIEW_SIMPLE,
  chooseSimpleView,
  leaveSimpleView,
  prefersReducedMotion,
  useView,
} from '../simple/viewMode';
import { isHelpKey } from './keyTargets';
import {
  setCharacterKeysEnabled,
  setAccessibilityDialogOpen,
  useCharacterKeysEnabled,
  useAccessibilityDialogOpen,
} from './shortcutPrefs';
import './accessibility.css';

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
    <kbd className="a11y-dialog__key">
      <span aria-hidden="true">{children}</span>
      <span className="visually-hidden">{KEY_NAMES[children]}</span>
    </kbd>
  ) : (
    <kbd className="a11y-dialog__key">{children}</kbd>
  );

// A row's keys: alternatives in an array ('or' between them), a range as a
// string with an en dash ('1–6'), a chord as 'Shift+Space'.
const Keys = ({ keys }) => (
  <span className="a11y-dialog__keys">
    {keys.map((key, index) => {
      const range = key.split('–');
      const chord = key.split('+');
      let body;
      if (range.length === 2) {
        body = (
          <>
            <Key>{range[0]}</Key>
            <span className="a11y-dialog__joiner" aria-hidden="true">–</span>
            <span className="visually-hidden"> to </span>
            <Key>{range[1]}</Key>
          </>
        );
      } else if (chord.length === 2 && chord[1]) {
        body = (
          <>
            <Key>{chord[0]}</Key>
            <span className="a11y-dialog__joiner" aria-hidden="true">+</span>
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
              <span className="a11y-dialog__or" aria-hidden="true">/</span>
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
const TAB_ROW = { keys: ['Tab', 'Shift+Tab'], action: 'Move between links and buttons' };
const SECTION_JUMP_ROW = { keys: ['J', 'K'], action: 'Next or previous section', character: true };
const SCROLL_ROW = { keys: ['↓', '↑', 'Page Down', 'Page Up', 'Space'], action: 'Scroll the page' };
const TOP_BOTTOM_ROW = { keys: ['Home', 'End'], action: 'Top or bottom of the page' };
const PICTURE_ROW = { keys: ['←', '→'], action: 'Previous or next picture, once one is enlarged' };

const SCENE_GROUPS = [
  {
    title: 'Moving around',
    rows: [
      { keys: ['↓', 'Page Down', 'Space'], action: 'Next section' },
      { keys: ['↑', 'Page Up', 'Shift+Space'], action: 'Previous section' },
      SECTION_JUMP_ROW,
      { keys: ['Home'], action: 'Back to the start' },
      { keys: ['End'], action: 'About' },
      TAB_ROW,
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

// A case study, and the devlog that is Second Sentence's.
const CASE_STUDY_GROUPS = [
  {
    title: 'Reading',
    rows: [SCROLL_ROW, SECTION_JUMP_ROW, TOP_BOTTOM_ROW, TAB_ROW, PICTURE_ROW],
  },
  {
    title: 'Leaving',
    rows: [
      { keys: ['1–6'], action: 'Go to a project', character: true },
      { keys: ['Esc'], action: 'Close the case study (or an enlarged picture)' },
    ],
  },
];

// Learning to Make Games: read like a case study, but no project's, so the
// project keys stay out of it (useSceneKeyboard).
const RETROSPECTIVE_GROUPS = [
  {
    title: 'Reading',
    rows: [
      SCROLL_ROW,
      SECTION_JUMP_ROW,
      TOP_BOTTOM_ROW,
      TAB_ROW,
      PICTURE_ROW,
      { keys: ['Esc'], action: 'Back to About or the devlog (or close an enlarged picture)' },
    ],
  },
];

const ART_WALL_GROUPS = [
  {
    title: 'On the wall',
    rows: [
      SCROLL_ROW,
      TOP_BOTTOM_ROW,
      TAB_ROW,
      { keys: ['Enter'], action: 'Enlarge the focused picture' },
      PICTURE_ROW,
      { keys: ['Esc'], action: 'Back to About (or close an enlarged picture)' },
    ],
  },
];

const SIMPLE_GROUPS = [
  {
    title: 'Moving around',
    rows: [
      SCROLL_ROW,
      SECTION_JUMP_ROW,
      TOP_BOTTOM_ROW,
      TAB_ROW,
      { keys: ['Enter'], action: 'Open the focused project or link' },
    ],
  },
  {
    title: 'Projects',
    rows: [
      { keys: ['1–6'], action: 'Jump to a project on the home page', character: true },
      { keys: ['Esc'], action: 'Leave a case study, Learning to Make Games or the comics wall' },
    ],
  },
];

const GROUPS = {
  scene: SCENE_GROUPS,
  caseStudy: CASE_STUDY_GROUPS,
  retrospective: RETROSPECTIVE_GROUPS,
  artWall: ART_WALL_GROUPS,
  simple: SIMPLE_GROUPS,
};

// The developer keys (App, MasterAnimationCoordinator, UnifiedCrystalScene):
// a one-line reminder, shown only where they answer.
const DEV_KEYS = 'Dev: U UI · P perf · L legibility · A anim · C crystal';

// The Simple view switch's hint: what it is, why it is on when the reader did
// not turn it on, and that switching reloads the page (WCAG 3.2.2: a setting
// that changes the context says so before it is used).
const SIMPLE_VIEW_WHAT = 'The same work and case studies as plain pages, without the 3D crystal or its motion.';
const simpleViewHint = (view) => {
  if (view.mode === VIEW_SIMPLE) {
    if (view.reason === SIMPLE_REASON.UNSUPPORTED) {
      return `${SIMPLE_VIEW_WHAT} This browser can’t show the 3D version, so it stays on.`;
    }
    const why = {
      [SIMPLE_REASON.FAILED]: ' On because the 3D scene stopped working.',
      [SIMPLE_REASON.REDUCED_MOTION]: ' On because your device is set to reduce motion.',
    }[view.reason] || '';
    return `${SIMPLE_VIEW_WHAT}${why} Turning it off reloads the page in 3D.`;
  }
  const motion = prefersReducedMotion() ? ' Your device is set to reduce motion, and the 3D version moves a lot.' : '';
  return `${SIMPLE_VIEW_WHAT}${motion} Turning it on reloads the page.`;
};

/** A setting: label and hint, and a switch (a checkbox with role="switch"). */
const Setting = ({ label, hint, checked, disabled = false, onChange }) => {
  const id = useId();
  return (
    <div className="a11y-dialog__setting">
      <div className="a11y-dialog__setting-text">
        <label htmlFor={id} className="type-body a11y-dialog__setting-label">
          {label}
        </label>
        <p id={`${id}-hint`} className="type-caption a11y-dialog__setting-hint">
          {hint}
        </p>
      </div>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="a11y-switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        aria-describedby={`${id}-hint`}
      />
    </div>
  );
};

/**
 * @param {'scene'|'caseStudy'|'retrospective'|'artWall'|'simple'} mode  where
 *   the reader is, for the shortcut list: the scene's sections, a case study or
 *   the devlog over it, Learning to Make Games, the comics wall, or Simple view
 */
const AccessibilityDialog = ({ mode = 'scene' }) => {
  const open = useAccessibilityDialogOpen();
  const characterKeys = useCharacterKeysEnabled();
  const view = useView();
  const dialogRef = useRef(null);
  const returnFocusRef = useRef(null);
  const titleId = useId();
  const shortcutsId = useId();
  const groups = GROUPS[mode] || SCENE_GROUPS;
  // Read as the dialog renders (it renders on opening); not a store of its own.
  const showDevKeys = mode !== 'simple' && devShortcutsEnabled();
  const simpleView = view.mode === VIEW_SIMPLE;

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

  // While it is open the dialog has the keyboard: no key pressed in it goes on
  // to the page's own listeners on window. Its Escape closes the dialog and
  // nothing else (a case study's Escape, or the art wall's, would close that
  // too), and the dev keys don't fire behind it. Native, so it stops the event
  // before window whatever React does with it; the browser's own handling
  // (Escape's cancel, Tab's focus moves, Space on a switch) is a default action
  // and still runs. `?` closes it, as it opened it (while single-key shortcuts
  // are on).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    const keep = (event) => {
      event.stopPropagation();
      if (isHelpKey(event) && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        setAccessibilityDialogOpen(false);
      }
    };
    dialog.addEventListener('keydown', keep);
    return () => dialog.removeEventListener('keydown', keep);
  }, []);

  // However it closed (Escape, the button, the backdrop, `?`), the store hears
  // of it and focus goes back where it was.
  const handleClose = () => {
    setAccessibilityDialogOpen(false);
    const back = returnFocusRef.current;
    returnFocusRef.current = null;
    if (back?.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true });
  };

  // A click on the backdrop lands on the dialog element itself.
  const handleDialogClick = (event) => {
    if (event.target === dialogRef.current) setAccessibilityDialogOpen(false);
  };

  return (
    <dialog
      ref={dialogRef}
      className="a11y-dialog"
      aria-labelledby={titleId}
      onClose={handleClose}
      onClick={handleDialogClick}
    >
      <div className="a11y-dialog__inner">
        <div className="a11y-dialog__header">
          <h2 id={titleId} className="type-headline-sm a11y-dialog__title">
            Accessibility
          </h2>
          <button
            type="button"
            className="a11y-dialog__close"
            aria-label="Close"
            onClick={() => setAccessibilityDialogOpen(false)}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
              <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="a11y-dialog__settings">
          <Setting
            label="Simple view"
            hint={simpleViewHint(view)}
            checked={simpleView}
            disabled={view.reason === SIMPLE_REASON.UNSUPPORTED}
            onChange={(on) => (on ? chooseSimpleView() : leaveSimpleView())}
          />
          <Setting
            label="Single-key shortcuts"
            hint="J, K, 1–6 and ? on their own. Turn them off if they get in the way of speech input or your screen reader’s keys; the button in the nav still opens this dialog."
            checked={characterKeys}
            onChange={setCharacterKeysEnabled}
          />
        </div>

        <section className="a11y-dialog__shortcuts" aria-labelledby={shortcutsId}>
          <h3 id={shortcutsId} className="type-subhead-sm a11y-dialog__shortcuts-title">
            Keyboard shortcuts
          </h3>
          {groups.map((group) => (
            <div key={group.title} className="a11y-dialog__group">
              <h4 className="type-caption-caps a11y-dialog__group-title">{group.title}</h4>
              <dl className="a11y-dialog__list">
                {group.rows.map((row) => (
                  <div
                    key={row.action}
                    className="a11y-dialog__row"
                    data-off={row.character && !characterKeys ? '' : undefined}
                  >
                    <dt>
                      <Keys keys={row.keys} />
                    </dt>
                    <dd className="type-body-sm">
                      {row.action}
                      {row.character && !characterKeys && <span> (off)</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
          {showDevKeys && <p className="type-caption a11y-dialog__dev">{DEV_KEYS}</p>}
        </section>
      </div>
    </dialog>
  );
};

export default AccessibilityDialog;
