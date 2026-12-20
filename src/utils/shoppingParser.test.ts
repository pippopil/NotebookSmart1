import { describe, it, expect } from 'vitest';
import {
  parseChecklistLine,
  toggleChecklistLineAtIndex,
  appendShoppingItemLine,
  STARTER_SHOPPING_CONTENT,
  extractShoppingItems,
} from './shoppingParser';
import {
  renderLiveBackdropLineHtml,
  renderPreviewLineHtml,
} from './noteHighlight';

describe('shopping checklist helpers & live highlighting', () => {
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
  });

  it('renders safe live backdrop highlight markup without stripping text characters', () => {
    const highlighted = renderLiveBackdropLineHtml('Купить ==yellow:молоко== и **хлеб**');
    expect(highlighted).toContain('<mark class="live-marker-yellow">молоко</mark>');
    expect(highlighted).toContain('<span class="live-bold">хлеб</span>');
    expect(highlighted).toContain('<span class="live-syntax">==yellow:</span>');

    const doneLine = renderLiveBackdropLineHtml('- [x] Сыр твёрдый');
    expect(doneLine).toContain('live-checklist-done');

    const xssLine = renderLiveBackdropLineHtml('==green:<script>alert(1)</script>==');
    expect(xssLine).not.toContain('<script>');
    expect(xssLine).toContain('&lt;script&gt;');
  });

  it('renders clean preview HTML with strikethrough for bought items and no bracket clutter', () => {
    const bought = renderPreviewLineHtml('- [x] Масло ==pink:срочно==');
    expect(bought).not.toContain('- [x]');
    expect(bought).toContain('line-through');
    expect(bought).toContain('<mark class="marker-pink">срочно</mark>');

    const unbought = renderPreviewLineHtml('- [ ] Чай');
    expect(unbought).toBe('Чай');
  });
});
