import { IconArrowUpRight, IconArticle, IconBag, IconBuilding, IconCup, IconHome, IconImage, IconLink, IconMic2, IconRoom, IconVideo, IconGlobe, IconPhone } from '../icons';
import type { Starter, StarterIcon } from '../features';
import { openTool } from '../store';
import { toolForIcon } from '../tools';

export const STARTER_ICONS: Record<StarterIcon, typeof IconLink> = {
  bag: IconBag, cup: IconCup, article: IconArticle, room: IconRoom, link: IconLink, home: IconHome,
  building: IconBuilding, image: IconImage, video: IconVideo, voice: IconMic2, globe: IconGlobe, phone: IconPhone,
};


/** One suggestion: what you get, what it is made from, the format. A click sets the chat box to its tool with those choices made. */
export function StarterCard({ starter, lead, index, onPick }: { starter: Starter; lead?: boolean; index: number; onPick?: (starter: Starter) => void }) {
  const Icon = STARTER_ICONS[starter.icon] ?? IconLink;
  const open = () => (starter.open ? openTool(starter.open.tool, starter.open.values) : openTool(toolForIcon(starter.icon)));
  return (
    <button className={`starter${lead ? ' starter--lead' : ''}`} style={{ animationDelay: `${index * 45}ms` }} onClick={() => (onPick ? onPick(starter) : open())}>
      <span className="starter__icon"><Icon size={18} /></span>
      <span className="starter__text">
        <span className="starter__title">{starter.title}</span>
        <span className="starter__from">{starter.from}</span>
      </span>
      <span className="starter__meta">{starter.meta}</span>
      <IconArrowUpRight size={16} className="starter__go" />
    </button>
  );
}
