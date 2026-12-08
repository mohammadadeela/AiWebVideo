import { useEffect, useMemo, useRef, useState } from 'react';
import { Wordmark } from './Logo';
import { Menu, MenuItem, useMenu } from './Menu';
import { IconFolder, IconGallery, IconGlobe, IconImage, IconMore, IconNew, IconPlug, IconSearch, IconSidebar, IconSparkle, IconVideo, IconTag } from '../icons';
import { t, useT } from '../i18n';
import { api, type ChatSummary } from '../api';
import { deleteChat, loadChats, loadProjects, newChat, openChat, openModal, openPage, openProject, openTool, pinChat, renameChat, shareChat, toast, toggleSidebar, useStore } from '../store';

type Group = 'pinned' | 'today' | 'yesterday' | 'week' | 'older';

export function groupOf(chat: ChatSummary, now = new Date()): Group {
  if (chat.pinned) return 'pinned';
  const updated = new Date(chat.updated_at);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = updated.getTime();
  if (time >= startOfToday) return 'today';
  if (time >= startOfToday - 86_400_000) return 'yesterday';
  if (time >= startOfToday - 7 * 86_400_000) return 'week';
  return 'older';
}

function ChatItem({ chat, active }: { chat: ChatSummary; active: boolean }) {
  useT();
  const projects = useStore((s) => s.projects);
  const menu = useMenu();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(chat.title);
  const [confirming, setConfirming] = useState(false);
  if (editing) {
    return (
      <div className="chat-item" aria-current={active ? 'page' : undefined}>
        <input autoFocus value={title} aria-label={t('rename')} onChange={(e) => setTitle(e.target.value)}
          onBlur={() => { setEditing(false); if (title.trim() && title !== chat.title) void renameChat(chat.id, title.trim()); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setTitle(chat.title); setEditing(false); } }} />
      </div>
    );
  }
  return (
    <div className="chat-item" aria-current={active ? 'page' : undefined} onClick={() => void openChat(chat.id)} role="link" tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter') void openChat(chat.id); }}>
      {chat.thumbnail_url && <img className="chat-item__thumb" src={chat.thumbnail_url} alt="" loading="lazy" />}
      <span className="chat-item__title" dir="auto">{chat.title || t('newChat')}</span>
      <div ref={menu.ref} style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn icon-btn--sm chat-item__more" aria-label={t('menu')} aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}><IconMore size={18} /></button>
        {menu.open && !confirming && (
          <Menu style={{ insetInlineEnd: 0, top: 32 }}>
            <MenuItem onClick={() => { menu.setOpen(false); setEditing(true); }}>{t('rename')}</MenuItem>
            <MenuItem onClick={() => { menu.setOpen(false); void pinChat(chat.id, !chat.pinned); }}>{chat.pinned ? t('unpin') : t('pin')}</MenuItem>
            <MenuItem onClick={async () => {
              menu.setOpen(false);
              const url = await shareChat(chat.id);
              if (url) { await navigator.clipboard?.writeText(url).catch(() => null); toast(t('shared')); }
            }}>{t('share')}</MenuItem>
            {projects.length > 0 && <div className="menu__label">{t('moveToProject')}</div>}
            {projects.slice(0, 5).map((project) => (
              <MenuItem key={project.id} onClick={async () => {
                menu.setOpen(false);
                try { await api.moveChat(chat.id, project.id); toast(t('movedTo', { name: project.name })); void loadProjects(); } catch { toast(t('errGeneric')); }
              }}>{project.name}</MenuItem>
            ))}
            <div className="menu__sep" />
            <MenuItem danger onClick={() => setConfirming(true)}>{t('delete')}</MenuItem>
          </Menu>
        )}
        {menu.open && confirming && (
          <Menu style={{ insetInlineEnd: 0, top: 32 }}>
            <div style={{ padding: '6px 10px 8px', fontSize: 14 }}>{t('deleteChat')}</div>
            <MenuItem danger onClick={() => { menu.setOpen(false); setConfirming(false); void deleteChat(chat.id); }}>{t('delete')}</MenuItem>
            <MenuItem onClick={() => { setConfirming(false); menu.setOpen(false); }}>{t('cancel')}</MenuItem>
          </Menu>
        )}
      </div>
    </div>
  );
}

