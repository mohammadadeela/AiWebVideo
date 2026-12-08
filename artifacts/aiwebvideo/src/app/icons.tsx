import type { ReactNode, SVGProps } from 'react';

/** The few universally understood icons the UI uses. One stroke weight, one grid. Decorative icons do not exist. */
type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 20, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>
      {children}
    </svg>
  );
}

export const IconSend = (p: IconProps) => <Icon {...p}><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></Icon>;
export const IconStop = (p: IconProps) => <Icon {...p}><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none" /></Icon>;
export const IconPlus = (p: IconProps) => <Icon {...p}><path d="M12 5v14" /><path d="M5 12h14" /></Icon>;
export const IconMic = (p: IconProps) => <Icon {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0" /><path d="M12 18v3" /></Icon>;
export const IconSidebar = (p: IconProps) => <Icon {...p}><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></Icon>;
export const IconMenu = (p: IconProps) => <Icon {...p}><path d="M4 7h16" /><path d="M4 12h16" /><path d="M4 17h10" /></Icon>;
export const IconNew = (p: IconProps) => <Icon {...p}><path d="M12 20h8" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></Icon>;
export const IconEdit = (p: IconProps) => <Icon {...p}><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" /><path d="m14 6 4 4" /></Icon>;
export const IconSearch = (p: IconProps) => <Icon {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Icon>;
export const IconCopy = (p: IconProps) => <Icon {...p}><rect x="9" y="9" width="12" height="12" rx="2.5" /><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" /></Icon>;
export const IconCheck = (p: IconProps) => <Icon {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Icon>;
export const IconRetry = (p: IconProps) => <Icon {...p}><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16" /><path d="M3 21v-5h5" /></Icon>;
export const IconThumbUp = (p: IconProps) => <Icon {...p}><path d="M7 10v11" /><path d="M15 5.9 14 10h5.8a2 2 0 0 1 2 2.4l-1.4 7A2 2 0 0 1 18.4 21H7V10l4.6-6.6A1.9 1.9 0 0 1 15 5.9Z" /></Icon>;
export const IconThumbDown = (p: IconProps) => <Icon {...p}><path d="M17 14V3" /><path d="M9 18.1 10 14H4.2a2 2 0 0 1-2-2.4l1.4-7A2 2 0 0 1 5.6 3H17v11l-4.6 6.6A1.9 1.9 0 0 1 9 18.1Z" /></Icon>;
export const IconShare = (p: IconProps) => <Icon {...p}><path d="M12 15V3" /><path d="m7 8 5-5 5 5" /><path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></Icon>;
export const IconClose = (p: IconProps) => <Icon {...p}><path d="M6 6l12 12" /><path d="M18 6 6 18" /></Icon>;
export const IconMore = (p: IconProps) => <Icon {...p}><circle cx="5" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="19" cy="12" r="1.2" fill="currentColor" /></Icon>;
export const IconChevron = (p: IconProps) => <Icon {...p}><path d="m6 9 6 6 6-6" /></Icon>;
export const IconDownload = (p: IconProps) => <Icon {...p}><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></Icon>;
export const IconFile = (p: IconProps) => <Icon {...p}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" /><path d="M14 3v5h5" /></Icon>;
export const IconPlay = (p: IconProps) => <Icon {...p}><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.5-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5Z" fill="currentColor" stroke="none" /></Icon>;
export const IconExternal = (p: IconProps) => <Icon {...p}><path d="M14 4h6v6" /><path d="M20 4 10 14" /><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4" /></Icon>;

// Starter-card icons (what you paste).
export const IconBag = (p: IconProps) => <Icon {...p}><path d="M5 8h14l-1.2 11.1A2 2 0 0 1 15.8 21H8.2a2 2 0 0 1-2-1.9Z" /><path d="M9 10V7a3 3 0 0 1 6 0v3" /></Icon>;
export const IconCup = (p: IconProps) => <Icon {...p}><path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Z" /><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16" /><path d="M8 3v3" /><path d="M12 3v3" /></Icon>;
export const IconArticle = (p: IconProps) => <Icon {...p}><rect x="4" y="3" width="16" height="18" rx="2.5" /><path d="M8 8h8" /><path d="M8 12h8" /><path d="M8 16h5" /></Icon>;
export const IconRoom = (p: IconProps) => <Icon {...p}><path d="M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3" /><path d="M3 13a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z" /><path d="M6 18v2" /><path d="M18 18v2" /></Icon>;
export const IconLink = (p: IconProps) => <Icon {...p}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></Icon>;
export const IconHome = (p: IconProps) => <Icon {...p}><path d="M4 11 12 4l8 7" /><path d="M6 9.5V19a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V9.5" /><path d="M10 20v-5h4v5" /></Icon>;
export const IconArrowUpRight = (p: IconProps) => <Icon {...p}><path d="M7 17 17 7" /><path d="M8 7h9v9" /></Icon>;
export const IconGlobe = (p: IconProps) => <Icon {...p}><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17" /><path d="M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5S9.6 5.8 12 3.5Z" /></Icon>;
export const IconPhone = (p: IconProps) => <Icon {...p}><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" /><path d="M10.5 18.5h3" /></Icon>;
export const IconTablet = (p: IconProps) => <Icon {...p}><rect x="4.5" y="3" width="15" height="18" rx="2.5" /><path d="M10.5 18h3" /></Icon>;
export const IconMonitor = (p: IconProps) => <Icon {...p}><rect x="2.5" y="4" width="19" height="12.5" rx="2" /><path d="M8.5 20.5h7" /><path d="M12 16.5v4" /></Icon>;
export const IconCode = (p: IconProps) => <Icon {...p}><path d="m8.5 8-4 4 4 4" /><path d="m15.5 8 4 4-4 4" /><path d="m13.5 5-3 14" /></Icon>;
export const IconRocket = (p: IconProps) => <Icon {...p}><path d="M5.5 15.5c-1.5 1.2-2 3.8-2 5 1.2 0 3.8-.5 5-2" /><path d="M14.5 4.5c2.8-1.2 5-1 5-1s.2 2.2-1 5c-1.4 3.2-5 6.3-8 7.8l-2.8-2.8c1.5-3 4.6-6.6 7.8-8Z" /><path d="M9 10.5 5.5 10l2-3h4" /><path d="m13.5 15 .5 3.5 3-2v-4" /><circle cx="15.5" cy="8.5" r="1.3" /></Icon>;
export const IconGallery = (p: IconProps) => <Icon {...p}><rect x="3.5" y="3.5" width="7.5" height="10" rx="2" /><rect x="13" y="3.5" width="7.5" height="6" rx="2" /><rect x="13" y="11.5" width="7.5" height="9" rx="2" /><rect x="3.5" y="15.5" width="7.5" height="5" rx="2" /></Icon>;
export const IconBolt = (p: IconProps) => <Icon {...p}><path d="M13 2.5 4.5 13.5H11l-1 8 8.5-11H12l1-8z" /></Icon>;
export const IconLayers = (p: IconProps) => <Icon {...p}><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12.5 9 5 9-5" /><path d="m3 17 9 5 9-5" /></Icon>;
export const IconTools = (p: IconProps) => <Icon {...p}><path d="M4 7h9" /><path d="M19 7h1" /><circle cx="16" cy="7" r="2.6" /><path d="M4 17h1" /><path d="M11 17h9" /><circle cx="8" cy="17" r="2.6" /></Icon>;
export const IconLock = (p: IconProps) => <Icon {...p}><rect x="5" y="11" width="14" height="10" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Icon>;
// Sidebar and pages.
export const IconImage = (p: IconProps) => <Icon {...p}><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.8" /><path d="m21 16-5-5-9 9" /></Icon>;
export const IconVideo = (p: IconProps) => <Icon {...p}><rect x="3" y="5" width="13" height="14" rx="3" /><path d="m16 10 5-3v10l-5-3" /></Icon>;
export const IconFolder = (p: IconProps) => <Icon {...p}><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5Z" /></Icon>;
export const IconPlug = (p: IconProps) => <Icon {...p}><path d="M9 3v5" /><path d="M15 3v5" /><path d="M6 8h12v3a6 6 0 0 1-12 0Z" /><path d="M12 17v4" /></Icon>;
export const IconSparkle = (p: IconProps) => <Icon {...p}><path d="M12 3c.6 4.2 2.8 6.4 7 7-4.2.6-6.4 2.8-7 7-.6-4.2-2.8-6.4-7-7 4.2-.6 6.4-2.8 7-7Z" /><path d="M19 15c.3 1.6 1.1 2.4 2.5 2.6-1.4.3-2.2 1.1-2.5 2.6-.3-1.5-1.1-2.3-2.5-2.6 1.4-.2 2.2-1 2.5-2.6Z" /></Icon>;
export const IconHelp = (p: IconProps) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 0 1 4.9.7c0 1.6-2.4 2.1-2.4 3.6" /><path d="M12 17h.01" /></Icon>;
export const IconTag = (p: IconProps) => <Icon {...p}><path d="M3 12V5a2 2 0 0 1 2-2h7l9 9-9 9Z" /><circle cx="8" cy="8" r="1.5" /></Icon>;
export const IconBuilding = (p: IconProps) => <Icon {...p}><path d="M4 21V6l8-3 8 3v15" /><path d="M9 21v-4h6v4" /><path d="M8 9h.01M12 9h.01M16 9h.01M8 13h.01M12 13h.01M16 13h.01" /></Icon>;
export const IconMic2 = (p: IconProps) => <Icon {...p}><path d="M4 12h2" /><path d="M8 8v8" /><path d="M12 5v14" /><path d="M16 8v8" /><path d="M20 11v2" /></Icon>;
export const IconArrowRight = (p: IconProps) => <Icon {...p}><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></Icon>;
