import { presentation } from './presentation.config';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { GameApp } from './GameApp';

// Load the story's fonts while the sound notice is already visible in the system font.
const { story, phoneFace, stampFace, interfaceFace } = presentation.typography;
const faces = [`1em "${story.fontFamily}"`, `1em "${phoneFace}"`, `300 1em "${stampFace}"`, `1em "${interfaceFace}"`];
const fontsReady = Promise.race([
  Promise.all(faces.map((face) => document.fonts?.load(face).catch(() => undefined))),
  new Promise((resolve) => setTimeout(resolve, 4000)),
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GameApp fontsReady={fontsReady} />
  </StrictMode>,
);
