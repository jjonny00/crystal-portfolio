// src/simple/SceneErrorBoundary.jsx
//
// Around the app (main.jsx). Without it, anything thrown while rendering the
// app unmounted the whole page, loader and all, and left the reader on a bare
// background. The likeliest thing to throw is the canvas: a renderer that
// cannot get a WebGL context throws from react-three-fiber's layout effect, and
// anything thrown inside the scene is rethrown out of <Canvas>. Either way the
// reader is handed Simple view (viewMode.js), which renders in the app's place.

import { Component } from 'react';
import { reportSceneFailure } from './viewMode';

export default class SceneErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    reportSceneFailure(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
