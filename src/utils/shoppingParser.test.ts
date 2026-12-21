import { describe, it, expect } from 'vitest';
import {
  parseChecklistLine,
  toggleChecklistLineAtIndex,
  appendChecklistItemLine,
  appendShoppingItemLine,
  STARTER_SHOPPING_CONTENT,
  STARTER_TODO_CONTENT,
  extractShoppingItems,
} from './shoppingParser';
import {
  markdownToRichDocumentHtml,
  renderPreviewLineHtml,
} from './noteHighlight';

describe('shopping checklist helpers & zero-syntax rich highlighting', () => {
  it('parses all supported checklist bullet variants', () => {
    expect(parseChecklistLine('- [ ] Молоко 1 л')).toEqual({
      leadingIndent: '',
      bullet: '- ',
      isCompleted: false,
      text: 'Молоко 1 л',
    });
    expect(parseChecklistLine('  * [x] Сыр 300 г')).toEqual({
      leadingIndent: '  ',
      bullet: '* ',
      isCompleted: true,
      text: 'Сыр 300 г',
    });
    expect(parseChecklistLine('+ [ ] Хлеб')).toEqual({
      leadingIndent: '',
      bullet: '+ ',
      isCompleted: false,
      text: 'Хлеб',
    });
    expect(parseChecklistLine('• [X] Яйца 10 шт')).toEqual({
      leadingIndent: '',
      bullet: '• ',
      isCompleted: true,
      text: 'Яйца 10 шт',
    });
    expect(parseChecklistLine('[ ] Кофе')).toEqual({
      leadingIndent: '',
      bullet: '',
      isCompleted: false,
      text: 'Кофе',
    });
    expect(parseChecklistLine('Обычная строка')).toBeNull();
  });

  it('toggles checklist lines cleanly while preserving indentation and bullet style', () => {
    const content = 'Список:\n- [ ] Молоко 1 л\n  • [x] Хлеб\n+ [ ] Сыр';

    const toggled1 = toggleChecklistLineAtIndex(content, 1);
    expect(toggled1?.nextCompleted).toBe(true);
    expect(toggled1?.content.split('\n')[1]).toBe('- [x] Молоко 1 л');

    const toggled2 = toggleChecklistLineAtIndex(toggled1!.content, 2);
    expect(toggled2?.nextCompleted).toBe(false);
    expect(toggled2?.content.split('\n')[2]).toBe('  • [ ] Хлеб');

    const toggled3 = toggleChecklistLineAtIndex(toggled2!.content, 3);
    expect(toggled3?.nextCompleted).toBe(true);
    expect(toggled3?.content.split('\n')[3]).toBe('+ [x] Сыр');

    expect(toggleChecklistLineAtIndex(content, 0)).toBeNull();
    expect(toggleChecklistLineAtIndex(content, 99)).toBeNull();
  });

  it('appends new unchecked shopping items and starter template extracts valid items', () => {
    expect(appendShoppingItemLine('', 'Яблоки')).toBe('- [ ] Яблоки');
    expect(appendShoppingItemLine('- [ ] Молоко', 'Хлеб')).toBe('- [ ] Молоко\n- [ ] Хлеб');
    expect(appendShoppingItemLine('- [ ] Молоко', '')).toBe('- [ ] Молоко\n- [ ] ');

    const starterItems = extractShoppingItems(STARTER_SHOPPING_CONTENT);
    expect(starterItems.length).toBeGreaterThanOrEqual(4);
    expect(starterItems.every((i) => !i.isCompleted)).toBe(true);

    expect(appendChecklistItemLine('- [ ] Позвонить врачу', 'Купить билеты')).toBe(
      '- [ ] Позвонить врачу\n- [ ] Купить билеты'
    );
    const todoLines = STARTER_TODO_CONTENT.split('\n')
      .map((line) => parseChecklistLine(line))
      .filter(Boolean);
    expect(todoLines.length).toBeGreaterThanOrEqual(4);
    expect(todoLines.every((i) => !i!.isCompleted)).toBe(true);

    const doneTodo = toggleChecklistLineAtIndex(STARTER_TODO_CONTENT, 1);
    expect(doneTodo?.nextCompleted).toBe(true);
    expect(doneTodo?.content.split('\n')[1]).toContain('- [x] ');
  });

  it('renders zero-syntax rich editor HTML with colored words and no visible markdown tokens', () => {
    const html = markdownToRichDocumentHtml(
      '==pink:Кредиты==\nКупить ==yellow:молоко== и **хлеб** *свежий* <u>важно</u>\n- [ ] Яблоки\n- [x] Сыр твёрдый'
    );
    expect(html).toContain('<mark class="marker-pink" data-marker="pink">Кредиты</mark>');
    expect(html).toContain('<mark class="marker-yellow" data-marker="yellow">молоко</mark>');
    expect(html).toContain('<strong>хлеб</strong>');
    expect(html).toContain('<em>свежий</em>');
    expect(html).toContain('<u>важно</u>');
    expect(html).toContain('data-checklist="open"');
    expect(html).toContain('data-checklist="done"');

    // No raw syntax markers should leak into editor display
    expect(html).not.toContain('==pink:');
    expect(html).not.toContain('==yellow:');
    expect(html).not.toContain('==');
    expect(html).not.toContain('**');
    expect(html).not.toContain('- [ ]');
    expect(html).not.toContain('- [x]');

    const xssLine = markdownToRichDocumentHtml('==green:<script>alert(1)</script>==');
    expect(xssLine).not.toContain('<script>');
    expect(xssLine).toContain('&lt;script&gt;');
  });

  it('renders clean preview HTML with strikethrough for bought items and no bracket clutter', () => {
    const bought = renderPreviewLineHtml('- [x] Масло ==pink:срочно==');
    expect(bought).not.toContain('- [x]');
    expect(bought).toContain('line-through');
    expect(bought).toContain('<mark class="marker-pink" data-marker="pink">срочно</mark>');

    const unbought = renderPreviewLineHtml('- [ ] Чай');
    expect(unbought).toBe('Чай');
  });
});
