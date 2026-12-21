import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { Note, NoteCategory, PaperStyleType, EventCategory, EVENT_CATEGORY_CONFIG, EVENT_CATEGORIES_LIST } from '../types';
import { analyzeNote, formatMoney } from '../utils/mathEngine';
import {
  extractShoppingItems,
  parseChecklistLine,
  toggleChecklistLineAtIndex,
  appendChecklistItemLine,
  STARTER_SHOPPING_CONTENT,
  STARTER_TODO_CONTENT,
} from '../utils/shoppingParser';
import {
  MarkerColor,
  markdownToRichDocumentHtml,
  serializeRichEditorToMarkdown,
  renderPreviewLineHtml,
} from '../utils/noteHighlight';
import {
  detectSmartCategory,
  SmartSuggestedCategory,
} from '../utils/smartCategoryDetector';
import {
  ArrowLeft,
  Trash2,
  Share2,
  Pin,
  ShoppingCart,
  Calculator,
  Calendar,
  FileText,
  Clock,
  Check,
  Copy,
  PlusCircle,
  Grid,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Wallet,
  Sparkles,
  Bell,
  BellRing,
  BellOff,
  Volume2,
  Tag,
  X,
  Plus,
  Bold,
  Italic,
  Underline,
  Highlighter,
  Eye,
  Edit3,
  Send,
  MessageCircle,
  Mic,
  MicOff,
  Square,
  Camera,
  Image as ImageIcon,
  Type,
  Loader2,
  ChevronDown,
  ChevronUp,
  FileAudio,
  Wand2,
  Eraser,
  ListMusic,
  RotateCcw,
  FileCheck,
} from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';
import { ShareNoteModal } from './ShareNoteModal';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { useSpeechDictation } from '../hooks/useSpeechDictation';
import {
  getNotificationPermission,
  requestNotificationPermission,
  sendTestNotification,
  formatReminderDateTime,
  toDateTimeLocalString,
  NotificationPermissionState,
} from '../services/notifications';
import {
  generateAutoTags,
  POPULAR_TAGS,
  normalizeTag,
  hasAiConsent,
  isAiDisabled,
  setAiConsent,
} from '../services/aiTagging';
import {
  parseVoiceFinanceAction,
  VoiceFinanceMatch,
} from '../utils/voiceFinanceParser';
import {
  nativeHaptic,
  isAndroidNativeApp,
  getAndroidNotificationStatus,
  requestAndroidBatteryExemption,
  AndroidNotificationStatus,
} from '../services/nativeBridge';

import { getGlobalAutoCalculate } from '../services/storage';

interface NoteEditorProps {
  note: Note;
  globalAutoCalculate?: boolean;
  autoStartDictation?: boolean;
  onUpdate: (updated: Note) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  onOpenShopping: (note: Note) => void;
  onCreateVoiceNote?: (
    dictatedTitle: string,
    dictatedContent: string,
    startImmediately?: boolean
  ) => void;
}