function AccountButton() {
  useT();
  const me = useStore((s) => s.me);
  const menu = useMenu();
  if (!me?.user) return null;
  return (
    <div ref={menu.ref} style={{ position: 'relative' }}>
      {menu.open && (
        <Menu style={{ bottom: 50, insetInlineStart: 0, insetInlineEnd: 0 }}>
          {me.user.isAdmin && <MenuItem onClick={() => { menu.setOpen(false); window.location.assign('/admin'); }}>{t('adminCockpit')}</MenuItem>}
          {me.user.isAdmin && <div className="menu__sep" />}
          <MenuItem onClick={() => { menu.setOpen(false); openModal({ type: 'settings' }); }}>{t('settings')}</MenuItem>
          <MenuItem onClick={() => { menu.setOpen(false); openModal({ type: 'settings', tab: 'usage' }); }}>{t('usage')}</MenuItem>
          <MenuItem onClick={() => { menu.setOpen(false); openModal({ type: 'billing' }); }}>{t('billing')}</MenuItem>
          <MenuItem onClick={() => { menu.setOpen(false); openPage('pricing'); }}>{t('pricing')}</MenuItem>
          {(me.referralReward ?? 0) > 0 && <MenuItem onClick={() => { menu.setOpen(false); openModal({ type: 'invite' }); }}>{t('invite')}</MenuItem>}
          <MenuItem onClick={() => { menu.setOpen(false); openPage('help'); }}>{t('help')}</MenuItem>
          <div className="menu__sep" />
          <MenuItem onClick={() => { menu.setOpen(false); void import('../store').then((s) => s.logout()); }}>{t('logout')}</MenuItem>
        </Menu>
      )}
      <button className="account" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
        <span className="avatar">{me.user.email.slice(0, 1)}</span>
        <span className="account__email">{me.user.email}</span>
        <IconMore size={18} />
      </button>
    </div>
  );
}

