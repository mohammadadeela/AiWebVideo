import './lib/safeStorage'; // first: a blocked localStorage must never be able to crash the page
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { installStaleAssetRecovery } from './lib/staleAssets';
import { App } from './app/App';
import './app/styles.css';

// After a new deploy an old tab cannot find its renamed files: load the new version once instead of failing.
installStaleAssetRecovery();

// The owner's cockpit is /admin (new design); the classic admin pages stay at /admin/users, /admin/productions, …
const Cockpit = lazy(() => import('./app/admin/Cockpit'));
const LegacyAdmin = lazy(() => import('./legacy-admin'));
const path = window.location.pathname.replace(/\/+$/, '');
const screen = path === '/admin' ? 'cockpit' : path.startsWith('/admin/') ? 'classic' : 'app';
if (screen === 'cockpit') document.documentElement.classList.add('cockpit-page');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {screen === 'cockpit' ? <Suspense fallback={null}><Cockpit /></Suspense>
      : screen === 'classic' ? <Suspense fallback={null}><LegacyAdmin /></Suspense>
      : <App />}
  </StrictMode>,
);
