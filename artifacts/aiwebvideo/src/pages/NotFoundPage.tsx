import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowUp } from 'lucide-react';
import { Nav } from '@/components/landing/Nav';
import { useSeo } from '@/lib/useSeo';
import { savePromptDraft } from '@/lib/promptDraft';

/**
 * A dead end that still starts a video: the same one box as the home page. Whatever is typed here is carried to the
 * composer on the home page, so nothing has to be pasted twice.
 */
export function NotFoundPage() {
  useSeo({ title: 'Page not found', description: 'The page you are looking for does not exist.', path: '/404', noindex: true });
  const [text, setText] = useState('');
  const [, navigate] = useLocation();

  function start(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    savePromptDraft(text.trim());
    navigate('/#generate');
  }

  return (
    <>
      <Nav />
      <main className="flex min-h-[calc(100svh-4rem)] items-center justify-center bg-bg px-5 py-16">
        <div className="w-full max-w-[560px] text-center">
          <p className="font-utility text-[13px] text-text-dim">404</p>
          <h1 className="mt-3 font-display text-3xl font-bold tracking-[-.03em] text-text-primary sm:text-4xl">This page does not exist</h1>
          <p className="mx-auto mt-3 max-w-[42ch] text-[15px] leading-7 text-text-muted">But a video can. Paste a link or say what you want to make.</p>
          <form onSubmit={start} className="mt-8 flex items-center gap-2 rounded-full border border-white/15 bg-bg p-1.5 pl-5 shadow-violet focus-within:border-violet">
            <label htmlFor="not-found-prompt" className="sr-only">Paste a link or describe your video</label>
            <input
              id="not-found-prompt"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Paste a link or describe your video…"
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent text-[15px] text-text-primary placeholder:text-text-dim focus:outline-none"
            />
            <button
              type="submit"
              disabled={!text.trim()}
              aria-label="Start"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary transition hover:brightness-110 disabled:opacity-40"
            >
              <ArrowUp size={18} strokeWidth={2.4} />
            </button>
          </form>
          <p className="mt-6 text-[14px] text-text-dim">
            Or go to the <Link href="/" className="font-medium text-violet hover:underline">home page</Link> or see <Link href="/pricing" className="font-medium text-violet hover:underline">pricing</Link>.
          </p>
        </div>
      </main>
    </>
  );
}
