import { Fragment, type ReactNode } from 'react';

/**
 * A small, safe markdown renderer for AI answers: paragraphs, line breaks, **bold**, *italic*, `code`, bullet and
 * numbered lists, and links. It builds React elements (never HTML strings), and links must be http(s), so nothing
 * the model or a fetched page writes can run in the page.
 */

const INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\((?:https?:\/\/)[^\s)]+\)|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]|\*[^*\n]+\*)/g;

export function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function inline(text: string, keyPrefix = ''): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(INLINE)) {
    const token = match[0];
    const start = match.index ?? 0;
    if (start > last) out.push(text.slice(last, start));
    const key = `${keyPrefix}${index++}`;
    if (token.startsWith('**')) out.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith('`')) out.push(<code key={key}>{token.slice(1, -1)}</code>);
    else if (token.startsWith('[')) {
      const label = token.slice(1, token.indexOf(']('));
      const href = safeHref(token.slice(token.indexOf('](') + 2, -1));
      out.push(href ? <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow">{label}</a> : label);
    } else if (token.startsWith('http')) {
      const href = safeHref(token);
      out.push(href ? <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow">{token.replace(/^https?:\/\/(www\.)?/, '')}</a> : token);
    } else out.push(<em key={key}>{token.slice(1, -1)}</em>);
    last = start + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r/g, '').split('\n');
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^\s*```/.test(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      i++;
      blocks.push(<pre key={key++}><code>{body.join('\n')}</code></pre>);
      continue;
    }
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*•]\s+/, ''));
      blocks.push(<ul key={key++}>{items.map((item, n) => <li key={n}>{inline(item, `${key}-${n}-`)}</li>)}</ul>);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ''));
      blocks.push(<ol key={key++}>{items.map((item, n) => <li key={n}>{inline(item, `${key}-${n}-`)}</li>)}</ol>);
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i]) && !/^\s*```/.test(lines[i])) {
      paragraph.push(lines[i++].replace(/^#{1,6}\s+/, ''));
    }
    blocks.push(
      <p key={key++}>
        {paragraph.map((part, n) => (
          <Fragment key={n}>{n > 0 && <br />}{inline(part, `${key}-${n}-`)}</Fragment>
        ))}
      </p>,
    );
  }
  return <div className="md">{blocks}</div>;
}