export function Sidebar() {
  useT();
  const open = useStore((s) => s.sidebar);
  const chats = useStore((s) => s.chats);
  const chatId = useStore((s) => s.chatId);
  const me = useStore((s) => s.me);
  const page = useStore((s) => s.page);
  const projects = useStore((s) => s.projects);
  const projectId = useStore((s) => s.projectId);
  const tool = useStore((s) => s.tool?.id);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<ChatSummary[] | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const focusSearch = () => { toggleSidebar(true); setTimeout(() => searchRef.current?.focus(), 50); };
    window.addEventListener('linklest:search', focusSearch);
    return () => window.removeEventListener('linklest:search', focusSearch);
  }, []);

  useEffect(() => {
    if (!query.trim()) { setFound(null); return; }
    const timer = setTimeout(() => { void loadChats(query.trim()).then(setFound); }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const list = found ?? chats;
  const groups = useMemo(() => {
    const order: Group[] = ['pinned', 'today', 'yesterday', 'week', 'older'];
    const map = new Map<Group, ChatSummary[]>();
    for (const chat of list) {
      const group = groupOf(chat);
      map.set(group, [...(map.get(group) ?? []), chat]);
    }
    return order.filter((group) => map.has(group)).map((group) => ({ group, chats: map.get(group)! }));
  }, [list]);

  // The plan they are on. Accounts on a plan without a running subscription (the owner, a gifted plan) are not "Free".
  const planName = me?.subscription?.name ?? (me?.user?.isAdmin ? 'Admin' : me?.user?.plan && me.user.plan !== 'free' ? me.user.plan.replace(/^./, (letter) => letter.toUpperCase()) : '');
  const meter = me?.user
    ? <span className="meter__text">
        <span className={`meter__plan${planName ? ' meter__plan--paid' : ''}`}>{planName || t('freePlan')}</span>
        <span><strong>{me.credits.toLocaleString('en-US')}</strong> {t('credits', { n: '' }).trim()}{!me.subscription && me.freeMessagesLeft ? ` · ${t('freeLeft', { n: me.freeMessagesLeft })}` : ''}</span>
      </span>
    : me?.guest ? <span className="meter__text">{t('freeLeft', { n: me.guest.messagesLeft })}</span> : null;

  return (
    <>
      {open && <div className="scrim mobile-only" onClick={() => toggleSidebar(false)} />}
      <nav className={`sidebar ${open ? '' : 'sidebar--closed'}`} aria-label="Chats" aria-hidden={!open}>
        <div className="sidebar__head">
          <a className="sidebar__brand" href="/" onClick={(e) => { e.preventDefault(); newChat(); }} aria-label="Linklest">
            <Wordmark size={24} />
          </a>
          <button className="icon-btn" onClick={() => toggleSidebar(false)} aria-label={t('collapse')}><IconSidebar /></button>
        </div>
        <div className="sidebar__nav">
          <button className="nav-item" onClick={newChat}><IconNew size={18} />{t('newChat')}</button>
          <div className="nav-item nav-item--search">
            <IconSearch size={18} />
            <input ref={searchRef} type="search" value={query} placeholder={t('search')} aria-label={t('search')} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {/* These set the chat box to a tool (the model, the length, the shape…); the one that is on stays lit. */}
          <button className="nav-item" aria-current={!page && tool === 'image' ? 'true' : undefined} onClick={() => openTool('image')}><IconImage size={18} />{t('createImage')}</button>
          <button className="nav-item" aria-current={!page && tool === 'video' ? 'true' : undefined} onClick={() => openTool('video')}><IconVideo size={18} />{t('createVideo')}</button>
          <button className="nav-item" aria-current={!page && tool === 'site' ? 'true' : undefined} onClick={() => openTool('site')}><IconGlobe size={18} />{t('buildSite')}</button>
          <button className="nav-item" aria-current={page === 'examples' ? 'page' : undefined} onClick={() => openPage('examples')}><IconGallery size={18} />{t('examples')}</button>
          <button className="nav-item" aria-current={page === 'projects' || page === 'project' ? 'page' : undefined} onClick={() => openPage('projects')}><IconFolder size={18} />{t('projects')}</button>
          <button className="nav-item" aria-current={page === 'connectors' ? 'page' : undefined} onClick={() => openPage('connectors')}><IconPlug size={18} />{t('connectors')}</button>
          <button className="nav-item" aria-current={page === 'features' ? 'page' : undefined} onClick={() => openPage('features')}><IconSparkle size={18} />{t('features')}</button>
          <button className="nav-item" aria-current={page === 'pricing' ? 'page' : undefined} onClick={() => openPage('pricing')}><IconTag size={18} />{t('pricing')}</button>
        </div>
        {projects.length > 0 && (
          <section className="sidebar__projects">
            <div className="sidebar__group">{t('projects')}</div>
            {projects.slice(0, 5).map((project) => (
              <button key={project.id} className="chat-item chat-item--project" aria-current={projectId === project.id ? 'page' : undefined} onClick={() => openProject(project.id)}>
                <IconFolder size={15} /><span className="chat-item__title">{project.name}</span>
              </button>
            ))}
          </section>
        )}
        <div className="sidebar__list">
          {groups.map(({ group, chats: items }) => (
            <section key={group}>
              <div className="sidebar__group">{t(group)}</div>
              {items.map((chat) => <ChatItem key={chat.id} chat={chat} active={chat.id === chatId} />)}
            </section>
          ))}
        </div>
        {meter && (
          <div className="sidebar__foot">
            <div className="meter">
              {meter}
              {me?.user && (!me.subscription
                ? <button className="btn btn--primary btn--sm" onClick={() => openModal({ type: 'upgrade' })}>{t('upgrade')}</button>
                : <button className="btn btn--line btn--sm" onClick={() => openModal({ type: 'upgrade' })}>{t('plan')}</button>)}
            </div>
            <AccountButton />
          </div>
        )}
      </nav>
    </>
  );
}
