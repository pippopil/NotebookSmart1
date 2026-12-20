import { parseChecklistLine } from './shoppingParser';

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const MARKER_COLORS = ['yellow', 'green', 'pink', 'blue', 'orange', 'purple'] as const;

/**
 * Renders HTML for the live backdrop layer directly underneath a transparent-text <textarea>.
 *
 * CRITICAL INVARIANT: The character count and horizontal advance of every token MUST match
 * the raw textarea string pixel-for-pixel so the blinking caret and selection never drift.
 * Therefore:
 *  - Delimiter tokens (==yellow:, ==, **, *, <u>, </u>) remain in the DOM with faint opacity (`.live-syntax`).
 *  - Highlight `<mark>` elements inside the backdrop use ZERO horizontal padding and ZERO border.
 *  - `<strong>` keeps `font-weight: inherit` and signals boldness via stronger contrast + subtle underline/background.
 */
export function renderLiveBackdropLineHtml(line: string): string {
  if (!line) return '&nbsp;';

  const parsedChecklist = parseChecklistLine(line);
  let escaped = escapeHtml(line);

  // Legacy <mark class="marker-xxx">...</mark>
  for (const color of MARKER_COLORS) {
    const legacyRe = new RegExp(
      `(&lt;mark class="marker-${color}"&gt;)([\\s\\S]*?)(&lt;\\/mark&gt;)`,
      'gi'
    );
    escaped = escaped.replace(
      legacyRe,
      `<span class="live-syntax">$1</span><mark class="live-marker-${color}">$2</mark><span class="live-syntax">$3</span>`
    );
  }

  // Color markers: ==color:text==
  for (const color of MARKER_COLORS) {
    const colorRe = new RegExp(`(==${color}:)([^\\n]*?)(==)`, 'gi');
    escaped = escaped.replace(
      colorRe,
      `<span class="live-syntax">$1</span><mark class="live-marker-${color}">$2</mark><span class="live-syntax">$3</span>`
    );
  }

  // Generic yellow marker: ==text== (avoid matching section banners like === Доходы ===)
  escaped = escaped.replace(
    /(^|[^=])(==)([^=\n][^=\n]*?)(==)(?!=)/g,
    '$1<span class="live-syntax">$2</span><mark class="live-marker-yellow">$3</mark><span class="live-syntax">$4</span>'
  );

  // Underline: <u>text</u>
  escaped = escaped.replace(
    /(&lt;u&gt;)([^\n]*?)(&lt;\/u&gt;)/gi,
    '<span class="live-syntax">$1</span><u class="live-underline">$2</u><span class="live-syntax">$3</span>'
  );

  // Bold: **text** (same glyph width, highlighted ink & faint warm underline cue)
  escaped = escaped.replace(
    /(\*\*)([^\n*][^\n]*?)(\*\*)/g,
    '<span class="live-syntax">$1</span><span class="live-bold">$2</span><span class="live-syntax">$3</span>'
  );

  // Italic: *text* (avoid matching ** or multiplication spaces like 450 * 2)
  escaped = escaped.replace(
    /(^|[^\w*])(\*)([^\s*\n](?:[^\n*]*?[^\s*\n])?)(\*)(?!\*)/g,
    '$1<span class="live-syntax">$2</span><span class="live-italic">$3</span><span class="live-syntax">$4</span>'
  );

  if (parsedChecklist) {
    const rawPrefixLen = (parsedChecklist.leadingIndent + parsedChecklist.bullet + '[x]').length;
    const prefixEsc = escapeHtml(line.slice(0, rawPrefixLen));
    const restRaw = line.slice(rawPrefixLen);

    // Replace leading prefix cleanly inside escaped string only if it wasn't altered by tags
    if (escaped.startsWith(prefixEsc)) {
      const restHtml = escaped.slice(prefixEsc.length);
      if (parsedChecklist.isCompleted) {
        return `<span class="live-syntax">${prefixEsc}</span><span class="live-checklist-done">${restHtml || '&nbsp;'}</span>`;
      }
      return `<span class="live-syntax-check">${prefixEsc}</span>${restHtml || '&nbsp;'}`;
    }

    if (parsedChecklist.isCompleted && restRaw) {
      return `<span class="live-checklist-done">${escaped}</span>`;
    }
  }

  return escaped;
}

/**
 * Renders clean HTML for «Красивый вид» preview mode (strips markdown syntax and checklist brackets,
 * since interactive green/red circle buttons are shown directly in the left margin gutter).
 */
export function renderPreviewLineHtml(line: string): string {
  const parsedChecklist = parseChecklistLine(line);
  const contentLine = parsedChecklist ? parsedChecklist.text : line;

  let html = escapeHtml(contentLine)
    .replace(
      /&lt;u&gt;(.*?)&lt;\/u&gt;/gi,
      '<u class="underline decoration-stone-600 dark:decoration-stone-300 underline-offset-2">$1</u>'
    );

  for (const color of MARKER_COLORS) {
    html = html
      .replace(
        new RegExp(`&lt;mark class="marker-${color}"&gt;(.*?)&lt;\\/mark&gt;`, 'gi'),
        `<mark class="marker-${color}">$1</mark>`
      )
      .replace(
        new RegExp(`==${color}:([^\\n]*?)==`, 'gi'),
        `<mark class="marker-${color}">$1</mark>`
      );
  }

  html = html
    .replace(/(^|[^=])==([^=\n][^=\n]*?)==(?!=)/g, '$1<mark class="marker-yellow">$2</mark>')
    .replace(/\*\*([^\n*]+?)\*\*/g, '<strong class="font-bold text-stone-950 dark:text-white">$1</strong>')
    .replace(/(^|[^\w*])\*([^\s*\n](?:[^\n*]*?[^\s*\n])?)\*(?!\*)/g, '$1<em class="italic">$2</em>');

  if (parsedChecklist?.isCompleted) {
    return `<span class="line-through text-stone-400 dark:text-stone-500">${html || '&nbsp;'}</span>`;
  }

  return html || '&nbsp;';
}
