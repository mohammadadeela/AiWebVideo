import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { t, useT } from '../i18n';
import { IconCheck, IconFile } from '../icons';
import { attachToComposer, closeModal, toast } from '../store';
import { Modal } from './Modal';

/* "My files": what the person uploaded before and the images Linklest made for them, to use again in a message. */

type LibraryFile = { name: string; type: string; url: string; kind: 'upload' | 'made'; chatId: string; chatTitle: string; at: string };
const MAX = 4;

function shortDate(value: string): string {
  try { return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch { return ''; }
}

export function FilesModal() {
  useT();
  const [files, setFiles] = useState<LibraryFile[] | null>(null);
  const [filter, setFilter] = useState<'all' | 'upload' | 'made'>('all');
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.files().then((data) => setFiles(data.files)).catch(() => setFiles([])); }, []);
  const shown = useMemo(() => (files ?? []).filter((file) => filter === 'all' || file.kind === filter), [files, filter]);
  const toggle = (url: string) => setPicked((current) => current.includes(url) ? current.filter((item) => item !== url)
    : current.length >= MAX ? (toast(t('filesMax', { n: MAX })), current) : [...current, url]);

  const add = async () => {
    setBusy(true);
    try {
      const chosen = (files ?? []).filter((file) => picked.includes(file.url));
      const loaded = await Promise.all(chosen.map(async (file) => {
        const response = await fetch(file.url, { credentials: 'same-origin' });
        if (!response.ok) throw new Error('load');
        const blob = await response.blob();
        return new File([blob], file.name, { type: file.type || blob.type });
      }));
      attachToComposer(loaded);
      closeModal();
    } catch {
      toast(t('filesLoadFailed'));
    } finally { setBusy(false); }
  };

  const tabs: Array<['all' | 'upload' | 'made', string]> = [['all', t('filesAll')], ['upload', t('filesUploads')], ['made', t('filesMade')]];
  return (
    <Modal onClose={closeModal} wide label={t('filesTitle')} className="files-modal">
      <div className="files-head">
        <h2 className="modal__title">{t('filesTitle')}</h2>
        <p className="modal__sub">{t('filesSub')}</p>
      </div>
      <div className="files-tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={filter === id} className="files-tab" onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      {files === null ? (
        <div className="files-grid">{Array.from({ length: 8 }, (_, index) => <div key={index} className="file-tile file-tile--loading" />)}</div>
      ) : shown.length === 0 ? (
        <p className="files-empty">{t('filesEmpty')}</p>
      ) : (
        <div className="files-grid">
          {shown.map((file) => {
            const on = picked.includes(file.url);
            return (
              <button key={file.url} className={`file-tile${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => toggle(file.url)} title={file.name}>
                <span className="file-tile__img">
                  {file.type.startsWith('image/') ? <img src={file.url} alt="" loading="lazy" /> : <span className="file-tile__doc"><IconFile size={26} /><em>PDF</em></span>}
                  <span className="file-tile__check">{on && <IconCheck size={14} />}</span>
                </span>
                <span className="file-tile__name">{file.chatTitle}</span>
                <span className="file-tile__meta">{file.kind === 'made' ? t('filesMade') : t('filesUploads')} · {shortDate(file.at)}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="files-foot">
        <span className="muted small">{picked.length ? t('filesMax', { n: MAX }) : ''}</span>
        <button className="btn btn--primary" disabled={!picked.length || busy} onClick={() => void add()}>
          {busy ? <span className="spinner spinner--on-primary" /> : null}{picked.length > 1 ? t('addSelected', { n: picked.length }) : t('addOne')}
        </button>
      </div>
    </Modal>
  );
}
