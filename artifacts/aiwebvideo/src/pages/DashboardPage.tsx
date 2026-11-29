import { useEffect } from 'react';
import { useLocation } from 'wouter';
import { DashboardClient } from '@/components/dashboard/DashboardClient';
import { useSeo } from '@/lib/useSeo';
import { consumePromptParam } from '@/lib/promptDraft';
import { track } from '@/lib/track';
import { BRAND } from '@/lib/brand';
import { STARTER_CREDITS } from '@/lib/pricing';

const HOME_FAQ: ReadonlyArray<readonly [string, string]> = [
  ['How do I turn a link into a video?', `Paste the link into ${BRAND.name} and press send. It reads the page, plans the shots and makes the video. You can say the length, shape and language in one sentence.`],
  ['Is it free to try?', `Yes. Reading your link and talking to ${BRAND.name} is free to start, and every new account gets ${STARTER_CREDITS} credits with no card.`],
  ['How much does a video cost?', 'You see the exact credits before anything is made. Failed work is refunded automatically.'],
];

// Runs before the composer below reads its draft: /?prompt=… pre-fills the box.
let promptConsumed = false;

/** The one page: the chat itself. Visitors use it at "/", signed-in people at "/dashboard". */
export function DashboardPage() {
  const [location] = useLocation();
  const home = location === '/';
  if (!promptConsumed) { promptConsumed = true; consumePromptParam(); }
  useSeo(home
    ? { title: `${BRAND.name}: turn any link into a video with AI`, description: `Paste a website, product page or map link and ${BRAND.name} turns it into a finished AI video. Free to try, no card needed.`, path: '/', faq: HOME_FAQ }
    : { title: 'Workspace', description: `Your ${BRAND.name} workspace.`, path: '/dashboard', noindex: true });
  useEffect(() => { if (home) track('landing_view'); }, [home]);
  return <DashboardClient />;
}
