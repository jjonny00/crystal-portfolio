// src/caseStudies/flying-axes/GameModesComparison.jsx
//
// "Coaches Invented Games. We Changed the App.": the two formats as steps —
// the official game and freeform — answering one question, who decides when
// play ends. Then Around the World's two pages from the coaches' booklet
// (FA-02, FA-03: asset slots), side by side, with a line from the booklet set
// beside them as a quote.
//
// Live text, so it reads at any width: side by side on desktop, stacked on
// narrow screens. Drawn from flyingAxesContent.js (`freeform`). With no pages
// (production, until they're supplied) the quote stands alone.

import React from 'react';
import { MediaGallery } from '../system';
import './flyingAxes.css';

const GameModesComparison = ({ label, modes = [], booklet = null }) => {
  const pages = booklet?.pages || [];

  return (
    <div className="fa-modes">
      <figure className="fa-modes__figure">
        <figcaption className="type-subhead-sm fa-modes__label">{label}</figcaption>
        <div className="fa-modes__pair">
          {modes.map((mode) => (
            <div className="fa-modes__mode" data-mode={mode.key} key={mode.key}>
              <p className="type-subhead-sm fa-modes__title">{mode.title}</p>
              <ol className="type-body-sm fa-modes__steps">
                {mode.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </figure>

      {booklet && (
        <div className="fa-booklet" data-pages={pages.length || undefined}>
          {pages.length > 0 && (
            <MediaGallery
              className="fa-booklet__pages"
              layout={pages.length > 1 ? '2-up' : 'stacked'}
              items={pages}
              fit="contain"
              caption={booklet.caption}
            />
          )}
          {booklet.quote && (
            <figure className="fa-booklet__quote">
              <blockquote className="type-body">
                <p>{booklet.quote.text}</p>
              </blockquote>
              <figcaption className="type-caption cs-caption">{booklet.quote.source}</figcaption>
            </figure>
          )}
        </div>
      )}
    </div>
  );
};

export default GameModesComparison;