export const NoteEditor: React.FC<NoteEditorProps> = ({
  note,
  globalAutoCalculate,
  autoStartDictation = false,
  onUpdate,
  onDelete,
  onClose,
  onOpenShopping,
  onCreateVoiceNote,
}) => {
  const [title, setTitle] = useState(note.title);
  const [content, setContent] = useState(note.content);
  const [category, setCategory] = useState<NoteCategory>(note.category || 'note');
  const autoCalculate = globalAutoCalculate !== undefined ? globalAutoCalculate : getGlobalAutoCalculate();
  const [isPinned, setIsPinned] = useState(note.isPinned || false);
  const [eventDate, setEventDate] = useState(note.eventDate || '');
  const [eventTime, setEventTime] = useState(note.eventTime || '');
  const [eventCategory, setEventCategory] = useState<EventCategory>(note.eventCategory || 'meeting');
  const [isEventDone, setIsEventDone] = useState(note.isEventDone || false);
  const [paperStyle, setPaperStyle] = useState<PaperStyleType>(
    note.paperStyle === 'dark-grid' ? 'grid' : (note.paperStyle || 'grid')
  );
  const [showPaperMenu, setShowPaperMenu] = useState(false);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Push Notifications & Reminders state (OS-level on Android, Web Push fallback in browser)
  const [reminderEnabled, setReminderEnabled] = useState(note.reminderEnabled || false);
  const [reminderDateTime, setReminderDateTime] = useState<string>(() => {
    if (note.reminderDateTime) return note.reminderDateTime;
    if (note.category === 'event' && note.eventDate && note.eventTime) {
      return `${note.eventDate}T${note.eventTime}`;
    }
    const defaultDate = new Date(Date.now() + 60 * 60 * 1000);
    return toDateTimeLocalString(defaultDate);
  });
  const [notifPermission, setNotifPermission] = useState<NotificationPermissionState>(() =>
    getNotificationPermission()
  );
  const [androidStatus, setAndroidStatus] = useState<AndroidNotificationStatus | null>(() =>
    getAndroidNotificationStatus()
  );
  const [testNotifSent, setTestNotifSent] = useState(false);

  useEffect(() => {
    if (!isAndroidNativeApp()) return;
    const prevCallback = window.onNativePermissionResult;
    window.onNativePermissionResult = (json: string) => {
      try {
        const parsed = JSON.parse(json) as AndroidNotificationStatus;
        setAndroidStatus(parsed);
        setNotifPermission(parsed.notificationsEnabled ? 'granted' : 'denied');
      } catch {}
      if (prevCallback) prevCallback(json);
    };
    return () => {
      window.onNativePermissionResult = prevCallback;
    };
  }, []);

  // Tags & AI Auto-tagging state
  const [tags, setTags] = useState<string[]>(note.tags || []);
  const [suggestedTags, setSuggestedTags] = useState<string[]>([]);
  const [dismissedSuggestedCategories, setDismissedSuggestedCategories] = useState<
    SmartSuggestedCategory[]
  >([]);
  const [isLoadingAiTags, setIsLoadingAiTags] = useState<boolean>(false);
  const [tagInput, setTagInput] = useState<string>('');
  const [isTagManagerOpen, setIsTagManagerOpen] = useState<boolean>(false);
  const [isAiSource, setIsAiSource] = useState<boolean>(false);
  const [showAiConsentPrompt, setShowAiConsentPrompt] = useState<boolean>(false);
  const [voiceFinanceNotice, setVoiceFinanceNotice] = useState<VoiceFinanceMatch | null>(null);

  // Formatting & Preview Mode
  const [isPreviewMode, setIsPreviewMode] = useState<boolean>(false);
  const [isSocialShareOpen, setIsSocialShareOpen] = useState<boolean>(false);

  // Virtual keyboard & writing focus detection for smart card lifting ("выталкивание карточки вверх")
  const [isKeyboardOpen, setIsKeyboardOpen] = useState<boolean>(false);
  const [isTextareaFocused, setIsTextareaFocused] = useState<boolean>(false);
  const [isCardCollapsedManually, setIsCardCollapsedManually] = useState<boolean | null>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const handleResize = () => {
      // If visual viewport height is substantially smaller than window.innerHeight, the virtual keyboard is open
      const diff = window.innerHeight - vv.height;
      setIsKeyboardOpen(diff > 140);
    };
    vv.addEventListener('resize', handleResize);
    return () => vv.removeEventListener('resize', handleResize);
  }, []);

  const isTyping = isTextareaFocused || isKeyboardOpen;
  const shouldLiftCard = isCardCollapsedManually !== null ? isCardCollapsedManually : isTyping;

  // Mobile swipe navigation: swipe horizontally returns to main notes screen
  useSwipeBack({
    onBack: onClose,
    enabled: true,
  });

  // Font Size Presets (scaling font, line height, background lines & calculation rows together)
  const FONT_PRESETS = [
    { label: 'Мелкий', size: 13, lineHeight: 24 },
    { label: 'Стандарт', size: 15, lineHeight: 28 },
    { label: 'Крупный', size: 18, lineHeight: 34 },
    { label: 'Большой', size: 22, lineHeight: 40 },
    { label: 'Макси', size: 26, lineHeight: 48 },
  ];

  const [fontPresetIndex, setFontPresetIndex] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('notebook_font_idx');
      if (saved !== null) {
        const idx = Number(saved);
        if (idx >= 0 && idx < 5) return idx;
      }
    } catch {}
    return 1; // default 'Стандарт' 15px / 28px
  });

  const currentFont = FONT_PRESETS[fontPresetIndex] || FONT_PRESETS[1];

  const handleFontSizeChange = (delta: number) => {
    triggerHaptic(10);
    const nextIdx = Math.max(0, Math.min(FONT_PRESETS.length - 1, fontPresetIndex + delta));
    setFontPresetIndex(nextIdx);
    try {
      localStorage.setItem('notebook_font_idx', String(nextIdx));
    } catch {}
  };

  // OCR Recognition State & File input refs
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [isOcrProcessing, setIsOcrProcessing] = useState<boolean>(false);
  const [ocrStatusText, setOcrStatusText] = useState<string>('');
  const [showOcrMenu, setShowOcrMenu] = useState<boolean>(false);

  // Unified scroll container & exact wrapped-line alignment refs
  const sheetScrollRef = useRef<HTMLDivElement>(null);
  const editorColumnRef = useRef<HTMLDivElement>(null);
  const richEditorRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const calcColumnRef = useRef<HTMLDivElement>(null);
  const lastSyncedMarkdownRef = useRef<string | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const [lineHeights, setLineHeights] = useState<number[]>([]);
  const [sheetViewportHeight, setSheetViewportHeight] = useState<number>(380);

  // Image OCR Handler
  const handleImageFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (!file.type.startsWith('image/')) {
      setCopiedText('Выберите файл изображения (JPG, PNG, WEBP)');
      setTimeout(() => setCopiedText(null), 2500);
      return;
    }

    triggerHaptic(15);
    setIsOcrProcessing(true);
    setOcrStatusText('Чтение изображения...');

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64Url = reader.result as string;
        setOcrStatusText('AI распознает дела, покупки и расходы...');

        const response = await fetch('/api/ocr-scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image: base64Url,
            mimeType: file.type || 'image/jpeg',
          }),
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.error || 'Ошибка распознавания');
        }

        const data = await response.json();
        const extracted = (data.text || '').trim();

        if (extracted) {
          triggerHaptic(25);
          setContent((prev) => {
            if (!prev.trim()) return extracted;
            return prev.trimEnd() + '\n\n' + extracted;
          });
          setCopiedText('✓ Распознано и добавлено в тетрадь!');
          setTimeout(() => setCopiedText(null), 3000);
        } else {
          setCopiedText('Текст на изображении не обнаружен');
          setTimeout(() => setCopiedText(null), 3000);
        }
      } catch (err: any) {
        console.error('OCR Error:', err);
        setCopiedText(err.message || 'Ошибка распознавания');
        setTimeout(() => setCopiedText(null), 3500);
      } finally {
        setIsOcrProcessing(false);
        setOcrStatusText('');
      }
    };

    reader.onerror = () => {
      setIsOcrProcessing(false);
      setOcrStatusText('');
      setCopiedText('Ошибка чтения файла изображения');
      setTimeout(() => setCopiedText(null), 2500);
    };

    reader.readAsDataURL(file);
  };

  // Auto-analysis of math and shopping automatically when autoCalculate !== false
  const mathSummary = useMemo(
    () => analyzeNote(content, category, autoCalculate),
    [content, category, autoCalculate]
  );
  const shoppingItems = useMemo(() => extractShoppingItems(content), [content]);
  const rawLines = useMemo(() => content.split('\n'), [content]);
  const checklistLinesMeta = useMemo(
    () => rawLines.map((line) => parseChecklistLine(line)),
    [rawLines]
  );
  const hasChecklistLines = useMemo(
    () => checklistLinesMeta.some(Boolean),
    [checklistLinesMeta]
  );
  const completedChecklistCount = useMemo(
    () => checklistLinesMeta.filter((item) => item?.isCompleted).length,
    [checklistLinesMeta]
  );
  const totalChecklistCount = useMemo(
    () => checklistLinesMeta.filter(Boolean).length,
    [checklistLinesMeta]
  );

  const isShoppingChecklist = category === 'shopping';

  // Toggle green <-> red circle button on any checklist line directly in editor or preview
  const handleToggleChecklistLine = useCallback(
    (lineIdx: number) => {
      const toggled = toggleChecklistLineAtIndex(content, lineIdx);
      if (!toggled) return;
      triggerHaptic(toggled.nextCompleted ? 18 : 10);
      setContent(toggled.content);
      if (isShoppingChecklist) {
        setCopiedText(toggled.nextCompleted ? 'Куплено' : 'Снова к покупке');
      } else {
        setCopiedText(toggled.nextCompleted ? 'Выполнено' : 'Вернуто в дела');
      }
      setTimeout(() => setCopiedText(null), 1300);
    },
    [content, isShoppingChecklist]
  );

  // Helper: ensure caret sits at the end of a specific .rich-line div
  const focusRichLineEnd = useCallback((lineEl: HTMLElement) => {
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(lineEl);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    savedRangeRef.current = range.cloneRange();
  }, []);

  // Helper: read canonical markdown from the live rich editor without triggering DOM reset
  const syncMarkdownFromRichEditor = useCallback(() => {
    const el = richEditorRef.current;
    if (!el) return '';
    if (el.childNodes.length === 0) {
      const emptyLine = document.createElement('div');
      emptyLine.className = 'rich-line';
      emptyLine.appendChild(document.createElement('br'));
      el.appendChild(emptyLine);
    }
    const nextMd = serializeRichEditorToMarkdown(el);
    lastSyncedMarkdownRef.current = nextMd;
    setContent(nextMd);
    return nextMd;
  }, []);

  // Track active selection inside rich editor so Android/iOS toolbar taps never lose selected words
  useEffect(() => {
    const handleSelectionChange = () => {
      const el = richEditorRef.current;
      const sel = window.getSelection();
      if (!el || !sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (el.contains(range.commonAncestorContainer)) {
        savedRangeRef.current = range.cloneRange();
      }
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, []);

  // Quick-add a new checklist item line (shopping item or to-do task) with a green circle button
  const handleAddChecklistItem = useCallback(() => {
    triggerHaptic(12);
    const nextContent = appendChecklistItemLine(content, '');
    lastSyncedMarkdownRef.current = null;
    setContent(nextContent);
    setIsPreviewMode(false);
    setTimeout(() => {
      const el = richEditorRef.current;
      if (el) {
        el.focus();
        const lastLine = el.lastElementChild as HTMLElement | null;
        if (lastLine) {
          focusRichLineEnd(lastLine);
        }
      }
    }, 25);
  }, [content, focusRichLineEnd]);

  // Apply quick starter template inside a brand-new blank note
  const handleApplyStarterTemplate = useCallback(
    (target: 'note' | 'todo' | 'shopping' | 'payment' | 'event') => {
      triggerHaptic(15);
      lastSyncedMarkdownRef.current = null;
      if (target === 'todo') {
        setCategory('note');
        setTitle((prev) => prev.trim() ? prev : 'Список дел');
        setContent(STARTER_TODO_CONTENT);
        setIsPreviewMode(false);
        return;
      }
      if (target === 'shopping') {
        setCategory('shopping');
        setTitle((prev) => prev.trim() ? prev : 'Список покупок');
        setContent(STARTER_SHOPPING_CONTENT);
        setIsPreviewMode(false);
        return;
      }
      if (target === 'payment') {
        setCategory('payment');
        setTitle((prev) => prev.trim() ? prev : 'Бюджет и расходы');
        setContent(
          `Учет финансов:\n\n=== Доходы ===\n+ Зарплата: 95 000 руб\n\n=== Расходы ===\n- Аренда: 35 000 руб\n- Продукты: 18 500\n\nОстаток в итоге:`
        );
        return;
      }
      if (target === 'event') {
        setCategory('event');
        setTitle((prev) => prev.trim() ? prev : 'Новое событие');
        setContent(`План события:\n14:00 — Встреча\n- [ ] Подготовить материалы`);
        return;
      }
      setCategory('note');
      setTimeout(() => richEditorRef.current?.focus(), 20);
    },
    []
  );

  // Locate direct .rich-line child containing a node
  const getClosestRichLine = useCallback((node: Node | null): HTMLElement | null => {
    const root = richEditorRef.current;
    if (!root || !node) return null;
    let curr: Node | null = node;
    while (curr && curr !== root) {
      if (curr.parentNode === root && curr.nodeType === 1) {
        return curr as HTMLElement;
      }
      curr = curr.parentNode;
    }
    return null;
  }, []);

  // Structured Enter handler: keeps every logical line as a clean direct div.rich-line child
  // and auto-continues shopping checklist lines with green circles.
  const handleRichKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      const root = richEditorRef.current;
      const sel = window.getSelection();
      if (!root || !sel || sel.rangeCount === 0) return;

      e.preventDefault();
      const range = sel.getRangeAt(0);
      if (!range.collapsed) {
        range.deleteContents();
      }

      let lineEl = getClosestRichLine(range.startContainer);
      if (!lineEl) {
        lineEl = document.createElement('div');
        lineEl.className = 'rich-line';
        lineEl.appendChild(document.createElement('br'));
        root.appendChild(lineEl);
      }

      const checklistState = lineEl.getAttribute('data-checklist');
      const lineText = (lineEl.textContent || '').replace(/\u00A0/g, ' ').trim();

      // If Enter pressed on an empty checklist line, exit checklist mode cleanly
      if ((checklistState === 'open' || checklistState === 'done') && !lineText) {
        lineEl.removeAttribute('data-checklist');
        lineEl.removeAttribute('data-bullet');
        lineEl.removeAttribute('data-indent');
        syncMarkdownFromRichEditor();
        return;
      }

      const tailRange = document.createRange();
      tailRange.setStart(range.startContainer, range.startOffset);
      tailRange.setEndAfter(lineEl.lastChild || lineEl);
      const tailFrag = tailRange.extractContents();

      const newLine = document.createElement('div');
      newLine.className = 'rich-line';
      if (checklistState === 'open' || checklistState === 'done') {
        newLine.setAttribute('data-checklist', 'open');
        newLine.setAttribute('data-bullet', lineEl.getAttribute('data-bullet') || '- ');
        const indent = lineEl.getAttribute('data-indent');
        if (indent) newLine.setAttribute('data-indent', indent);
      }

      if (tailFrag.textContent || tailFrag.querySelector('mark,strong,em,u')) {
        newLine.appendChild(tailFrag);
      } else {
        newLine.appendChild(document.createElement('br'));
      }

      if (!lineEl.textContent && !lineEl.querySelector('br,mark,strong,em,u')) {
        lineEl.appendChild(document.createElement('br'));
      }

      if (lineEl.nextSibling) {
        root.insertBefore(newLine, lineEl.nextSibling);
      } else {
        root.appendChild(newLine);
      }

      const nextRange = document.createRange();
      nextRange.setStart(newLine, 0);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      savedRangeRef.current = nextRange.cloneRange();

      syncMarkdownFromRichEditor();
    },
    [getClosestRichLine, syncMarkdownFromRichEditor]
  );

  // Plain-text paste handler: prevents external HTML/styles from corrupting the notebook
  const handleRichPaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      const root = richEditorRef.current;
      const sel = window.getSelection();
      if (!root || !sel || sel.rangeCount === 0) return;

      e.preventDefault();
      const plain = e.clipboardData.getData('text/plain');
      if (!plain) return;

      const pastedLines = plain.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
      const range = sel.getRangeAt(0);
      range.deleteContents();

      if (pastedLines.length === 1) {
        const textNode = document.createTextNode(pastedLines[0]);
        range.insertNode(textNode);
        range.setStartAfter(textNode);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        savedRangeRef.current = range.cloneRange();
      } else {
        let lineEl = getClosestRichLine(range.startContainer);
        if (!lineEl) {
          lineEl = document.createElement('div');
          lineEl.className = 'rich-line';
          root.appendChild(lineEl);
        }

        const tailRange = document.createRange();
        tailRange.setStart(range.startContainer, range.startOffset);
        tailRange.setEndAfter(lineEl.lastChild || lineEl);
        const tailFrag = tailRange.extractContents();

        const firstText = document.createTextNode(pastedLines[0]);
        range.insertNode(firstText);

        let anchor: HTMLElement = lineEl;
        for (let i = 1; i < pastedLines.length; i++) {
          const nextDiv = document.createElement('div');
          nextDiv.className = 'rich-line';
          if (pastedLines[i]) {
            nextDiv.appendChild(document.createTextNode(pastedLines[i]));
          } else {
            nextDiv.appendChild(document.createElement('br'));
          }
          if (anchor.nextSibling) {
            root.insertBefore(nextDiv, anchor.nextSibling);
          } else {
            root.appendChild(nextDiv);
          }
          anchor = nextDiv;
        }

        const firstTailChild = tailFrag.firstChild;
        if (tailFrag.textContent || tailFrag.querySelector('mark,strong,em,u')) {
          if (anchor.childNodes.length === 1 && anchor.firstChild?.nodeName === 'BR') {
            anchor.innerHTML = '';
          }
          anchor.appendChild(tailFrag);
        }

        const caretAfter = document.createRange();
        if (firstTailChild && anchor.contains(firstTailChild)) {
          caretAfter.setStartBefore(firstTailChild);
        } else {
          caretAfter.selectNodeContents(anchor);
          caretAfter.collapse(false);
        }

        sel.removeAllRanges();
        sel.addRange(caretAfter);
        savedRangeRef.current = caretAfter.cloneRange();
      }

      syncMarkdownFromRichEditor();
    },
    [getClosestRichLine, syncMarkdownFromRichEditor]
  );

  // Real-time smart category suggestion ('Финансы', 'Покупки', 'Событие') based on note text
  const smartCategorySuggestion = useMemo(() => {
    const detected = detectSmartCategory(title, content, category, {
      calcSummary: mathSummary,
      shoppingItemsCount: shoppingItems.length,
    });
    if (!detected) return null;
    if (dismissedSuggestedCategories.includes(detected.category)) return null;
    return detected;
  }, [title, content, category, mathSummary, shoppingItems.length, dismissedSuggestedCategories]);

  const handleApplySuggestedCategory = useCallback(() => {
    if (!smartCategorySuggestion) return;
    nativeHaptic('medium');
    setCategory(smartCategorySuggestion.category);

    if (smartCategorySuggestion.category === 'event') {
      if (!eventDate && smartCategorySuggestion.extractedEventDate) {
        setEventDate(smartCategorySuggestion.extractedEventDate);
      }
      if (!eventTime && smartCategorySuggestion.extractedEventTime) {
        setEventTime(smartCategorySuggestion.extractedEventTime);
      }
      if (smartCategorySuggestion.extractedEventSubcategory) {
        setEventCategory(smartCategorySuggestion.extractedEventSubcategory);
      }
    }

    setDismissedSuggestedCategories((prev) =>
      prev.filter((c) => c !== smartCategorySuggestion.category)
    );
    setCopiedText(`✓ Категория изменена на «${smartCategorySuggestion.label}»`);
    setTimeout(() => setCopiedText(null), 2200);
  }, [smartCategorySuggestion, eventDate, eventTime]);

  // Measure the exact visual height of each logical line (including soft wraps on mobile)
  // so every result pill in Column 2 and every green/red circle stays aligned opposite its line.
  const measureLineHeights = useCallback(() => {
    const sourceEl = isPreviewMode ? previewRef.current : richEditorRef.current;
    if (!sourceEl) return;

    const baseLineHeight = currentFont.lineHeight;
    const children = sourceEl.children;
    const nextHeights: number[] = new Array(children.length);

    for (let i = 0; i < children.length; i++) {
      const child = children[i] as HTMLElement;
      const rectHeight = child.getBoundingClientRect().height;
      nextHeights[i] = Math.max(baseLineHeight, Math.round(rectHeight));
    }

    setLineHeights((prev) => {
      if (
        prev.length === nextHeights.length &&
        prev.every((val, idx) => val === nextHeights[idx])
      ) {
        return prev;
      }
      return nextHeights;
    });

    if (sheetScrollRef.current) {
      const vpHeight = sheetScrollRef.current.clientHeight;
      if (vpHeight > 0) {
        setSheetViewportHeight((prev) => (prev === vpHeight ? prev : vpHeight));
      }
    }
  }, [isPreviewMode, currentFont.lineHeight]);

  // Synchronize external content changes (note switch, preview exit, template, toggle circle, cloud sync) into contentEditable
  useLayoutEffect(() => {
    if (isPreviewMode) {
      lastSyncedMarkdownRef.current = null;
      return;
    }
    const el = richEditorRef.current;
    if (!el) return;
    if (lastSyncedMarkdownRef.current !== content || el.childNodes.length === 0) {
      el.innerHTML = markdownToRichDocumentHtml(content);
      lastSyncedMarkdownRef.current = content;
    }
    measureLineHeights();
  }, [
    isPreviewMode,
    note.id,
    content,
    currentFont.size,
    currentFont.lineHeight,
    measureLineHeights,
  ]);

  useLayoutEffect(() => {
    measureLineHeights();
  }, [
    measureLineHeights,
    rawLines,
    currentFont.size,
    currentFont.lineHeight,
    mathSummary.totalCalculatedLines,
  ]);

  useEffect(() => {
    const editorCol = editorColumnRef.current;
    const sheetEl = sheetScrollRef.current;
    if (!editorCol && !sheetEl) return;

    let rafId = 0;
    const scheduleMeasure = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        measureLineHeights();
      });
    };

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(scheduleMeasure)
        : null;

    if (observer) {
      if (editorCol) observer.observe(editorCol);
      if (sheetEl) observer.observe(sheetEl);
    }

    if (typeof document !== 'undefined' && 'fonts' in document) {
      document.fonts.ready.then(scheduleMeasure).catch(() => {});
    }

    return () => {
      cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [measureLineHeights]);



  // Synchronize state changes back to parent
  useEffect(() => {
    onUpdate({
      ...note,
      title,
      content,
      category,
      tags,
      isPinned,
      eventDate,
      eventTime,
      eventCategory,
      isEventDone,
      paperStyle,
      reminderEnabled,
      reminderDateTime,
      reminderTriggered: false,
      updatedAt: Date.now(),
      cachedTotal: mathSummary.grandTotal,
      cachedIncome: mathSummary.totalIncome,
      cachedExpenses: mathSummary.totalExpenses,
      cachedNetBalance: mathSummary.netBalance,
      cachedPieces: mathSummary.totalPieces,
      currency: mathSummary.currency,
      shoppingItemsCount: shoppingItems.length,
      completedItemsCount: shoppingItems.filter((i) => i.isCompleted).length,
    });
  }, [
    title,
    content,
    category,
    tags,
    isPinned,
    eventDate,
    eventTime,
    eventCategory,
    isEventDone,
    paperStyle,
    reminderEnabled,
    reminderDateTime,
  ]);

  // Haptic feedback (Native Android Vibrator with browser fallback)
  const triggerHaptic = (ms: number = 12) => {
    nativeHaptic(ms >= 30 ? 'heavy' : ms >= 20 ? 'medium' : 'light');
  };

  // Add a tag to current note
  const handleAddTag = (tagToAdd: string) => {
    const norm = normalizeTag(tagToAdd);
    if (!norm) return;
    triggerHaptic(10);
    setTags((prev) =>
      prev.some((t) => t.toLowerCase() === norm.toLowerCase()) ? prev : [...prev, norm]
    );
    setSuggestedTags((prev) => prev.filter((t) => t.toLowerCase() !== norm.toLowerCase()));
    setTagInput('');
  };

  // Remove a tag
  const handleRemoveTag = (tagToRemove: string) => {
    triggerHaptic(10);
    setTags((prev) => prev.filter((t) => t !== tagToRemove));
  };

  // Keyboard navigation in editor: Ctrl/Cmd+S to save, Esc to exit/close popups (DS R-A11Y-02)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        triggerHaptic(10);
        onUpdate({
          ...note,
          title,
          content,
          category,
          tags,
          isPinned,
          eventDate,
          eventTime,
          eventCategory,
          isEventDone,
          paperStyle,
          reminderEnabled,
          reminderDateTime,
          updatedAt: Date.now(),
        });
        setCopiedText('✓ Заметка сохранена');
        setTimeout(() => setCopiedText(null), 1800);
      } else if (e.key === 'Escape') {
        if (isTagManagerOpen) {
          setIsTagManagerOpen(false);
        } else if (showAiConsentPrompt) {
          setShowAiConsentPrompt(false);
        } else if (isSocialShareOpen) {
          setIsSocialShareOpen(false);
        } else if (showVoiceModal) {
          setShowVoiceModal(false);
        } else if (showPaperMenu) {
          setShowPaperMenu(false);
        } else if (showOcrMenu) {
          setShowOcrMenu(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    note,
    title,
    content,
    category,
    tags,
    isPinned,
    eventDate,
    eventTime,
    eventCategory,
    isEventDone,
    paperStyle,
    reminderEnabled,
    reminderDateTime,
    isTagManagerOpen,
    showAiConsentPrompt,
    isSocialShareOpen,
    showPaperMenu,
    showOcrMenu,
    onUpdate,
    onClose,
  ]);

  // Execute AI Auto-Tagging (with explicit privacy gate DS R-AI-04 / A-02)
  const executeAutoTagging = async (allowNetwork: boolean) => {
    setIsLoadingAiTags(true);
    try {
      const res = await generateAutoTags(title, content, category, { allowNetwork });
      const filtered = res.tags.filter(
        (t) => !tags.some((existing) => existing.toLowerCase() === t.toLowerCase())
      );
      setSuggestedTags(filtered);
      setIsAiSource(res.isAiGenerated);
      if (allowNetwork && res.blockedReason === 'ai_disabled') {
        setCopiedText('AI отключён в настройках — подобраны локальные теги');
        setTimeout(() => setCopiedText(null), 2600);
      } else if (allowNetwork && res.blockedReason === 'offline') {
        setCopiedText('Нет сети (требуется интернет) — подобраны локальные теги');
        setTimeout(() => setCopiedText(null), 2600);
      }
    } catch {
      // Handled internally in generateAutoTags
    } finally {
      setIsLoadingAiTags(false);
    }
  };

  // Manual click on AI Auto-Tagging button
  const handleTriggerAiTagging = async () => {
    triggerHaptic(15);
    if (!isAiDisabled() && !hasAiConsent()) {
      setShowAiConsentPrompt(true);
      return;
    }
    await executeAutoTagging(true);
  };

  // Suggest tags locally without transmitting note content over network (DS A-02)
  useEffect(() => {
    const combined = `${title} ${content}`.trim();
    if (combined.length >= 6 && tags.length === 0 && suggestedTags.length === 0) {
      const timer = setTimeout(() => {
        void executeAutoTagging(false);
      }, 900);
      return () => clearTimeout(timer);
    }
  }, [title, content]);

  // Insert snippet or operator at caret position in the rich editor
  const insertTextAtCursor = (textToInsert: string) => {
    triggerHaptic();
    const el = richEditorRef.current;
    if (isPreviewMode || !el) {
      lastSyncedMarkdownRef.current = null;
      setContent((prev) => prev + textToInsert);
      return;
    }

    el.focus();
    const sel = window.getSelection();
    if (!sel) return;

    let range = savedRangeRef.current;
    if (!range || !el.contains(range.commonAncestorContainer)) {
      range = document.createRange();
      const targetLine = (el.lastElementChild as HTMLElement) || el;
      range.selectNodeContents(targetLine);
      range.collapse(false);
    }

    sel.removeAllRanges();
    sel.addRange(range);
    range.deleteContents();

    const parts = textToInsert.split('\n');
    const firstNode = document.createTextNode(parts[0]);
    range.insertNode(firstNode);

    if (parts.length === 1) {
      const nextRange = document.createRange();
      nextRange.setStartAfter(firstNode);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      savedRangeRef.current = nextRange.cloneRange();
    } else {
      let anchor = getClosestRichLine(firstNode) || (el.lastElementChild as HTMLElement);
      for (let i = 1; i < parts.length; i++) {
        const nextDiv = document.createElement('div');
        nextDiv.className = 'rich-line';
        if (parts[i]) {
          nextDiv.appendChild(document.createTextNode(parts[i]));
        } else {
          nextDiv.appendChild(document.createElement('br'));
        }
        if (anchor && anchor.parentNode === el && anchor.nextSibling) {
          el.insertBefore(nextDiv, anchor.nextSibling);
        } else {
          el.appendChild(nextDiv);
        }
        anchor = nextDiv;
      }
      if (anchor) focusRichLineEnd(anchor);
    }

    syncMarkdownFromRichEditor();
  };

  // Voice Dictation & Dedicated Voice Transcription Hub
  const [useSmartPunctuation, setUseSmartPunctuation] = useState<boolean>(true);
  const [showVoiceModal, setShowVoiceModal] = useState<boolean>(false);
  const [transcriptHistory, setTranscriptHistory] = useState<
    { id: string; time: string; text: string }[]
  >([]);

  const handleSpeechFinal = (finalChunk: string) => {
    triggerHaptic(10);
    const chunkTrimmed = finalChunk.trim();
    if (!chunkTrimmed) return;

    const nowTime = new Date().toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    setTranscriptHistory((prev) => [
      ...prev,
      {
        id: String(Date.now()) + '-' + Math.random().toString(36).substring(2, 6),
        time: nowTime,
        text: chunkTrimmed,
      },
    ]);

    const voiceFinance = parseVoiceFinanceAction(chunkTrimmed);
    if (voiceFinance) {
      setVoiceFinanceNotice(voiceFinance);
      setTags((prev) =>
        prev.some((t) => t.toLowerCase() === '#auto_voice') ? prev : [...prev, '#auto_voice']
      );
      if (category === 'note' || category === 'general') {
        setCategory('payment');
      }
    }

    // Auto-generate a concise title when creating a new note purely by voice dictation
    if (!title.trim() && !content.trim()) {
      const cleanHeadline = chunkTrimmed.replace(/\s+/g, ' ').trim();
      const shortTitle =
        cleanHeadline.length > 48
          ? `${cleanHeadline.slice(0, 48).replace(/\s+\S*$/, '')}…`
          : cleanHeadline;
      if (shortTitle) {
        setTitle(shortTitle.charAt(0).toUpperCase() + shortTitle.slice(1));
      }
    }

    const chunkToAppend = voiceFinance ? voiceFinance.formattedLine : chunkTrimmed;
    const el = richEditorRef.current;
    if (!isPreviewMode && el && content.trim()) {
      const prefix = voiceFinance ? '\n' : ' ';
      insertTextAtCursor(prefix + chunkToAppend);
    } else {
      lastSyncedMarkdownRef.current = null;
      setContent((prev) => {
        if (!prev) return chunkToAppend;
        const needsSpace = !/\s$/.test(prev) && !/^[.,;:!?]/.test(chunkToAppend);
        return prev + (voiceFinance ? '\n' : needsSpace ? ' ' : '') + chunkToAppend;
      });
    }
  };

  const {
    isListening,
    interimTranscript,
    error: speechError,
    clearError: clearSpeechError,
    isSupported: isSpeechSupported,
    startListening,
    stopListening,
    toggleListening,
  } = useSpeechDictation({
    onFinalTranscript: handleSpeechFinal,
    lang: 'ru-RU',
    smartPunctuation: useSmartPunctuation,
  });

  // Auto-start Web Speech API dictation when opened via "New Note by Dictation"
  const autoStartTriggeredRef = useRef(false);
  useEffect(() => {
    if (autoStartDictation && isSpeechSupported && !autoStartTriggeredRef.current) {
      autoStartTriggeredRef.current = true;
      startListening();
    }
  }, [autoStartDictation, isSpeechSupported, startListening]);

  // Helper: restore active selection inside rich editor (crucial for Android/iOS toolbar taps)
  const getActiveRichRange = (): Range | null => {
    const el = richEditorRef.current;
    if (!el || isPreviewMode) return null;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const curr = sel.getRangeAt(0);
      if (el.contains(curr.commonAncestorContainer) && !curr.collapsed) {
        savedRangeRef.current = curr.cloneRange();
        return curr;
      }
    }
    if (savedRangeRef.current && el.contains(savedRangeRef.current.commonAncestorContainer)) {
      const restored = savedRangeRef.current.cloneRange();
      sel?.removeAllRanges();
      sel?.addRange(restored);
      return restored;
    }
    return null;
  };

  // Strip nested <mark> elements inside a DocumentFragment while preserving inner text & B/I/U
  const unwrapMarksInFragment = (frag: DocumentFragment) => {
    frag.querySelectorAll('mark').forEach((markEl) => {
      const parent = markEl.parentNode;
      if (!parent) return;
      while (markEl.firstChild) {
        parent.insertBefore(markEl.firstChild, markEl);
      }
      parent.removeChild(markEl);
    });
  };

  // Direct WYSIWYG inline formatting (Bold / Italic / Underline — zero ** or <u> syntax text)
  const applyInlineStyle = (tagName: 'strong' | 'em' | 'u') => {
    triggerHaptic(10);
    const el = richEditorRef.current;
    if (!el || isPreviewMode) return;

    const range = getActiveRichRange();
    if (!range || range.collapsed) {
      const cmd = tagName === 'strong' ? 'bold' : tagName === 'em' ? 'italic' : 'underline';
      el.focus();
      document.execCommand(cmd, false);
      syncMarkdownFromRichEditor();
      return;
    }

    // If selection is strictly inside the same formatting element, toggle it off cleanly
    let parentEl: HTMLElement | null =
      range.commonAncestorContainer.nodeType === 1
        ? (range.commonAncestorContainer as HTMLElement)
        : range.commonAncestorContainer.parentElement;

    while (parentEl && parentEl !== el) {
      if (
        (tagName === 'strong' && (parentEl.tagName === 'STRONG' || parentEl.tagName === 'B')) ||
        (tagName === 'em' && (parentEl.tagName === 'EM' || parentEl.tagName === 'I')) ||
        (tagName === 'u' && parentEl.tagName === 'U')
      ) {
        const parent = parentEl.parentNode;
        if (parent) {
          const first = parentEl.firstChild;
          const last = parentEl.lastChild;
          while (parentEl.firstChild) {
            parent.insertBefore(parentEl.firstChild, parentEl);
          }
          parent.removeChild(parentEl);
          if (first && last) {
            const nextRange = document.createRange();
            nextRange.setStartBefore(first);
            nextRange.setEndAfter(last);
            const sel = window.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(nextRange);
            savedRangeRef.current = nextRange.cloneRange();
          }
          syncMarkdownFromRichEditor();
          return;
        }
      }
      parentEl = parentEl.parentElement;
    }

    const wrapper = document.createElement(tagName);
    const frag = range.extractContents();
    wrapper.appendChild(frag);
    range.insertNode(wrapper);

    const nextRange = document.createRange();
    nextRange.selectNodeContents(wrapper);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(nextRange);
    savedRangeRef.current = nextRange.cloneRange();
    syncMarkdownFromRichEditor();
  };

  // Direct zero-syntax color highlighter: ONLY changes the color of the selected words
  // (zero ==pink: or == text anywhere!)
  const applyColorMarker = (colorName: MarkerColor) => {
    triggerHaptic(10);
    const el = richEditorRef.current;
    if (!el) return;

    if (isPreviewMode) {
      setIsPreviewMode(false);
      setCopiedText('Переключено в режим редактирования — выделите слово и нажмите цвет');
      setTimeout(() => setCopiedText(null), 2200);
      return;
    }

    let range = getActiveRichRange();
    const sel = window.getSelection();

    if (!range || range.collapsed) {
      const targetRange = range || document.createRange();
      if (!range) {
        const lastLine = (el.lastElementChild as HTMLElement) || el;
        targetRange.selectNodeContents(lastLine);
        targetRange.collapse(false);
      }
      const mark = document.createElement('mark');
      mark.className = `marker-${colorName}`;
      mark.setAttribute('data-marker', colorName);
      mark.textContent = 'выделение';
      targetRange.insertNode(mark);

      const nextRange = document.createRange();
      nextRange.selectNodeContents(mark);
      sel?.removeAllRanges();
      sel?.addRange(nextRange);
      savedRangeRef.current = nextRange.cloneRange();
      el.focus();
      syncMarkdownFromRichEditor();
      return;
    }

    // Check if user selected words already inside a <mark> — recolor cleanly without nesting
    const startLine = getClosestRichLine(range.startContainer);
    const endLine = getClosestRichLine(range.endContainer);

    if (startLine && endLine && startLine !== endLine) {
      // Multi-line selection: apply marker safely within the selected line(s)
      const frag = range.extractContents();
      unwrapMarksInFragment(frag);
      const wrap = document.createElement('mark');
      wrap.className = `marker-${colorName}`;
      wrap.setAttribute('data-marker', colorName);
      wrap.appendChild(frag);
      range.insertNode(wrap);
      const nextRange = document.createRange();
      nextRange.selectNodeContents(wrap);
      sel?.removeAllRanges();
      sel?.addRange(nextRange);
      savedRangeRef.current = nextRange.cloneRange();
      syncMarkdownFromRichEditor();
      return;
    }

    // If single existing <mark> wraps the selection, swap its color class in place
    let ancestor: HTMLElement | null =
      range.commonAncestorContainer.nodeType === 1
        ? (range.commonAncestorContainer as HTMLElement)
        : range.commonAncestorContainer.parentElement;
    while (ancestor && ancestor !== el && ancestor !== startLine) {
      if (ancestor.tagName === 'MARK' && ancestor.textContent === range.toString()) {
        ancestor.className = `marker-${colorName}`;
        ancestor.setAttribute('data-marker', colorName);
        const nextRange = document.createRange();
        nextRange.selectNodeContents(ancestor);
        sel?.removeAllRanges();
        sel?.addRange(nextRange);
        savedRangeRef.current = nextRange.cloneRange();
        syncMarkdownFromRichEditor();
        return;
      }
      ancestor = ancestor.parentElement;
    }

    const frag = range.extractContents();
    unwrapMarksInFragment(frag);
    const mark = document.createElement('mark');
    mark.className = `marker-${colorName}`;
    mark.setAttribute('data-marker', colorName);
    mark.appendChild(frag);
    range.insertNode(mark);

    const nextRange = document.createRange();
    nextRange.selectNodeContents(mark);
    sel?.removeAllRanges();
    sel?.addRange(nextRange);
    savedRangeRef.current = nextRange.cloneRange();
    el.focus();
    syncMarkdownFromRichEditor();
  };

  // One-click sanitizer: strips legacy <mark class="..."> HTML code tags and restores clean text
  const handleCleanCodeTags = () => {
    triggerHaptic(20);
    const cleaned = content
      .replace(/<mark class="marker-[^"]+">(.*?)<\/mark>/gi, '$1')
      .replace(/<mark[^>]*>(.*?)<\/mark>/gi, '$1')
      .replace(/==(?:[a-z]+:)?(.*?)==/gi, '$1')
      .replace(/<\/?[a-z][^>]*>/gi, '');
    lastSyncedMarkdownRef.current = null;
    setContent(cleaned);
    setCopiedText('✓ Выделение очищено!');
    setTimeout(() => setCopiedText(null), 2200);
  };

  // Remove color marker from selected text (or entire text if nothing selected)
  const handleRemoveColorMarker = () => {
    triggerHaptic(10);
    const el = richEditorRef.current;
    if (!el || isPreviewMode) {
      handleCleanCodeTags();
      return;
    }

    const range = getActiveRichRange();
    if (!range || range.collapsed) {
      handleCleanCodeTags();
      return;
    }

    // If selection is inside a single <mark>, unwrap the whole <mark> cleanly
    let ancestor: HTMLElement | null =
      range.commonAncestorContainer.nodeType === 1
        ? (range.commonAncestorContainer as HTMLElement)
        : range.commonAncestorContainer.parentElement;
    while (ancestor && ancestor !== el) {
      if (ancestor.tagName === 'MARK') {
        const parent = ancestor.parentNode;
        if (parent) {
          const first = ancestor.firstChild;
          const last = ancestor.lastChild;
          while (ancestor.firstChild) {
            parent.insertBefore(ancestor.firstChild, ancestor);
          }
          parent.removeChild(ancestor);
          if (first && last) {
            const nextRange = document.createRange();
            nextRange.setStartBefore(first);
            nextRange.setEndAfter(last);
            const sel = window.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(nextRange);
            savedRangeRef.current = nextRange.cloneRange();
          }
          syncMarkdownFromRichEditor();
          return;
        }
      }
      ancestor = ancestor.parentElement;
    }

    const frag = range.extractContents();
    unwrapMarksInFragment(frag);
    const wrapper = document.createDocumentFragment();
    wrapper.appendChild(frag);
    range.insertNode(wrapper);
    syncMarkdownFromRichEditor();
  };

  const hasLegacyHtmlTags = /<mark\b|<\/mark>|<[a-z]+ class=/i.test(content);

  // Copy result or insert calculation
  const handleCopyResult = (val: number, cur?: string) => {
    triggerHaptic();
    const str = formatMoney(val, cur);
    if (navigator.clipboard) {
      navigator.clipboard.writeText(str);
      setCopiedText(`Скопировано: ${str}`);
      setTimeout(() => setCopiedText(null), 1800);
    }
  };

  // Insert grand total into text
  const handleInsertGrandTotal = () => {
    triggerHaptic();
    let label = 'Итого:';
    if (mathSummary.hasIncomeExpenseSplit) {
      label = 'Остаток в итоге:';
    } else if (mathSummary.currency === 'шт.') {
      label = 'Итого количество:';
    } else if (mathSummary.currency) {
      label = 'Итого к оплате:';
    } else {
      label = 'Итого результат:';
    }
    const totalStr = `\n\n${label} ${formatMoney(mathSummary.grandTotal, mathSummary.currency)}`;
    setContent((prev) => prev + totalStr);
  };

  // Share note text across social media or system share
  const handleShare = () => {
    triggerHaptic();
    setIsSocialShareOpen(true);
  };

  // Paper styling class mapping
  const paperClass = {
    'dark-grid': 'notebook-grid-dark',
    grid: 'notebook-grid-warm',
    lines: 'notebook-lines',
    kraft: 'notebook-kraft',
    dots: 'notebook-dots',
    plain: 'notebook-plain',
  }[paperStyle] || 'notebook-grid-warm';

  const paperNames: Record<PaperStyleType, string> = {
    grid: 'В клетку (тетрадь)',
    lines: 'В линейку',
    kraft: 'Крафтовая бумага',
    dots: 'Точечная (Bullet)',
    plain: 'Чистый лист (слоновая кость)',
    'dark-grid': 'Ночная клетка',
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#faf7f2] dark:bg-[#141210] text-stone-900 dark:text-stone-100 flex flex-col safe-top safe-bottom transition-colors">
      {/* COMPACT & RESPONSIVE TOP ACTION HEADER (Never overflows on mobile) */}
      <div className="px-3 sm:px-4 py-2.5 bg-[#fcfaf7]/95 dark:bg-stone-900/95 backdrop-blur-xl border-b border-amber-900/10 dark:border-stone-800 flex items-center justify-between gap-1.5 shrink-0 z-20">
        {/* Back Button */}
        <button
          onClick={onClose}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 text-xs sm:text-sm font-semibold transition active:scale-95 cursor-pointer border border-stone-200 dark:border-stone-700 shrink-0"
          title="Вернуться к списку заметок"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="hidden xs:inline">Назад</span>
        </button>

        {/* Right Tools: Day/Night, Paper, Shopping, Pin, Share, Delete */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Day / Night mode toggle */}
          <ThemeToggle compact />

          {/* Paper Texture Switcher Dropdown */}
          <div className="relative">
            <button
              onClick={() => {
                triggerHaptic();
                setShowPaperMenu(!showPaperMenu);
              }}
              className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 text-xs font-medium transition cursor-pointer"
              title="Выбрать фактуру бумаги"
            >
              <Grid className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span className="hidden md:inline">{paperNames[paperStyle]}</span>
            </button>

            {showPaperMenu && (
              <div className="absolute right-0 top-full mt-1.5 w-52 bg-white dark:bg-stone-900 border border-amber-900/15 dark:border-stone-700 rounded-2xl shadow-xl p-1.5 z-30 animate-in fade-in zoom-in-95">
                <div className="text-[10px] uppercase font-bold text-stone-600 dark:text-stone-300 px-2 py-1 tracking-wider">
                  Фактура бумаги
                </div>
                {(['grid', 'lines', 'kraft', 'dots', 'plain'] as PaperStyleType[]).map((p) => (
                  <button
                    key={p}
                    onClick={() => {
                      triggerHaptic();
                      setPaperStyle(p);
                      setShowPaperMenu(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center justify-between transition cursor-pointer ${
                      paperStyle === p
                        ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 font-bold'
                        : 'hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    <span>{paperNames[p]}</span>
                    {paperStyle === p && <Check className="w-3.5 h-3.5 text-amber-600" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Shopping quick link if items exist */}
          {(category === 'shopping' || shoppingItems.length > 0) && (
            <button
              onClick={() => onOpenShopping({ ...note, content, title })}
              className="flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-xl bg-emerald-100/90 hover:bg-emerald-200 dark:bg-emerald-600/30 dark:hover:bg-emerald-600/40 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/40 text-xs font-bold transition active:scale-95 cursor-pointer shrink-0"
              title="Открыть корзину покупок"
            >
              <ShoppingCart className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
              <span>{shoppingItems.length}</span>
            </button>
          )}

          {/* Voice dictation button in top bar (Web Speech API) */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              if (!isSpeechSupported) {
                setCopiedText('Голосовой ввод не поддерживается браузером');
                setTimeout(() => setCopiedText(null), 2500);
                return;
              }
              toggleListening();
            }}
            className={`p-1.5 rounded-xl transition cursor-pointer shrink-0 flex items-center gap-1 ${
              isListening
                ? 'bg-rose-500 hover:bg-rose-600 text-white border border-rose-600 shadow-md animate-pulse'
                : 'bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700'
            }`}
            title={
              isListening
                ? 'Идет запись... Нажмите, чтобы остановить'
                : isSpeechSupported
                ? 'Диктовать заметку голосом (Web Speech API)'
                : 'Голосовой ввод не поддерживается в этом браузере'
            }
          >
            {isListening ? (
              <>
                <Mic className="w-4 h-4 animate-bounce text-white" />
                <span className="text-[11px] font-bold hidden sm:inline text-white">Запись...</span>
              </>
            ) : (
              <Mic className="w-4 h-4 text-rose-500 dark:text-rose-400" />
            )}
          </button>

          {/* Tag Management button in top bar */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              setIsTagManagerOpen(true);
            }}
            aria-label="Управление тегами заметки"
            className={`px-2 py-1.5 rounded-xl transition cursor-pointer shrink-0 flex items-center gap-1 border ${
              tags.length > 0
                ? 'bg-amber-100/90 hover:bg-amber-200/80 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-500/40'
                : 'bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700'
            }`}
            title="Управление тегами заметки"
          >
            <Tag className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
            {tags.length > 0 && (
              <span className="text-[11px] font-mono font-extrabold leading-none">
                {tags.length}
              </span>
            )}
          </button>

          {/* Pin note button */}
          <button
            onClick={() => {
              triggerHaptic();
              setIsPinned(!isPinned);
            }}
            className={`p-1.5 rounded-xl transition cursor-pointer shrink-0 ${
              isPinned
                ? 'bg-amber-400/25 text-amber-900 dark:text-amber-300 border border-amber-400/40'
                : 'bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-600 dark:text-stone-400 border border-stone-200 dark:border-stone-700'
            }`}
            title={isPinned ? 'Открепить' : 'Закрепить'}
          >
            <Pin className={`w-4 h-4 ${isPinned ? 'fill-amber-500 text-amber-700' : ''}`} />
          </button>

          {/* Share button */}
          <button
            onClick={handleShare}
            className="p-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 transition cursor-pointer shrink-0"
            title="Поделиться заметкой"
          >
            <Share2 className="w-4 h-4" />
          </button>

          {/* Delete button */}
          <button
            onClick={() => {
              triggerHaptic();
              if (window.confirm('Удалить эту страницу тетради?')) {
                onDelete(note.id);
                onClose();
              }
            }}
            className="p-1.5 rounded-xl bg-stone-100 hover:bg-rose-100 dark:bg-stone-800 dark:hover:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-stone-200 dark:border-stone-700 transition cursor-pointer shrink-0"
            title="Удалить страницу"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* UNIFIED SCROLLABLE BODY: Enables full-page vertical scrolling in Events & Notes */}
      <div className="flex-1 overflow-y-auto overscroll-y-contain flex flex-col min-h-0">

      {/* SIMPLIFIED 4-MODE SELECTOR & QUICK STATUS (Compact when keyboard is open or card is lifted) */}
      {shouldLiftCard ? (
        <div className="px-3 sm:px-4 py-1.5 bg-stone-50/90 dark:bg-stone-900/90 border-b border-amber-900/10 dark:border-stone-800 flex items-center justify-between gap-2 shrink-0 text-xs">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-900 dark:text-amber-300 font-bold text-[11px] shrink-0">
              {category === 'payment' || category === 'budget' || category === 'calculation' ? (
                <Wallet className="w-3 h-3 text-amber-600" />
              ) : category === 'shopping' ? (
                <ShoppingCart className="w-3 h-3 text-emerald-600" />
              ) : category === 'event' ? (
                <Calendar className="w-3 h-3 text-purple-600" />
              ) : (
                <FileText className="w-3 h-3 text-blue-600" />
              )}
              <span>
                {category === 'payment' || category === 'budget' || category === 'calculation'
                  ? 'Финансы'
                  : category === 'shopping'
                  ? 'Покупки'
                  : category === 'event'
                  ? 'Событие'
                  : 'Заметка'}
              </span>
            </span>
            {tags.slice(0, 3).map((t) => (
              <span
                key={t}
                className="text-[10px] font-mono text-stone-600 dark:text-stone-400 bg-stone-200/70 dark:bg-stone-800 px-1.5 py-0.5 rounded-md shrink-0"
              >
                {t.startsWith('#') ? t : `#${t}`}
              </span>
            ))}
            {tags.length > 3 && (
              <span className="text-[10px] text-stone-500 font-mono">+{tags.length - 3}</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setIsCardCollapsedManually(false)}
            className="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer shrink-0"
            title="Развернуть категории, теги и карточки"
          >
            Развернуть
          </button>
        </div>
      ) : (
        <div className="px-3 sm:px-4 py-2 bg-stone-50/90 dark:bg-stone-900/90 border-b border-amber-900/10 dark:border-stone-800 shrink-0">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" data-no-swipe="true">
          {[
            { id: 'note', label: 'Заметка', icon: FileText, activeClass: 'bg-blue-600 text-white', tip: 'Универсальная заметка: расчёты начинаются автоматически' },
            { id: 'payment', label: 'Финансы', icon: Wallet, activeClass: 'bg-amber-600 text-white', tip: 'Доходы, расходы, бюджет и финансовые расчёты' },
            { id: 'shopping', label: 'Покупки', icon: ShoppingCart, activeClass: 'bg-emerald-600 text-white', tip: 'Список товаров с отметками' },
            { id: 'event', label: 'Событие', icon: Calendar, activeClass: 'bg-purple-600 text-white', tip: 'Планы, встречи и будильник' },
          ].map((cat) => {
            const Icon = cat.icon;
            const isSelected =
              cat.id === 'payment'
                ? category === 'payment' || category === 'budget' || category === 'calculation'
                : cat.id === 'note'
                ? category === 'note' || category === 'general'
                : category === cat.id;
            const isSuggested = smartCategorySuggestion?.category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  triggerHaptic();
                  setCategory(cat.id as NoteCategory);
                }}
                className={`relative flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl text-xs font-bold transition active:scale-95 cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? `${cat.activeClass} shadow-xs`
                    : isSuggested
                    ? 'bg-amber-100/90 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200 ring-1 ring-amber-400/80 dark:ring-amber-600/70'
                    : 'bg-stone-200/80 dark:bg-stone-800/80 text-stone-700 dark:text-stone-300 hover:bg-stone-300/80 dark:hover:bg-stone-700'
                }`}
                title={cat.tip}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{cat.label}</span>
                {isSuggested && !isSelected && (
                  <Sparkles className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        {/* Specific controls if "События" is selected */}
        {category === 'event' && (
          <div className="mt-2 pt-2 border-t border-amber-900/10 dark:border-stone-800 space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 bg-white dark:bg-stone-950 px-2.5 py-1 rounded-xl border border-stone-200 dark:border-stone-800">
                <Calendar className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                <input
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="bg-transparent text-stone-900 dark:text-stone-100 text-xs focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1.5 bg-white dark:bg-stone-950 px-2.5 py-1 rounded-xl border border-stone-200 dark:border-stone-800">
                <Clock className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                <input
                  type="time"
                  value={eventTime}
                  onChange={(e) => setEventTime(e.target.value)}
                  className="bg-transparent text-stone-900 dark:text-stone-100 text-xs focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic();
                  setIsEventDone(!isEventDone);
                }}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-xl border text-xs font-bold transition cursor-pointer ${
                  isEventDone
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40'
                    : 'bg-white dark:bg-stone-950 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-800 hover:text-stone-900 dark:hover:text-stone-100'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>{isEventDone ? 'Завершено' : 'Отметить выполненным'}</span>
              </button>
            </div>

            {/* Event Category selector with vibrant visual color badges */}
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <span className="text-[11px] text-stone-500 dark:text-stone-400 font-semibold mr-1">
                Категория события:
              </span>
              {EVENT_CATEGORIES_LIST.map((cat) => {
                const isActive = (eventCategory || 'meeting') === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic();
                      setEventCategory(cat.id);
                    }}
                    className={`px-2.5 py-1 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center gap-1.5 ${
                      isActive
                        ? `${cat.badgeClass} ring-2 ring-purple-500/50 shadow-xs scale-102`
                        : 'bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-400 border-stone-200 dark:border-stone-800 hover:border-stone-300'
                    }`}
                  >
                    <span>{cat.icon}</span>
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* PUSH NOTIFICATIONS / REMINDER CONTROLS (for Event & Shopping notes) */}
        {(category === 'event' || category === 'shopping') && (
          <div className="mt-2.5 pt-2.5 border-t border-amber-900/10 dark:border-stone-800 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    triggerHaptic();
                    if (!reminderEnabled && notifPermission !== 'granted') {
                      const granted = await requestNotificationPermission();
                      setNotifPermission(granted ? 'granted' : 'denied');
                    }
                    setReminderEnabled(!reminderEnabled);
                  }}
                  className={`p-1.5 rounded-xl border transition cursor-pointer ${
                    reminderEnabled
                      ? category === 'event'
                        ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-300 dark:border-purple-600'
                        : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-600'
                      : 'bg-stone-100 dark:bg-stone-800 text-stone-400 border-stone-200 dark:border-stone-700'
                  }`}
                  title={reminderEnabled ? 'Выключить напоминание' : 'Включить напоминание'}
                >
                  {reminderEnabled ? (
                    <BellRing className="w-4 h-4 animate-bounce" />
                  ) : (
                    <Bell className="w-4 h-4" />
                  )}
                </button>

                <div>
                  <div className="flex items-center gap-1.5 font-bold text-stone-900 dark:text-white">
                    <span>Напоминание (Push-уведомление)</span>
                    {reminderEnabled && (
                      <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-mono">
                        Активно
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-stone-500 dark:text-stone-400 block">
                    {reminderEnabled
                      ? formatReminderDateTime(reminderDateTime) || 'Время не выбрано'
                      : category === 'event'
                      ? 'Получить пуш перед событием'
                      : 'Напомнить пойти за покупками'}
                  </span>
                </div>
              </div>

              {/* Toggle switch */}
              <button
                type="button"
                onClick={async () => {
                  triggerHaptic();
                  if (!reminderEnabled && notifPermission !== 'granted') {
                    const granted = await requestNotificationPermission();
                    setNotifPermission(granted ? 'granted' : 'denied');
                  }
                  setReminderEnabled(!reminderEnabled);
                }}
                className={`w-10 h-6 flex items-center rounded-full p-1 transition cursor-pointer ${
                  reminderEnabled
                    ? category === 'event'
                      ? 'bg-purple-600'
                      : 'bg-emerald-600'
                    : 'bg-stone-300 dark:bg-stone-700'
                }`}
              >
                <div
                  className={`bg-white w-4 h-4 rounded-full shadow-md transform transition duration-200 ${
                    reminderEnabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Expanded Reminder Configuration */}
            {reminderEnabled && (
              <div className="mt-2.5 pt-2 border-t border-dashed border-amber-900/15 dark:border-stone-800 space-y-2 animate-in fade-in">
                {/* Datetime picker */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 bg-white dark:bg-stone-950 px-2.5 py-1.5 rounded-xl border border-stone-200 dark:border-stone-800 flex-1 min-w-[200px]">
                    <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <input
                      type="datetime-local"
                      value={reminderDateTime}
                      onChange={(e) => setReminderDateTime(e.target.value)}
                      className="bg-transparent text-stone-900 dark:text-stone-100 text-xs focus:outline-none w-full"
                    />
                  </div>

                  {/* System Android or Browser permission button / test alarm */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {notifPermission !== 'granted' ? (
                      <button
                        type="button"
                        onClick={async () => {
                          const granted = await requestNotificationPermission();
                          setNotifPermission(granted ? 'granted' : 'denied');
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 font-bold text-[11px] transition shadow-xs cursor-pointer flex items-center gap-1 shrink-0"
                      >
                        <Bell className="w-3 h-3" />
                        <span>
                          {isAndroidNativeApp() ? 'Разрешить уведомления Android' : 'Разрешить уведомления'}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await sendTestNotification();
                          setTestNotifSent(true);
                          setTimeout(() => setTestNotifSent(false), 2500);
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 font-medium text-[11px] transition cursor-pointer flex items-center gap-1 shrink-0"
                        title="Проверить системный будильник и уведомление"
                      >
                        <Volume2 className="w-3 h-3 text-emerald-600" />
                        <span>
                          {testNotifSent
                            ? '✓ Сигнал отправлен!'
                            : isAndroidNativeApp()
                            ? 'Тест будильника Android'
                            : 'Тест звука & пуша'}
                        </span>
                      </button>
                    )}

                    {isAndroidNativeApp() && androidStatus && !androidStatus.batteryOptimizationIgnored && (
                      <button
                        type="button"
                        onClick={() => requestAndroidBatteryExemption()}
                        className="px-2.5 py-1.5 rounded-xl bg-purple-100 hover:bg-purple-200 dark:bg-purple-950/60 text-purple-900 dark:text-purple-200 border border-purple-300 dark:border-purple-700 font-bold text-[11px] transition cursor-pointer shrink-0"
                        title="Чтобы будильник звонил даже в спящем режиме и на заблокированном экране"
                      >
                        ⚡ Работа в фоне Android
                      </button>
                    )}
                  </div>
                </div>

                {/* Quick Reminder Preset Chips */}
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5" data-no-swipe="true">
                  <span className="text-[10px] text-stone-600 dark:text-stone-400 uppercase font-bold shrink-0">
                    Быстро:
                  </span>
                  {category === 'event' ? (
                    <>
                      {eventDate && eventTime && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic();
                            setReminderDateTime(`${eventDate}T${eventTime}`);
                          }}
                          className="px-2 py-0.8 rounded-lg bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-[11px] whitespace-nowrap cursor-pointer"
                        >
                          В момент события
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic();
                          let base = new Date();
                          if (eventDate && eventTime) {
                            base = new Date(`${eventDate}T${eventTime}`);
                          }
                          const target = new Date(base.getTime() - 15 * 60 * 1000);
                          setReminderDateTime(toDateTimeLocalString(target));
                        }}
                        className="px-2 py-0.8 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 text-[11px] whitespace-nowrap cursor-pointer"
                      >
                        За 15 мин
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic();
                          let base = new Date();
                          if (eventDate && eventTime) {
                            base = new Date(`${eventDate}T${eventTime}`);
                          }
                          const target = new Date(base.getTime() - 60 * 60 * 1000);
                          setReminderDateTime(toDateTimeLocalString(target));
                        }}
                        className="px-2 py-0.8 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 text-[11px] whitespace-nowrap cursor-pointer"
                      >
                        За 1 час
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic();
                          let base = new Date();
                          if (eventDate && eventTime) {
                            base = new Date(`${eventDate}T${eventTime}`);
                          }
                          const target = new Date(base.getTime() - 24 * 60 * 60 * 1000);
                          setReminderDateTime(toDateTimeLocalString(target));
                        }}
                        className="px-2 py-0.8 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 text-[11px] whitespace-nowrap cursor-pointer"
                      >
                        За 1 день
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic();
                          setReminderDateTime(toDateTimeLocalString(new Date(Date.now() + 30 * 60 * 1000)));
                        }}
                        className="px-2 py-0.8 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] whitespace-nowrap cursor-pointer"
                      >
                        +30 мин
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic();
                          setReminderDateTime(toDateTimeLocalString(new Date(Date.now() + 60 * 60 * 1000)));
                        }}
                        className="px-2 py-0.8 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] whitespace-nowrap cursor-pointer"
                      >
                        +1 час
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic();
                          const d = new Date();
                          d.setHours(19, 0, 0, 0);
                          if (d.getTime() < Date.now()) {
                            d.setDate(d.getDate() + 1);
                          }
                          setReminderDateTime(toDateTimeLocalString(d));
                        }}
                        className="px-2 py-0.8 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 text-[11px] whitespace-nowrap cursor-pointer"
                      >
                        Сегодня 19:00
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic();
                          const d = new Date();
                          d.setDate(d.getDate() + 1);
                          d.setHours(10, 0, 0, 0);
                          setReminderDateTime(toDateTimeLocalString(d));
                        }}
                        className="px-2 py-0.8 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 text-[11px] whitespace-nowrap cursor-pointer"
                      >
                        Завтра 10:00
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {/* Note Title Input with Clear High Contrast */}
      <div className={`px-3 sm:px-4 bg-white/80 dark:bg-stone-900/60 border-b border-amber-900/10 dark:border-stone-800 shrink-0 transition-all ${
        shouldLiftCard ? 'py-1 sm:py-1.5' : 'py-2 sm:py-2.5'
      }`}>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={
            category === 'payment' || category === 'budget' || category === 'calculation'
              ? 'Название бюджета или расчёта...'
              : category === 'event'
              ? 'Название события или встречи...'
              : category === 'shopping'
              ? 'Список покупок в тетрадке...'
              : 'Заголовок страницы (расчёты идут автоматически)...'
          }
          className={`w-full bg-transparent font-bold text-stone-900 dark:text-white placeholder-stone-500/70 dark:placeholder-stone-400 focus:outline-none font-mono ${
            shouldLiftCard ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
          }`}
        />
      </div>

      {/* NEW EMPTY NOTE TEMPLATE CHOOSER STRIP (Shopping template right at hand) */}
      {!content.trim() && !title.trim() && category === 'note' && !shouldLiftCard && (
        <div className="px-3 sm:px-4 py-2 bg-amber-50/60 dark:bg-stone-900/70 border-b border-amber-900/10 dark:border-stone-800 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
            <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 whitespace-nowrap shrink-0 mr-1">
              Шаблон:
            </span>
            <button
              type="button"
              onClick={() => handleApplyStarterTemplate('shopping')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-xs transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-200 ring-1 ring-white/80 shrink-0" />
              <span>Список покупок</span>
            </button>
            <button
              type="button"
              onClick={() => handleApplyStarterTemplate('todo')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow-xs transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-300 ring-1 ring-white/80 shrink-0" />
              <span>Список дел</span>
            </button>
            <button
              type="button"
              onClick={() => handleApplyStarterTemplate('payment')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-amber-100/70 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700 text-xs font-semibold transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Wallet className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Финансы</span>
            </button>
            <button
              type="button"
              onClick={() => handleApplyStarterTemplate('event')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-purple-100/60 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700 text-xs font-semibold transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Calendar className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
              <span>Событие</span>
            </button>
          </div>
        </div>
      )}

      {/* REAL-TIME SMART CATEGORY SUGGESTION BANNER */}
      {smartCategorySuggestion && (
        <div
          role="status"
          aria-live="polite"
          className={`px-3 sm:px-4 py-2 border-b flex items-center justify-between gap-2 shrink-0 transition-colors ${
            smartCategorySuggestion.category === 'payment'
              ? 'bg-amber-50/95 dark:bg-amber-950/30 border-amber-300/70 dark:border-amber-800/60'
              : smartCategorySuggestion.category === 'shopping'
              ? 'bg-emerald-50/95 dark:bg-emerald-950/30 border-emerald-300/70 dark:border-emerald-800/60'
              : 'bg-purple-50/95 dark:bg-purple-950/30 border-purple-300/70 dark:border-purple-800/60'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`p-1.5 rounded-xl shrink-0 ${
                smartCategorySuggestion.category === 'payment'
                  ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                  : smartCategorySuggestion.category === 'shopping'
                  ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                  : 'bg-purple-500/20 text-purple-800 dark:text-purple-300'
              }`}
            >
              {smartCategorySuggestion.category === 'payment' ? (
                <Wallet className="w-3.5 h-3.5" />
              ) : smartCategorySuggestion.category === 'shopping' ? (
                <ShoppingCart className="w-3.5 h-3.5" />
              ) : (
                <Calendar className="w-3.5 h-3.5" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Sparkles className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="text-xs font-extrabold text-stone-900 dark:text-white">
                  Умная подсказка: «{smartCategorySuggestion.label}»
                </span>
                {smartCategorySuggestion.category === 'event' &&
                  (smartCategorySuggestion.extractedEventDate ||
                    smartCategorySuggestion.extractedEventTime) && (
                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-purple-500/15 text-purple-800 dark:text-purple-200">
                      {[
                        smartCategorySuggestion.extractedEventDate
                          ?.split('-')
                          .reverse()
                          .slice(0, 2)
                          .join('.'),
                        smartCategorySuggestion.extractedEventTime,
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                    </span>
                  )}
              </div>
              <p className="text-[11px] text-stone-600 dark:text-stone-300 truncate">
                {smartCategorySuggestion.reason}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleApplySuggestedCategory}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-white shadow-xs transition active:scale-95 cursor-pointer ${
                smartCategorySuggestion.category === 'payment'
                  ? 'bg-amber-600 hover:bg-amber-500'
                  : smartCategorySuggestion.category === 'shopping'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-purple-600 hover:bg-purple-500'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>Применить</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(8);
                setDismissedSuggestedCategories((prev) =>
                  prev.includes(smartCategorySuggestion.category)
                    ? prev
                    : [...prev, smartCategorySuggestion.category]
                );
              }}
              aria-label="Скрыть подсказку категории"
              title="Скрыть подсказку"
              className="p-1.5 rounded-xl text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100 hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* AI AUTO-TAGGING & ORGANIZATION BAR */}
      {!shouldLiftCard && (
      <div className="px-4 py-2 bg-stone-50/90 dark:bg-stone-900/50 border-b border-amber-900/10 dark:border-stone-800 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 text-stone-500 dark:text-stone-400 font-semibold text-[11px] mr-0.5">
            <Tag className="w-3 h-3 text-amber-600 dark:text-amber-400" />
            <span>Теги:</span>
          </div>

          {/* Existing tags */}
          {tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100/90 dark:bg-stone-800 text-stone-800 dark:text-stone-200 border border-amber-300/80 dark:border-stone-700 font-mono text-[11px] font-bold"
            >
              <span>{tag}</span>
              <button
                type="button"
                onClick={() => handleRemoveTag(tag)}
                className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-100 cursor-pointer p-0.5"
                title="Удалить тег"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}

          {/* Quick Add Custom Tag Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (tagInput.trim()) {
                handleAddTag(tagInput);
              }
            }}
            className="inline-flex items-center"
          >
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="+ свой #тег..."
              className="w-24 px-2 py-0.5 rounded-lg bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 text-stone-900 dark:text-stone-100 text-[11px] font-mono focus:outline-none focus:border-amber-500 focus:w-32 transition-all placeholder-stone-400"
            />
          </form>

          {/* AI Generate Tags Button */}
          <button
            type="button"
            onClick={handleTriggerAiTagging}
            disabled={isLoadingAiTags}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 active:bg-amber-500/35 text-amber-900 dark:text-amber-300 border border-amber-400/40 text-[11px] font-bold transition active:scale-95 cursor-pointer disabled:opacity-50 ml-auto"
            title="Автоматически подобрать теги по смыслу заметки с помощью AI"
          >
            <Sparkles
              className={`w-3 h-3 text-amber-600 dark:text-amber-400 ${
                isLoadingAiTags ? 'animate-spin' : ''
              }`}
            />
            <span>{isLoadingAiTags ? 'Анализ AI...' : 'AI авто-теги'}</span>
          </button>
        </div>

        {/* AI Suggestions Row */}
        {suggestedTags.length > 0 && (
          <div className="mt-2 pt-1.5 border-t border-stone-200/60 dark:border-stone-800/60 flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] uppercase font-bold text-stone-500 dark:text-stone-400 tracking-wider flex items-center gap-1">
              <Sparkles className="w-2.5 h-2.5 text-amber-500" />
              <span>{isAiSource ? 'AI предлагает:' : 'Рекомендации:'}</span>
            </span>
            {suggestedTags.map((sug) => (
              <button
                key={sug}
                type="button"
                onClick={() => handleAddTag(sug)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-800 font-mono text-[11px] font-bold transition active:scale-95 cursor-pointer"
                title={`Добавить тег ${sug}`}
              >
                <span>+</span>
                <span>{sug}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                suggestedTags.forEach((s) => {
                  if (!tags.includes(s)) {
                    setTags((prev) => [...prev, s]);
                  }
                });
                setSuggestedTags([]);
              }}
              className="text-[10px] text-amber-700 dark:text-amber-400 hover:underline font-bold ml-1 cursor-pointer"
            >
              Добавить все
            </button>
          </div>
        )}
      </div>
      )}

      {/* FINANCIAL BREAKDOWN PANEL: ПРИБЫЛЬ vs РАСХОДЫ vs ОСТАТОК (Показывается автоматически при наличии доходов и расходов) */}
      {autoCalculate && mathSummary.hasIncomeExpenseSplit && (
        shouldLiftCard ? (
          /* COMPACT LIFTED STRIP: Gives maximum vertical space to notebook */
          <div className="mx-2.5 sm:mx-3 mt-1.5 px-3 py-1.5 bg-white/95 dark:bg-stone-900/90 border border-amber-900/15 dark:border-stone-800 rounded-xl shadow-2xs flex items-center justify-between gap-1.5 text-xs shrink-0 transition-all">
            <button
              type="button"
              onClick={() => setIsCardCollapsedManually(false)}
              className="flex items-center gap-1.5 font-mono text-[11px] sm:text-xs truncate text-left cursor-pointer hover:opacity-80 flex-1 min-w-0"
              title="Развернуть карточки баланса"
            >
              <Wallet className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="text-emerald-700 dark:text-emerald-400 font-bold whitespace-nowrap">
                +{formatMoney(mathSummary.totalIncome, mathSummary.currency)}
              </span>
              <span className="text-stone-400 select-none">/</span>
              <span className="text-rose-600 dark:text-rose-400 font-bold whitespace-nowrap">
                −{formatMoney(mathSummary.totalExpenses, mathSummary.currency)}
              </span>
              <span className="text-stone-400 select-none">=</span>
              <span className={`font-extrabold whitespace-nowrap ${
                mathSummary.netBalance >= 0 ? 'text-emerald-800 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-400'
              }`}>
                {formatMoney(mathSummary.netBalance, mathSummary.currency)}
              </span>
              {mathSummary.totalIncome > 0 && (
                <span className="text-[10px] text-emerald-800 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.2 rounded-md border border-emerald-200 dark:border-emerald-800/60 ml-0.5 whitespace-nowrap hidden xs:inline">
                  {mathSummary.savingsRatePercent}%
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsCardCollapsedManually(false)}
              className="p-1 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-600 dark:text-stone-300 cursor-pointer shrink-0 flex items-center gap-1 text-[11px] font-semibold transition active:scale-95"
              title="Развернуть карточки баланса"
            >
              <span className="hidden xs:inline">Развернуть</span>
              <ChevronDown className="w-3.5 h-3.5 text-amber-600" />
            </button>
          </div>
        ) : (
          /* FULL 3-BOX FINANCIAL BREAKDOWN CARD */
          <div className="mx-3 sm:mx-4 mt-2 bg-white/95 dark:bg-stone-900/90 border border-amber-900/15 dark:border-stone-800 rounded-2xl p-3 shadow-xs shrink-0 transition-all">
            <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-amber-900/10 dark:border-stone-800">
              <span className="text-xs font-bold text-stone-800 dark:text-stone-200 flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Баланс: Прибыль минус Расходы</span>
              </span>

              <div className="flex items-center gap-1.5">
                {mathSummary.totalIncome > 0 && (
                  <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800/60">
                    Норма сбережений: {mathSummary.savingsRatePercent}%
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setIsCardCollapsedManually(true)}
                  className="flex items-center gap-0.5 px-2 py-0.8 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 text-stone-600 dark:text-stone-300 text-[11px] font-medium cursor-pointer transition active:scale-95 border border-stone-200 dark:border-stone-700"
                  title="Свернуть карточку вверх для просторного поля ввода"
                >
                  <ChevronUp className="w-3.5 h-3.5 text-amber-600" />
                  <span className="hidden xs:inline">Свернуть</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 font-mono text-center">
              {/* Income */}
              <div className="p-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/40">
                <span className="text-[10px] text-emerald-800 dark:text-emerald-400 block font-semibold">
                  🟢 Прибыль (доходы)
                </span>
                <span className="text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-300">
                  +{formatMoney(mathSummary.totalIncome, mathSummary.currency)}
                </span>
              </div>

              {/* Expenses */}
              <div className="p-2 rounded-xl bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/40">
                <span className="text-[10px] text-rose-800 dark:text-rose-400 block font-semibold">
                  🔴 Расходы (траты)
                </span>
                <span className="text-xs sm:text-sm font-bold text-rose-900 dark:text-rose-300">
                  −{formatMoney(mathSummary.totalExpenses, mathSummary.currency)}
                </span>
              </div>

              {/* Net Remaining Balance */}
              <div className="p-2 rounded-xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/40">
                <span className="text-[10px] text-amber-900 dark:text-amber-300 block font-semibold">
                  💰 Остаток (итог)
                </span>
                <span className={`text-xs sm:text-sm font-extrabold ${
                  mathSummary.netBalance >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                }`}>
                  {formatMoney(mathSummary.netBalance, mathSummary.currency)}
                </span>
              </div>
            </div>
          </div>
        )
      )}

      {/* TEXT FORMATTING TOOLBAR (Bold, Italic, Underline, Color Markers, Cleaner & Preview Mode) */}
      <div
        data-no-swipe="true"
        className="px-3 sm:px-4 py-1.5 bg-stone-50/90 dark:bg-stone-900/90 border-b border-amber-900/10 dark:border-stone-800 flex items-center justify-between gap-1.5 overflow-x-auto scrollbar-none shrink-0 text-xs"
      >
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px] uppercase font-bold text-stone-500 dark:text-stone-400 mr-1 flex items-center gap-1">
            <Highlighter className="w-3 h-3 text-amber-500" />
            <span className="hidden sm:inline">Стиль:</span>
          </span>

          {/* Bold Button */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyInlineStyle('strong')}
            className="p-1 sm:px-2 sm:py-1 rounded-lg bg-white dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-900 dark:text-white border border-stone-200 dark:border-stone-700 font-bold text-xs transition active:scale-95 cursor-pointer shadow-2xs"
            title="Сделать жирным"
          >
            <Bold className="w-3.5 h-3.5" />
          </button>

          {/* Italic Button */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyInlineStyle('em')}
            className="p-1 sm:px-2 sm:py-1 rounded-lg bg-white dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-900 dark:text-white border border-stone-200 dark:border-stone-700 font-serif italic text-xs transition active:scale-95 cursor-pointer shadow-2xs"
            title="Сделать курсивом"
          >
            <Italic className="w-3.5 h-3.5" />
          </button>

          {/* Underline Button */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyInlineStyle('u')}
            className="p-1 sm:px-2 sm:py-1 rounded-lg bg-white dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-900 dark:text-white border border-stone-200 dark:border-stone-700 underline text-xs transition active:scale-95 cursor-pointer shadow-2xs"
            title="Подчеркнуть текст"
          >
            <Underline className="w-3.5 h-3.5" />
          </button>

          {/* Clean Color Highlighters (Changes ONLY word color directly — no ==pink: syntax text) */}
          <div className="flex items-center gap-1 ml-1 pl-1.5 border-l border-stone-200 dark:border-stone-700">
            {/* Yellow Marker */}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyColorMarker('yellow')}
              className="w-5 h-5 rounded-full bg-yellow-300 hover:scale-110 active:scale-95 border border-yellow-500/50 transition cursor-pointer shadow-2xs"
              title="Выделить жёлтым"
            />

            {/* Green Marker */}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyColorMarker('green')}
              className="w-5 h-5 rounded-full bg-emerald-400 hover:scale-110 active:scale-95 border border-emerald-600/50 transition cursor-pointer shadow-2xs"
              title="Выделить зелёным"
            />

            {/* Pink Marker */}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyColorMarker('pink')}
              className="w-5 h-5 rounded-full bg-pink-400 hover:scale-110 active:scale-95 border border-pink-600/50 transition cursor-pointer shadow-2xs"
              title="Выделить розовым"
            />

            {/* Blue Marker */}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyColorMarker('blue')}
              className="w-5 h-5 rounded-full bg-sky-400 hover:scale-110 active:scale-95 border border-sky-600/50 transition cursor-pointer shadow-2xs"
              title="Выделить голубым"
            />

            {/* Orange Marker */}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyColorMarker('orange')}
              className="w-5 h-5 rounded-full bg-orange-400 hover:scale-110 active:scale-95 border border-orange-600/50 transition cursor-pointer shadow-2xs"
              title="Выделить оранжевым"
            />

            {/* Purple Marker */}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyColorMarker('purple')}
              className="w-5 h-5 rounded-full bg-purple-400 hover:scale-110 active:scale-95 border border-purple-600/50 transition cursor-pointer shadow-2xs"
              title="Выделить сиреневым"
            />

            {/* Eraser / Remove Color Marker */}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleRemoveColorMarker}
              className="p-1 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-700 transition cursor-pointer shadow-2xs ml-0.5"
              title="Снять выделение цвета с текста"
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>

            {/* Clean HTML code tags button */}
            {hasLegacyHtmlTags && (
              <button
                type="button"
                onClick={handleCleanCodeTags}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 text-[10px] font-bold transition active:scale-95 cursor-pointer shadow-2xs ml-0.5 animate-pulse"
                title="Очистить устаревшие теги разметки (<mark>)"
              >
                <Wand2 className="w-3 h-3 text-amber-700 dark:text-amber-300" />
                <span className="hidden xs:inline">Очистить теги</span>
              </button>
            )}
          </div>

          {/* Font Size Stepper (Управление размером шрифта) */}
          <div className="flex items-center gap-0.5 ml-1 pl-1.5 border-l border-stone-200 dark:border-stone-700">
            <div className="flex items-center bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg px-1 py-0.5 shadow-2xs">
              <button
                type="button"
                onClick={() => handleFontSizeChange(-1)}
                disabled={fontPresetIndex === 0}
                className="px-1 py-0.5 rounded hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 disabled:opacity-30 cursor-pointer text-xs font-bold transition"
                title="Уменьшить шрифт"
              >
                A-
              </button>
              <span
                className="text-[11px] font-mono font-bold px-1.5 text-amber-700 dark:text-amber-400 select-none whitespace-nowrap cursor-default"
                title={`Размер шрифта: ${currentFont.size}px (${currentFont.label})`}
              >
                {currentFont.size}px
              </span>
              <button
                type="button"
                onClick={() => handleFontSizeChange(1)}
                disabled={fontPresetIndex === FONT_PRESETS.length - 1}
                className="px-1 py-0.5 rounded hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 disabled:opacity-30 cursor-pointer text-xs font-bold transition"
                title="Увеличить шрифт"
              >
                A+
              </button>
            </div>
          </div>

          {/* Quick Add Checklist Item (+ green circle row: Товар for shopping, Дело for notes/events) */}
          <div className="flex items-center gap-1.5 ml-1 pl-1.5 border-l border-stone-200 dark:border-stone-700">
            <button
              type="button"
              onClick={handleAddChecklistItem}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-700/70 text-[11px] font-bold transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
              title={
                isShoppingChecklist
                  ? 'Добавить пункт списка покупок с зелёной кнопкой-кружком'
                  : 'Добавить дело с зелёной кнопкой-кружком'
              }
            >
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
              <span>{isShoppingChecklist ? '+ Товар' : '+ Дело'}</span>
            </button>
            {totalChecklistCount > 0 && (
              <span
                className="text-[11px] font-mono font-semibold text-stone-600 dark:text-stone-400 whitespace-nowrap tabular-nums"
                title={
                  isShoppingChecklist
                    ? `Куплено ${completedChecklistCount} из ${totalChecklistCount}`
                    : `Выполнено ${completedChecklistCount} из ${totalChecklistCount}`
                }
              >
                {completedChecklistCount}/{totalChecklistCount}
              </span>
            )}
          </div>
        </div>

        {/* Right Tools: OCR Scanner, Speech Hub & Mode Switcher */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Hidden Image Inputs for OCR (Camera & File upload) */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleImageFileSelected}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handleImageFileSelected}
          />

          {/* OCR Scan Button */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                setShowOcrMenu(!showOcrMenu);
              }}
              disabled={isOcrProcessing}
              className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-xl text-xs font-semibold transition active:scale-95 border cursor-pointer shrink-0 ${
                isOcrProcessing
                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 animate-pulse'
                  : 'bg-white hover:bg-stone-100 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700'
              }`}
              title="Распознать список дел, покупок или расходов с фото, скриншота или чека"
            >
              {isOcrProcessing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />
              ) : (
                <Camera className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              )}
              <span className="hidden xs:inline">{isOcrProcessing ? 'Скан...' : 'Скан фото'}</span>
            </button>

            {showOcrMenu && (
              <div className="absolute right-0 top-full mt-1.5 w-56 bg-white dark:bg-stone-900 border border-amber-900/15 dark:border-stone-700 rounded-2xl shadow-xl p-1.5 z-30 animate-in fade-in zoom-in-95">
                <div className="text-[10px] uppercase font-bold text-stone-500 dark:text-stone-400 px-2 py-1 tracking-wider">
                  Распознать с изображения
                </div>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    setShowOcrMenu(false);
                    cameraInputRef.current?.click();
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-2 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-800 dark:text-stone-200 cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-amber-600" />
                  <span>Сделать фото (камера)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    setShowOcrMenu(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-2 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-800 dark:text-stone-200 cursor-pointer"
                >
                  <ImageIcon className="w-4 h-4 text-emerald-600" />
                  <span>Выбрать скриншот / файл</span>
                </button>
              </div>
            )}
          </div>

          {/* Dedicated Voice Transcription Hub Button */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              setShowVoiceModal(true);
            }}
            className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-xl text-xs font-semibold bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 transition active:scale-95 cursor-pointer shrink-0 shadow-2xs"
            title="Открыть расшифровку голосовой заметки с таймкодами и историей речи"
          >
            <FileAudio className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
            <span className="hidden xs:inline">Расшифровка</span>
          </button>

          {/* Voice Dictation Inline Button */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              if (!isSpeechSupported) {
                setCopiedText('Голосовой ввод не поддерживается');
                setTimeout(() => setCopiedText(null), 2500);
                return;
              }
              toggleListening();
            }}
            className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-xl text-xs font-semibold transition active:scale-95 border cursor-pointer shrink-0 ${
              isListening
                ? 'bg-rose-500 hover:bg-rose-600 text-white border-rose-600 animate-pulse shadow-xs'
                : 'bg-white hover:bg-rose-50/80 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700'
            }`}
            title={isListening ? 'Остановить запись голоса' : 'Диктовать заметку голосом'}
          >
            <Mic className={`w-3.5 h-3.5 ${isListening ? 'animate-bounce text-white' : 'text-rose-500'}`} />
            <span>{isListening ? 'Слушаю...' : 'Диктовка'}</span>
          </button>

          {/* Mode Switcher: Edit or Preview */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              setIsPreviewMode(!isPreviewMode);
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold transition active:scale-95 border cursor-pointer shrink-0 ${
              isPreviewMode
                ? 'bg-amber-600 text-white border-amber-500 shadow-xs'
                : 'bg-white hover:bg-stone-100 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700'
            }`}
            title={isPreviewMode ? 'Переключиться в режим ввода текста' : 'Посмотреть красивое форматирование и маркеры'}
          >
            {isPreviewMode ? <Edit3 className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{isPreviewMode ? 'Редактировать' : 'Красивый вид'}</span>
          </button>
        </div>
      </div>

      {/* ACTIVE VOICE DICTATION DOCKED BANNER (Web Speech API) */}
      {isListening && (
        <div className="mx-2.5 sm:mx-3 mt-1.5 p-2 sm:p-2.5 rounded-2xl bg-rose-50/95 dark:bg-rose-950/60 border-2 border-rose-400 dark:border-rose-600 shadow-md animate-in fade-in shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="relative flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-rose-500"></span>
              </span>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-rose-800 dark:text-rose-200">
                  🎙️ Диктовка голосом
                </span>
                <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-rose-200/80 dark:bg-rose-900/80 text-rose-900 dark:text-rose-100 font-mono font-bold">
                  REC
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Smart punctuation toggle */}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setUseSmartPunctuation(!useSmartPunctuation);
                }}
                className={`text-[10px] px-2 py-0.5 rounded-lg border transition font-medium cursor-pointer ${
                  useSmartPunctuation
                    ? 'bg-rose-100 dark:bg-rose-900/80 border-rose-300 dark:border-rose-600 text-rose-800 dark:text-rose-200'
                    : 'bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-500'
                }`}
                title="Автоматически заменять слова 'точка', 'запятая', 'новая строка' на знаки препинания"
              >
                Пунктуация: {useSmartPunctuation ? 'ВКЛ' : 'ВЫКЛ'}
              </button>

              {/* New Voice Note quick action */}
              {onCreateVoiceNote && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    stopListening();
                    onCreateVoiceNote('', '', true);
                  }}
                  className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-xl bg-white dark:bg-stone-800 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-200 border border-rose-300 dark:border-rose-700 font-bold text-[11px] transition cursor-pointer"
                  title="Создать новую чистую заметку и сразу начать диктовку"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Новая диктовкой</span>
                </button>
              )}

              {/* Stop button */}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  stopListening();
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-xs transition active:scale-95 cursor-pointer"
                title="Остановить запись голоса"
              >
                <Square className="w-3 h-3 fill-white" />
                <span>Завершить</span>
              </button>
            </div>
          </div>

          {/* Real-time recognized speech preview */}
          <div className="mt-1.5 px-2.5 py-1.5 rounded-xl bg-white/95 dark:bg-stone-900/90 border border-rose-200 dark:border-rose-800/60 text-xs font-mono min-h-[32px] flex items-center">
            {interimTranscript ? (
              <span className="text-stone-900 dark:text-stone-100 italic">
                «{interimTranscript}»
              </span>
            ) : (
              <span className="text-stone-400 dark:text-stone-500">
                Говорите в микрофон, текст печатается прямо в тетрадь...
              </span>
            )}
          </div>

          {/* Quick Voice Punctuation & Snippets Chips */}
          <div className="mt-1.5 flex items-center gap-1 overflow-x-auto scrollbar-none pb-0.5 text-[11px]">
            <span className="text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase shrink-0 mr-0.5">
              Вставить:
            </span>
            <button
              type="button"
              onClick={() => insertTextAtCursor('\n')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-stone-800 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700 font-mono cursor-pointer shrink-0"
            >
              ↵ Новая строка
            </button>
            <button
              type="button"
              onClick={() => insertTextAtCursor(', ')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-stone-800 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700 font-mono cursor-pointer shrink-0"
            >
              , Запятая
            </button>
            <button
              type="button"
              onClick={() => insertTextAtCursor('. ')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-stone-800 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700 font-mono cursor-pointer shrink-0"
            >
              . Точка
            </button>
            <button
              type="button"
              onClick={() => insertTextAtCursor('? ')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-stone-800 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700 font-mono cursor-pointer shrink-0"
            >
              ? Вопрос
            </button>
            <button
              type="button"
              onClick={() => insertTextAtCursor(': ')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-stone-800 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700 font-mono cursor-pointer shrink-0"
            >
              : Двоеточие
            </button>
            <button
              type="button"
              onClick={() => insertTextAtCursor(' — ')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-stone-800 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700 font-mono cursor-pointer shrink-0"
            >
              — Тире
            </button>
            <button
              type="button"
              onClick={() => insertTextAtCursor(' руб')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-stone-800 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700 font-mono cursor-pointer shrink-0"
            >
              ₽ руб
            </button>
          </div>
        </div>
      )}

      {/* Voice Error Banner */}
      {speechError && (
        <div className="mx-2.5 sm:mx-3 mt-1.5 p-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs flex items-center justify-between gap-2 shadow-xs shrink-0">
          <div className="flex items-center gap-1.5">
            <MicOff className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{speechError}</span>
          </div>
          <button
            type="button"
            onClick={clearSpeechError}
            className="p-1 rounded-lg hover:bg-amber-200/60 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Global auto-calculation is now managed centrally via App Settings / Control Panel */}

      {/* НАСТОЯЩИЙ ЛИСТ БУМАГИ С ПОЛЯМИ, ПЕРФОРАЦИЕЙ И СПИРАЛЬЮ */}
      <div className="flex-1 min-h-[380px] sm:min-h-[460px] flex overflow-hidden relative m-2.5 sm:m-3 rounded-2xl border border-amber-900/15 dark:border-stone-700/80 notebook-paper-shadow page-dog-ear">
        {/* Notebook Spiral Left Border (Реалистичные кольца тетради) */}
        <div className="w-3.5 sm:w-4 bg-gradient-to-r from-amber-100 via-amber-200 to-amber-100 dark:from-stone-900 dark:via-stone-800 dark:to-stone-900 border-r border-amber-300/60 dark:border-stone-700/80 flex flex-col justify-around py-3 shrink-0 select-none">
          {[...Array(14)].map((_, i) => (
            <div
              key={i}
              className="w-2 sm:w-2.5 h-1 sm:h-1.5 bg-amber-500/70 dark:bg-stone-400/80 rounded-full mx-auto shadow-inner border border-amber-700/50 dark:border-stone-600"
            />
          ))}
        </div>

        {/* Unified Single-Scroll Notebook Sheet Body: Column 1 + Column 2 scroll as ONE locked layer */}
        <div
          style={{ '--notebook-line-height': `${currentFont.lineHeight}px` } as React.CSSProperties}
          className={`flex-1 min-w-0 relative overflow-hidden ${paperClass} text-stone-900 dark:text-stone-100`}
        >
          <div
            ref={sheetScrollRef}
            className="absolute inset-0 overflow-y-auto overflow-x-hidden overscroll-y-contain"
          >
            <div
              className={`min-h-full flex items-stretch relative p-0 gap-1 ${paperClass} notebook-margin-red`}
            >
              {/* Column 1: Main Textarea + Live Highlight Backdrop + Left-Margin Green/Red Circle Buttons */}
              <div
                ref={editorColumnRef}
                className="flex-1 min-w-0 relative pl-16 pr-2 sm:pr-3"
              >
                {/* Interactive Green/Red Circle Buttons in the Red-Margin Gutter (0..56px) */}
                {hasChecklistLines && (
                  <div
                    style={{ paddingTop: '14px' }}
                    className="absolute top-0 left-0 w-[56px] z-20 flex flex-col select-none pointer-events-none"
                  >
                    {rawLines.map((_, idx) => {
                      const rowHeight = lineHeights[idx] ?? currentFont.lineHeight;
                      const itemMeta = checklistLinesMeta[idx];
                      return (
                        <div
                          key={idx}
                          style={{ height: `${rowHeight}px` }}
                          className="flex items-start justify-center"
                        >
                          {itemMeta ? (
                            <div
                              style={{ height: `${currentFont.lineHeight}px` }}
                              className="w-full flex items-center justify-center"
                            >
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => handleToggleChecklistLine(idx)}
                                aria-label={
                                  isShoppingChecklist
                                    ? itemMeta.isCompleted
                                      ? 'Куплено — вернуть в список покупок'
                                      : 'Отметить товар как купленный'
                                    : itemMeta.isCompleted
                                    ? 'Выполнено — вернуть в список дел'
                                    : 'Отметить дело как выполненное'
                                }
                                title={
                                  isShoppingChecklist
                                    ? itemMeta.isCompleted
                                      ? 'Куплено (красный) — нажмите, чтобы вернуть'
                                      : 'Не куплено (зелёный) — нажмите, когда купите'
                                    : itemMeta.isCompleted
                                    ? 'Выполнено (красный) — нажмите, чтобы вернуть'
                                    : 'Не выполнено (зелёный) — нажмите, когда сделаете'
                                }
                                className={`pointer-events-auto w-7 h-7 sm:w-[26px] sm:h-[26px] rounded-full flex items-center justify-center transition-all duration-150 active:scale-90 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 ${
                                  itemMeta.isCompleted
                                    ? 'bg-rose-500 hover:bg-rose-600 border-2 border-rose-200 dark:border-rose-300/70 text-white shadow-sm focus-visible:ring-rose-500'
                                    : 'bg-emerald-500 hover:bg-emerald-600 border-2 border-emerald-200 dark:border-emerald-300/70 text-white shadow-sm focus-visible:ring-emerald-500'
                                }`}
                              >
                                {itemMeta.isCompleted ? (
                                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                                ) : (
                                  <span className="w-2 h-2 rounded-full bg-white/85" />
                                )}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}

                {isPreviewMode ? (
                  <div
                    ref={previewRef}
                    className="w-full font-mono font-medium selectable-text text-stone-900 dark:text-stone-100 pt-[14px] pb-36 whitespace-pre-wrap"
                    style={{
                      lineHeight: `${currentFont.lineHeight}px`,
                      fontSize: `${currentFont.size}px`,
                      wordBreak: 'normal',
                      overflowWrap: 'break-word',
                    }}
                  >
                    {rawLines.map((line, idx) => {
                      const html = renderPreviewLineHtml(line);
                      return (
                        <div
                          key={idx}
                          style={{
                            minHeight: `${currentFont.lineHeight}px`,
                            lineHeight: `${currentFont.lineHeight}px`,
                          }}
                          className="break-words"
                          dangerouslySetInnerHTML={{ __html: html }}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <div
                    ref={richEditorRef}
                    contentEditable
                    suppressContentEditableWarning
                    role="textbox"
                    aria-multiline="true"
                    data-empty={content.length === 0 ? 'true' : 'false'}
                    data-placeholder={
                      category === 'payment'
                        ? `Учет финансов в тетрадке:\n=== Доходы ===\n+ Зарплата: 95 000 руб\n+ Премия: 15 000\n\n=== Расходы ===\n- Аренда: 35 000 руб\n- Продукты: 18 500\n- Коммуналка: 4 500\n\nОстаток в итоге:`
                        : category === 'shopping'
                        ? `Список продуктов в тетрадке:\nМолоко 3.2% 2 л\nСыр 400 г\nХлеб 1 шт`
                        : category === 'event'
                        ? `План события в тетради:\n14:00 — Встреча с коллегами\nКофе-брейк: 450 * 4\nПодготовить отчет и слайды`
                        : `Заметки в тетрадке и быстрый расчет:\nАренда: 35000 руб\nСвет + вода: 2400 + 1350\nОбед: 450 * 2\nИтого к оплате:`
                    }
                    onFocus={() => setIsTextareaFocused(true)}
                    onBlur={() => setIsTextareaFocused(false)}
                    onInput={() => syncMarkdownFromRichEditor()}
                    onKeyDown={handleRichKeyDown}
                    onPaste={handleRichPaste}
                    style={{
                      lineHeight: `${currentFont.lineHeight}px`,
                      fontSize: `${currentFont.size}px`,
                      paddingTop: '14px',
                      paddingBottom: '144px',
                      minHeight: `${Math.max(sheetViewportHeight, 320)}px`,
                    }}
                    className="rich-editor w-full bg-transparent font-mono selectable-text text-stone-900 dark:text-stone-100 font-medium m-0 border-0 caret-amber-600 dark:caret-amber-400"
                  />
                )}
              </div>

              {/* Column 2: Live Math Results Margin — exact per-line heights in the SAME scroll layer */}
              {mathSummary.totalCalculatedLines > 0 && (
                <div
                  ref={calcColumnRef}
                  style={{ paddingTop: '14px' }}
                  className="w-28 sm:w-36 pl-1.5 pr-1.5 border-l border-amber-900/15 dark:border-stone-700/60 flex flex-col font-mono text-xs select-none shrink-0 pb-36"
                >
                  <div className="space-y-0">
                    {mathSummary.lines.map((line, idx) => {
                      const rowHeight = lineHeights[idx] ?? currentFont.lineHeight;
                      return (
                        <div
                          key={idx}
                          style={{
                            height: `${rowHeight}px`,
                          }}
                          className="flex items-start justify-end"
                        >
                          <div
                            style={{
                              height: `${currentFont.lineHeight}px`,
                              lineHeight: `${currentFont.lineHeight}px`,
                            }}
                            className="w-full flex items-center justify-end"
                          >
                            {line.result !== null ? (
                              <button
                                onClick={() => handleCopyResult(line.result!, line.currency)}
                                className={`group/res flex items-center gap-1 px-1.5 py-0.5 rounded-md border font-bold text-[11px] sm:text-xs leading-none whitespace-nowrap max-w-full transition active:scale-95 shadow-2xs cursor-pointer ${
                                  line.isTotalLine
                                    ? 'bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-950 dark:bg-amber-600/40 dark:text-amber-200'
                                    : line.type === 'income'
                                    ? 'bg-emerald-100 hover:bg-emerald-200 border-emerald-400 text-emerald-950 dark:bg-emerald-900/50 dark:text-emerald-200'
                                    : line.type === 'expense'
                                    ? 'bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-950 dark:bg-rose-950/60 dark:text-rose-200'
                                    : 'bg-teal-50 hover:bg-teal-100 border-teal-300 text-teal-950 dark:bg-teal-950/50 dark:text-teal-200'
                                }`}
                                title={
                                  line.isTotalLine
                                    ? 'Итоговая строка'
                                    : line.type === 'income'
                                    ? 'Прибыль'
                                    : line.type === 'expense'
                                    ? 'Расход'
                                    : 'Результат расчета'
                                }
                              >
                                <span className="truncate">
                                  {line.isTotalLine
                                    ? `= ${formatMoney(line.result, line.currency)}`
                                    : line.type === 'income'
                                    ? `+${formatMoney(line.result, line.currency)}`
                                    : line.type === 'expense'
                                    ? `−${formatMoney(line.result, line.currency)}`
                                    : `= ${formatMoney(line.result, line.currency)}`}
                                </span>
                                <Copy className="hidden sm:inline-block w-2.5 h-2.5 opacity-0 group-hover/res:opacity-100 transition shrink-0" />
                              </button>
                            ) : (
                              <span className="text-stone-400 dark:text-stone-600 text-[10px] select-none">—</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Close Unified Scrollable Body */}
      </div>

      {/* Copied toast notification */}
      {copiedText && (
        <div
          role="status"
          aria-live="polite"
          className="absolute top-16 left-1/2 -translate-x-1/2 z-50 bg-emerald-600 text-white font-semibold text-xs px-3 py-1.5 rounded-full shadow-lg flex items-center gap-1.5"
        >
          <Check className="w-3.5 h-3.5" />
          <span>{copiedText}</span>
        </div>
      )}

      {/* Voice-to-Action Financial Operation Indicator Banner (QW 2.2 + DS R-AI-02) */}
      {voiceFinanceNotice && (
        <div
          role="status"
          aria-live="polite"
          className="mx-3 sm:mx-4 mb-2 px-3 py-2 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700/70 flex items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200 shadow-xs shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-semibold truncate">
              Распознано как финансовая операция:{' '}
              <strong className="font-mono">
                {voiceFinanceNotice.direction === 'income' ? '+' : '-'}
                {formatMoney(voiceFinanceNotice.amount, voiceFinanceNotice.currency)}
              </strong>{' '}
              (#auto_voice)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setVoiceFinanceNotice(null)}
            aria-label="Скрыть уведомление голосовой операции"
            className="p-1 rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-200/60 dark:hover:bg-emerald-900/60 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* First-use AI Privacy Consent Banner (DS R-AI-04 / A-02) */}
      {showAiConsentPrompt && (
        <div
          role="dialog"
          aria-label="Согласие на отправку заметки в Gemini AI"
          className="mx-3 sm:mx-4 mb-2 p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-300 dark:border-indigo-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-indigo-950 dark:text-indigo-100 shadow-sm shrink-0"
        >
          <div className="space-y-0.5">
            <div className="font-bold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Текст заметки отправляется в Gemini для подбора тегов</span>
            </div>
            <p className="text-[11px] text-indigo-800/80 dark:text-indigo-300">
              Вы можете всегда отключить AI полностью в настройках приложения.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowAiConsentPrompt(false);
                void executeAutoTagging(false);
              }}
              className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-stone-900 border border-indigo-200 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200 font-semibold text-[11px] cursor-pointer"
            >
              Только локально
            </button>
            <button
              type="button"
              onClick={() => {
                setAiConsent(true);
                setShowAiConsentPrompt(false);
                void executeAutoTagging(true);
              }}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px] cursor-pointer"
            >
              Разрешить Gemini
            </button>
          </div>
        </div>
      )}

      {/* Floating Cashflow / Grand Total Bar (Automatic whenever autoCalculate is ON and numbers/pieces are found) */}
      {autoCalculate && (mathSummary.totalCalculatedLines > 0 || (mathSummary.totalPieces || 0) > 0) && !shouldLiftCard && (
        <div className="mx-3 sm:mx-4 mb-2 bg-white/95 dark:bg-stone-900/95 border border-amber-900/15 dark:border-stone-800 rounded-2xl p-2.5 sm:p-3 flex items-center justify-between shadow-md transition-all shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-amber-500/15 text-amber-700 dark:text-amber-400">
              {mathSummary.currency ? <Wallet className="w-4 h-4" /> : <Calculator className="w-4 h-4" />}
            </div>
            <div>
              <span className="text-[11px] text-stone-600 dark:text-stone-400 uppercase font-bold tracking-wide">
                {mathSummary.currency === 'шт.' || (mathSummary.grandTotal === 0 && (mathSummary.totalPieces || 0) > 0)
                  ? 'Итого количество:'
                  : mathSummary.hasIncomeExpenseSplit
                  ? 'Остаток в итоге:'
                  : mathSummary.currency
                  ? 'Итого сумма:'
                  : 'Итого результат:'}
              </span>
              <div className="text-base sm:text-lg font-bold text-stone-900 dark:text-white font-mono leading-none">
                {mathSummary.currency === 'шт.' || (mathSummary.grandTotal === 0 && (mathSummary.totalPieces || 0) > 0)
                  ? `${mathSummary.totalPieces || 0} шт.`
                  : (mathSummary.totalPieces || 0) > 0
                  ? `${formatMoney(mathSummary.grandTotal, mathSummary.currency)} | ${mathSummary.totalPieces} шт.`
                  : formatMoney(mathSummary.grandTotal, mathSummary.currency)}
              </div>
            </div>
          </div>

          <button
            onClick={handleInsertGrandTotal}
            className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-white font-bold text-xs transition active:scale-95 shadow cursor-pointer shrink-0 bg-amber-600 hover:bg-amber-500"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Вставить в тетрадь</span>
          </button>
        </div>
      )}

      {/* Quick Keypad Toolbar: Math + Income/Expense Presets + Pieces + Voice */}
      <div
        data-no-swipe="true"
        className="px-3 py-2 bg-stone-100/90 dark:bg-stone-900 border-t border-amber-900/10 dark:border-stone-800 flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0"
      >
        {/* Inline Voice Dictation */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic();
            if (!isSpeechSupported) {
              setCopiedText('Голосовой ввод не поддерживается');
              setTimeout(() => setCopiedText(null), 2500);
              return;
            }
            toggleListening();
          }}
          className={`px-2.5 py-1.5 rounded-lg font-mono text-xs font-bold whitespace-nowrap active:scale-95 transition border shadow-2xs cursor-pointer flex items-center gap-1 shrink-0 ${
            isListening
              ? 'bg-rose-500 text-white border-rose-600 animate-pulse'
              : 'bg-rose-50 hover:bg-rose-100 dark:bg-stone-800 dark:hover:bg-stone-700 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-stone-700'
          }`}
          title={isListening ? 'Остановить запись голоса' : 'Диктовать заметку голосом'}
        >
          <Mic className={`w-3.5 h-3.5 ${isListening ? 'animate-bounce text-white' : 'text-rose-500'}`} />
          <span>{isListening ? 'Слушаю...' : '🎙️ Диктовка'}</span>
        </button>

        {/* Dedicated Voice Transcription Hub Modal Trigger */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic();
            setShowVoiceModal(true);
          }}
          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 hover:bg-stone-50 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 font-mono text-xs font-semibold whitespace-nowrap active:scale-95 transition border border-stone-200 dark:border-stone-700/60 shadow-2xs cursor-pointer flex items-center gap-1 shrink-0"
          title="Открыть окно расшифровки речи с таймкодами и историей"
        >
          <FileAudio className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
          <span>Расшифровка</span>
        </button>

        {(autoCalculate
          ? [
              { label: '🟢 + Доход', insert: '\n+ Доход: 50 000 руб' },
              { label: '🔴 - Расход', insert: '\n- Трата: 2 500 руб' },
              { label: '₽', insert: ' руб' },
              { label: '+', insert: ' + ' },
              { label: '-', insert: ' - ' },
              { label: '×', insert: ' * ' },
              { label: '÷', insert: ' / ' },
              { label: '%', insert: '%' },
              { label: '📦 шт.', insert: ' шт' },
              { label: '- [ ]', insert: '\n- [ ] ' },
              { label: '• Список', insert: '\n• ' },
              { label: '⏰ Время', insert: ` ${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} ` },
            ]
          : [
              { label: '- [ ] Чекбокс', insert: '\n- [ ] ' },
              { label: '• Список', insert: '\n• ' },
              { label: '1. Пункт', insert: '\n1. ' },
              { label: '⏰ Время', insert: ` ${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} ` },
              { label: '« Цитата »', insert: '\n> ' },
              { label: '⭐ Важно', insert: ' ⭐ ' },
              { label: '📌 Заметка', insert: ' 📌 ' },
            ]
        ).map((btn, idx) => (
          <button
            key={idx}
            onClick={() => insertTextAtCursor(btn.insert)}
            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 hover:bg-stone-50 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 font-mono text-xs font-semibold whitespace-nowrap active:scale-95 transition border border-stone-200 dark:border-stone-700/60 shadow-2xs cursor-pointer"
          >
            {btn.label}
          </button>
        ))}
      </div>

      {/* DEDICATED VOICE TRANSCRIPTION MODAL ("Расшифровка голосовой заметки") */}
      {showVoiceModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in">
          <div
            data-no-swipe="true"
            className="w-full sm:max-w-xl max-h-[88vh] bg-[#fcfaf7] dark:bg-stone-900 border border-amber-900/20 dark:border-stone-700 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-bottom-6"
          >
            {/* Modal Header */}
            <div className="p-4 bg-white/95 dark:bg-stone-950/90 border-b border-amber-900/10 dark:border-stone-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className={`w-9 h-9 rounded-2xl flex items-center justify-center ${
                  isListening
                    ? 'bg-rose-500 text-white animate-pulse'
                    : 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                }`}>
                  <FileAudio className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-stone-900 dark:text-white flex items-center gap-2">
                    <span>Расшифровка голосовой заметки</span>
                    {isListening && (
                      <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-rose-500 text-white font-mono font-bold animate-ping">
                        LIVE
                      </span>
                    )}
                  </h3>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    Нативное распознавание речи, таймкоды и автоматическая вставка
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic();
                  setShowVoiceModal(false);
                }}
                className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-500 dark:text-stone-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Sound Wave Visualizer & Live Speech Banner */}
            <div className="p-4 bg-amber-50/50 dark:bg-stone-950/40 border-b border-amber-900/10 dark:border-stone-800 shrink-0">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${isListening ? 'bg-rose-500 animate-ping' : 'bg-stone-400'}`} />
                  <span className="text-xs font-bold text-stone-800 dark:text-stone-200">
                    {isListening ? 'Идет запись... Говорите' : 'Микрофон на паузе'}
                  </span>
                </div>

                {/* Sound wave bars */}
                <div className="flex items-center gap-1 h-5">
                  {[40, 75, 95, 60, 85, 50, 90, 70].map((h, i) => (
                    <div
                      key={i}
                      style={{ height: isListening ? `${h}%` : '20%' }}
                      className={`w-1 rounded-full transition-all duration-150 ${
                        isListening
                          ? 'bg-rose-500 animate-pulse'
                          : 'bg-stone-300 dark:bg-stone-700'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* Live speech preview */}
              <div className="p-3 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs font-mono min-h-[48px] flex items-center shadow-inner">
                {interimTranscript ? (
                  <span className="text-rose-600 dark:text-rose-400 font-medium italic">
                    «{interimTranscript}»
                  </span>
                ) : isListening ? (
                  <span className="text-stone-400 dark:text-stone-500 animate-pulse">
                    Слушаю вас... Говорите фразу, список дел или расчет
                  </span>
                ) : (
                  <span className="text-stone-400 dark:text-stone-500">
                    Нажмите кнопку «Начать запись» ниже, чтобы надиктовать текст
                  </span>
                )}
              </div>
            </div>

            {/* Transcribed Text List / History */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 min-h-[160px] max-h-[300px]">
              <div className="flex items-center justify-between text-[11px] font-bold text-stone-500 dark:text-stone-400 pb-1">
                <span>История фраз ({transcriptHistory.length}):</span>
                {transcriptHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic();
                      setTranscriptHistory([]);
                    }}
                    className="text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Очистить список</span>
                  </button>
                )}
              </div>

              {transcriptHistory.length === 0 ? (
                <div className="text-center py-8 text-stone-400 dark:text-stone-600 text-xs space-y-2">
                  <FileText className="w-8 h-8 mx-auto opacity-40" />
                  <p>Пока нет расшифрованных фраз. Начните говорить!</p>
                </div>
              ) : (
                transcriptHistory.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-800 flex items-start justify-between gap-2 shadow-2xs group"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-1">
                        <Clock className="w-3 h-3 text-amber-600" />
                        <span className="text-[10px] font-mono text-stone-600 dark:text-stone-400 font-bold">
                          {item.time}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-stone-900 dark:text-stone-100 select-text">
                        {item.text}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic();
                          insertTextAtCursor(`\n${item.text}`);
                          setCopiedText('✓ Вставлено в тетрадь');
                          setTimeout(() => setCopiedText(null), 1800);
                        }}
                        className="p-1 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 cursor-pointer"
                        title="Вставить эту фразу в тетрадь"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic();
                          navigator.clipboard?.writeText(item.text);
                          setCopiedText('✓ Скопировано!');
                          setTimeout(() => setCopiedText(null), 1800);
                        }}
                        className="p-1 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 cursor-pointer"
                        title="Скопировать"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Modal Bottom Actions */}
            <div className="p-3 bg-white/95 dark:bg-stone-950 border-t border-amber-900/10 dark:border-stone-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                {/* Toggle Record Button */}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    toggleListening();
                  }}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition active:scale-95 shadow cursor-pointer ${
                    isListening
                      ? 'bg-rose-600 hover:bg-rose-700 text-white animate-pulse'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                  <span>{isListening ? '⏹️ Стоп запись' : '🎙️ Начать запись'}</span>
                </button>

                {/* Copy All Transcript Button */}
                {transcriptHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic();
                      const fullText = transcriptHistory.map((t) => t.text).join('\n');
                      navigator.clipboard?.writeText(fullText);
                      setCopiedText('✓ Вся расшифровка скопирована!');
                      setTimeout(() => setCopiedText(null), 2000);
                    }}
                    className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 text-xs font-semibold cursor-pointer transition active:scale-95"
                    title="Скопировать весь текст расшифровки"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Копировать</span>
                  </button>
                )}
              </div>

              {/* Insert into current note or create a brand-new note from voice dictation */}
              <div className="flex flex-wrap items-center gap-1.5">
                {onCreateVoiceNote && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(15);
                      stopListening();
                      if (transcriptHistory.length > 0) {
                        const firstLine = transcriptHistory[0].text.trim();
                        const generatedTitle =
                          firstLine.length > 48
                            ? `${firstLine.slice(0, 48).replace(/\s+\S*$/, '')}…`
                            : firstLine;
                        const fullText = transcriptHistory.map((t) => t.text).join('\n');
                        setShowVoiceModal(false);
                        onCreateVoiceNote(
                          generatedTitle
                            ? generatedTitle.charAt(0).toUpperCase() + generatedTitle.slice(1)
                            : 'Голосовая заметка',
                          fullText,
                          false
                        );
                      } else {
                        setShowVoiceModal(false);
                        onCreateVoiceNote('', '', true);
                      }
                    }}
                    className="flex items-center gap-1 px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs transition active:scale-95 shadow cursor-pointer"
                    title="Создать новую заметку на основе голосовой диктовки"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>
                      {transcriptHistory.length > 0
                        ? 'Новая заметка из диктовки'
                        : 'Новая заметка голосом'}
                    </span>
                  </button>
                )}

                {transcriptHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(15);
                      const fullBlock = `\n\n🎙️ Расшифровка записи (${new Date().toLocaleDateString('ru-RU')} ${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}):\n` +
                        transcriptHistory.map((t) => `- ${t.text}`).join('\n');
                      setContent((prev) => prev.trimEnd() + fullBlock);
                      setCopiedText('✓ Расшифровка вставлена блоком в тетрадь!');
                      setTimeout(() => setCopiedText(null), 2500);
                      setShowVoiceModal(false);
                    }}
                    className="flex items-center gap-1 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs transition active:scale-95 shadow cursor-pointer"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>Вставить в тетрадь</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Tag Management Modal */}
      {isTagManagerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-in fade-in"
          onClick={() => setIsTagManagerOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Управление тегами заметки"
            className="w-full max-w-md bg-[#fffdfa] dark:bg-stone-900 border border-amber-900/20 dark:border-stone-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] text-stone-900 dark:text-stone-100"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-4 border-b border-amber-900/10 dark:border-stone-800 flex items-center justify-between bg-amber-500/5 dark:bg-stone-800/50">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-400">
                  <Tag className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm sm:text-base text-stone-950 dark:text-white">
                    Управление тегами
                  </h3>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    Добавляйте пользовательские теги или удаляйте лишние
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsTagManagerOpen(false)}
                aria-label="Закрыть управление тегами"
                className="p-1.5 rounded-xl text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 overflow-y-auto">
              {/* Custom Tag Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parts = tagInput
                    .split(/[,\s]+/)
                    .map((p) => p.trim())
                    .filter(Boolean);
                  parts.forEach((p) => handleAddTag(p));
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  placeholder="Введите тег, например: #работа или дом"
                  autoFocus
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-stone-950 border border-stone-300 dark:border-stone-700 text-stone-950 dark:text-white text-xs sm:text-sm font-mono focus:outline-none focus:border-amber-500"
                />
                <button
                  type="submit"
                  disabled={!tagInput.trim()}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-bold text-xs shadow-xs transition active:scale-95 cursor-pointer shrink-0"
                >
                  Добавить
                </button>
              </form>

              {/* Active Note Tags */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-700 dark:text-stone-300">
                    Текущие теги заметки ({tags.length})
                  </span>
                  {tags.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic();
                        setTags([]);
                      }}
                      className="text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      Удалить все
                    </button>
                  )}
                </div>

                {tags.length === 0 ? (
                  <p className="text-xs text-stone-500 dark:text-stone-400 bg-stone-50 dark:bg-stone-950/60 border border-dashed border-stone-200 dark:border-stone-800 rounded-xl p-3 text-center">
                    У заметки пока нет тегов — введите свой выше или выберите ниже
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-950 dark:text-amber-200 border border-amber-300 dark:border-amber-700 font-mono text-xs font-bold"
                      >
                        <span>{tag}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(tag)}
                          aria-label={`Удалить тег ${tag}`}
                          className="p-0.5 rounded-md hover:bg-amber-200/80 dark:hover:bg-amber-900/80 text-amber-800 dark:text-amber-300 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Popular / Preset Quick Tags */}
              <div className="space-y-2 pt-2 border-t border-stone-200/80 dark:border-stone-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-stone-700 dark:text-stone-300">
                    Популярные категории
                  </span>
                  <button
                    type="button"
                    onClick={handleTriggerAiTagging}
                    disabled={isLoadingAiTags}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-900 dark:text-amber-300 border border-amber-400/40 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className={`w-3 h-3 ${isLoadingAiTags ? 'animate-spin' : ''}`} />
                    <span>{isLoadingAiTags ? 'Подбор...' : 'Подобрать AI'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {POPULAR_TAGS.map((preset) => {
                    const normPreset = normalizeTag(preset);
                    const isActive = tags.some((t) => t.toLowerCase() === normPreset.toLowerCase());
                    return (
                      <button
                        key={normPreset}
                        type="button"
                        onClick={() => {
                          if (isActive) {
                            handleRemoveTag(
                              tags.find((t) => t.toLowerCase() === normPreset.toLowerCase()) || normPreset
                            );
                          } else {
                            handleAddTag(normPreset);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-xl font-mono text-xs font-bold border transition active:scale-95 cursor-pointer ${
                          isActive
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border-emerald-400 dark:border-emerald-700'
                            : 'bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700'
                        }`}
                      >
                        {isActive ? `✓ ${normPreset}` : `+ ${normPreset}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="p-3.5 border-t border-amber-900/10 dark:border-stone-800 bg-amber-500/5 dark:bg-stone-800/50 flex justify-end">
              <button
                type="button"
                onClick={() => setIsTagManagerOpen(false)}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs shadow-xs transition active:scale-95 cursor-pointer"
              >
                Готово
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Social Media Share Modal */}
      <ShareNoteModal
        note={{
          ...note,
          title,
          content,
          tags,
          cachedTotal: mathSummary.grandTotal,
          currency: mathSummary.currency,
          cachedPieces: mathSummary.totalPieces,
        }}
        isOpen={isSocialShareOpen}
        onClose={() => setIsSocialShareOpen(false)}
      />
    </div>
  );
};
