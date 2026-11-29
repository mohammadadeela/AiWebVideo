import './lib/safeStorage'; // first: a blocked localStorage must never be able to crash the page
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { installStaleAssetRecovery } from './lib/staleAssets';
import { App } from './app/App';
import './app/styles.css';

// After a new deploy an old tab cannot find its renamed files: load the new version once instead of failing.
installStaleAssetRecovery();

// The owner's admin console keeps its own screen and styles (loaded only at /admin).
const LegacyAdmin = lazy(() => import('./legacy-admin'));
const isAdmin = window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isAdmin ? <Suspense fallback={null}><LegacyAdmin /></Suspense> : <App />}
  </StrictMode>,
);
