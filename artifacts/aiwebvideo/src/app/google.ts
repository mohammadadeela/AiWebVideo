import { api } from './api';

/**
 * "Continue with Google". Firebase is loaded only when someone presses the button (it is large), exchanges its ID
 * token for our own HttpOnly session cookie, then forgets the Firebase session: the server cookie is the only login.
 */
const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY ?? env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID ?? env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID ?? env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const googleAvailable = Boolean(config.apiKey && config.authDomain);

const REDIRECT_FLAG = 'aiwebvideo_google_redirect';

async function firebase() {
  const [{ initializeApp, getApps, getApp }, auth] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
  const app = getApps().length ? getApp() : initializeApp(config);
  return { auth, instance: auth.getAuth(app) };
}

async function finish(user: { getIdToken: () => Promise<string> }, signOut: () => Promise<void>) {
  const token = await user.getIdToken();
  await api.firebase(token);
  await signOut().catch(() => undefined);
}

export async function signInWithGoogle(): Promise<void> {
  const { auth, instance } = await firebase();
  const provider = new auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const result = await auth.signInWithPopup(instance, provider);
    await finish(result.user, () => auth.signOut(instance));
  } catch (error) {
    const code = (error as { code?: string }).code ?? '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      try { sessionStorage.setItem(REDIRECT_FLAG, '1'); } catch { /* ignore */ }
      await auth.signInWithRedirect(instance, provider);
      return;
    }
    throw error;
  }
}

/** After a redirect sign-in (pop-ups blocked), complete it when the page loads again. */
export async function completeGoogleRedirect(): Promise<boolean> {
  let pending = false;
  try { pending = sessionStorage.getItem(REDIRECT_FLAG) === '1'; sessionStorage.removeItem(REDIRECT_FLAG); } catch { /* ignore */ }
  if (!pending || !googleAvailable) return false;
  const { auth, instance } = await firebase();
  const result = await auth.getRedirectResult(instance).catch(() => null);
  if (!result?.user) return false;
  await finish(result.user, () => auth.signOut(instance));
  return true;
}
