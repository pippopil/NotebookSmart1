import { parseChecklistLine } from './shoppingParser';

export type MarkerColor = 'yellow' | 'green' | 'pink' | 'blue' | 'orange' | 'purple';

export const MARKER_COLORS: readonly MarkerColor[] = [
  'yellow',
  'green',
  'pink',
  'blue',
  'orange',
  'purple',
];

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(raw: string): string {
  return escapeHtml(raw).replace(/"/g, '&quot;');
}

/**
 * Converts inline markdown/legacy markup in a single line into clean HTML with ZERO syntax tokens.
 */
export function formatInlineMarkdownToHtml(rawText: string): string {
  let html = escapeHtml(rawText).replace(
    /&lt;u&gt;(.*?)&lt;\/u&gt;/gi,
    '<u>$1</u>'
  );

  for (const color of MARKER_COLORS) {
    html = html
      .replace(
        new RegExp(`&lt;mark class="marker-${color}"&gt;([\\s\\S]*?)&lt;\\/mark&gt;`, 'gi'),
        `<mark class="marker-${color}" data-marker="${color}">$1</mark>`
      )
      .replace(
        new RegExp(`==${color}:([^\\n]*?)==`, 'gi'),
        `<mark class="marker-${color}" data-marker="${color}">$1</mark>`
      );
  }

  // Generic yellow marker: ==text== (avoid matching section banners like === Доходы ===)
  html = html
    .replace(
      /(^|[^=])==([^=\n][^=\n]*?)==(?!=)/g,
      '$1<mark class="marker-yellow" data-marker="yellow">$2</mark>'
    )
    .replace(/\*\*([^\n*]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*([^\s*\n](?:[^\n*]*?[^\s*\n])?)\*(?!\*)/g, '$1<em>$2</em>');

  return html;
}

/**
 * Converts a full markdown note string into clean per-line `<div class="rich-line">` HTML
 * for the direct `contentEditable` editor (no visible `==pink:`, `**`, `<u>`, or `- [ ]` tokens).
 */
export function markdownToRichDocumentHtml(content: string): string {
  const lines = content.split('\n');
  return lines
    .map((line) => {
      const parsedChecklist = parseChecklistLine(line);
      if (parsedChecklist) {
        const state = parsedChecklist.isCompleted ? 'done' : 'open';
        const bulletAttr = escapeAttr(parsedChecklist.bullet || '- ');
        const indentAttr = parsedChecklist.leadingIndent
          ? ` data-indent="${escapeAttr(parsedChecklist.leadingIndent)}"`
          : '';
        const inner = formatInlineMarkdownToHtml(parsedChecklist.text);
        return `<div class="rich-line" data-checklist="${state}" data-bullet="${bulletAttr}"${indentAttr}>${inner || '<br>'}</div>`;
      }
      const inner = formatInlineMarkdownToHtml(line);
      return `<div class="rich-line">${inner || '<br>'}</div>`;
    })
    .join('');
}

function extractMarkerColor(el: HTMLElement): MarkerColor | null {
  const attr = el.getAttribute('data-marker');
  if (attr && (MARKER_COLORS as readonly string[]).includes(attr)) {
    return attr as MarkerColor;
  }
  for (const color of MARKER_COLORS) {
    if (el.classList.contains(`marker-${color}`)) {
      return color;
    }
  }
  if (el.tagName === 'MARK') return 'yellow';
  return null;
}

function serializeInlineNode(node: Node): string {
  if (node.nodeType === 3 /* TEXT_NODE */) {
    return (node.textContent || '').replace(/\u00A0/g, ' ');
  }
  if (node.nodeType !== 1 /* ELEMENT_NODE */) {
    return '';
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (tag === 'BR') return '';

  const inner = Array.from(el.childNodes).map(serializeInlineNode).join('');
  if (!inner) return '';

  const markerColor = extractMarkerColor(el);
  if (markerColor) {
    return `==${markerColor}:${inner}==`;
  }
  if (tag === 'STRONG' || tag === 'B') {
    return `**${inner}**`;
  }
  if (tag === 'EM' || tag === 'I') {
    return `*${inner}*`;
  }
  if (tag === 'U') {
    return `<u>${inner}</u>`;
  }
  return inner;
}

/**
 * Serializes the direct `contentEditable` editor DOM back into clean canonical markdown
 * (`==color:text==`, `**text**`, `*text*`, `<u>text</u>`, and `- [ ]` / `- [x]` prefixes)
 * so sync, export, sharing, and math parsing remain 100% compatible.
 */
export function serializeRichEditorToMarkdown(root: HTMLElement): string {
  const children = Array.from(root.childNodes);
  if (children.length === 0) return '';

  const lines: string[] = [];

  for (const child of children) {
    if (child.nodeType === 3 /* TEXT_NODE */) {
      const txt = (child.textContent || '').replace(/\u00A0/g, ' ');
      if (txt.length > 0) {
        lines.push(...txt.split('\n'));
      }
      continue;
    }
    if (child.nodeType !== 1 /* ELEMENT_NODE */) continue;

    const el = child as HTMLElement;
    const tag = el.tagName.toUpperCase();

    if (tag === 'BR') {
      lines.push('');
      continue;
    }

    const checklistState = el.getAttribute('data-checklist');
    const indent = el.getAttribute('data-indent') || '';
    const bullet = el.getAttribute('data-bullet') || '- ';
    const body = Array.from(el.childNodes).map(serializeInlineNode).join('');

    if (checklistState === 'done' || checklistState === 'open') {
      const mark = checklistState === 'done' ? 'x' : ' ';
      lines.push(`${indent}${bullet}[${mark}] ${body}`);
    } else {
      lines.push(body);
    }
  }

  return lines.join('\n');
}

/**
 * Renders clean HTML for the live backdrop layer (kept for backwards compatibility / tests).
 */
export function renderLiveBackdropLineHtml(line: string): string {
  if (!line) return '&nbsp;';
  return formatInlineMarkdownToHtml(line);
}

/**
 * Renders clean HTML for «Красивый вид» preview mode (strips markdown syntax and checklist brackets,
 * since interactive green/red circle buttons are shown directly in the left margin gutter).
 */
export function renderPreviewLineHtml(line: string): string {
  const parsedChecklist = parseChecklistLine(line);
  const contentLine = parsedChecklist ? parsedChecklist.text : line;

  const html = formatInlineMarkdownToHtml(contentLine).replace(
    /<strong>(.*?)<\/strong>/g,
    '<strong class="font-bold text-stone-950 dark:text-white">$1</strong>'
  ).replace(
    /<em>(.*?)<\/em>/g,
    '<em class="italic">$1</em>'
  ).replace(
    /<u>(.*?)<\/u>/g,
    '<u class="underline decoration-stone-600 dark:decoration-stone-300 underline-offset-2">$1</u>'
  );

  if (parsedChecklist?.isCompleted) {
    return `<span class="line-through text-stone-400 dark:text-stone-500">${html || '&nbsp;'}</span>`;
  }

  return html || '&nbsp;';
}
