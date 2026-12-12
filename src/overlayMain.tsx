// Entry for OBS Browser Sources (/obs/lyrics, /obs/setlist). It loads only the overlay pages,
// not the whole app, so OBS doesn't start the library, audio engine or editors.
import React from 'react'
import ReactDOM from 'react-dom/client'
import { I18nextProvider } from 'react-i18next'
import OverlayWindow from './components/OverlayWindow.tsx'
import SetlistOverlayWindow from './components/SetlistOverlayWindow.tsx'
import './index.css'
import i18n from './i18n'

const path = window.location.pathname;
const hash = window.location.hash;
const isSetlist = path === '/setlist' || path.startsWith('/obs/setlist') || hash.includes('/setlist');

document.documentElement.style.background = 'transparent';
document.body.style.background = 'transparent';
document.body.style.backgroundColor = 'transparent';
document.body.style.overflow = 'hidden';

const root = document.getElementById('root');
if (root) {
  root.style.background = 'transparent';
  root.style.backgroundColor = 'transparent';
}

const ComponentToRender: React.ComponentType = isSetlist ? SetlistOverlayWindow : OverlayWindow;

ReactDOM.createRoot(root!).render(
  <React.StrictMode>
    <I18nextProvider i18n={i18n}>
      <React.Suspense fallback={null}>
        <ComponentToRender />
      </React.Suspense>
    </I18nextProvider>
  </React.StrictMode>,
)
