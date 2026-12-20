# NotebookSmart — Умная тетрадь (Заметки, Финансы, Покупки, События)

[![Build NotebookSmart Android APK & PWA](https://github.com/pippopil/NotebookSmart1/actions/workflows/android-build.yml/badge.svg)](https://github.com/pippopil/NotebookSmart1/actions/workflows/android-build.yml)
[![Automatic GitHub Release](https://github.com/pippopil/NotebookSmart1/actions/workflows/release.yml/badge.svg)](https://github.com/pippopil/NotebookSmart1/actions/workflows/release.yml)
[![Version: 2.0.5](https://img.shields.io/badge/version-2.0.5--build205-emerald.svg)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)](#лицензия)

Кроссплатформенное приложение (Web / PWA / Android APK) в стиле бумажной тетради в клетку. Объединяет редактор с прямым форматированием без видимых служебных символов, построчный авто-калькулятор, списки покупок с кнопками-кружками, календарь событий с часовыми поясами и праздниками, графики расходов Recharts, AI-инструменты (Gemini 3.8 Flash), приватную облачную синхронизацию между устройствами (Firebase Auth + Firestore) и нативный Android-мост («Усиленный гибрид»).

> Этот `README.md` составлен как **полная точка восстановления проекта**: при переносе репозитория в новый чат, на другую машину или в новый CI-раннер достаточно изучить этот файл, чтобы поднять, проверить, собрать и выпустить проект без сбоев и потери данных.

---

## Содержание

1. [Паспорт текущего состояния](#1-паспорт-текущего-состояния)
2. [Быстрый старт и восстановление в новом чате / окружении](#2-быстрый-старт-и-восстановление-в-новом-чате--окружении)
3. [Технологический стек и требования к версиям](#3-технологический-стек-и-требования-к-версиям)
4. [Карта проекта и ключевых файлов](#4-карта-проекта-и-ключевых-файлов)
5. [Архитектурные инварианты (нельзя ломать)](#5-архитектурные-инварианты-нельзя-ломать)
6. [Основные функции и как они устроены](#6-основные-функции-и-как-они-устроены)
7. [Переменные окружения и серверные маршруты (`server.ts`)](#7-переменные-окружения-и-серверные-маршруты-serverts)
8. [Firebase: схема Firestore и правила безопасности](#8-firebase-схема-firestore-и-правила-безопасности)
9. [Android, Capacitor и нативный мост](#9-android-capacitor-и-нативный-мост)
10. [Выпуск нового релиза (GitHub Actions и чеклист версий)](#10-выпуск-нового-релиза-github-actions-и-чеклист-версий)
11. [Проверка качества и тестирование](#11-проверка-качества-и-тестирование)
12. [Типовые ошибки и их решения (Troubleshooting)](#12-типовые-ошибки-и-их-решения-troubleshooting)
13. [Установка для конечного пользователя](#13-установка-для-конечного-пользователя)
14. [Лицензия](#лицензия)

---

## 1. Паспорт текущего состояния

| Параметр | Значение |
| --- | --- |
| Название приложения | `NotebookSmart` («Умная Тетрадь») |
| Текущая версия / сборка | `v2.0.5` / `build 205` (`20 декабря 2026`) |
| Android `applicationId` / `namespace` | `com.pippopil.notebooksmart` |
| Репозиторий GitHub | `https://github.com/pippopil/NotebookSmart1` |
| Firebase Firestore DB ID | `ai-studio-notebooksmart-1ed00f55-4c40-4e1d-87f7-d032da8e088d` |
| Режим разработки | Vite + Express (`tsx server.ts`), порт `3000`, HMR отключён (`DISABLE_HMR=true`) |
| Конфигурация `metadata.json` | `requestFramePermissions: ["geolocation"]`, `majorCapabilities: ["MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API"]` |
| Лицензия | MIT |

### Что уже реализовано к версии `2.0.5`

- **Прямой rich-редактор без служебного синтаксиса (`NoteEditor.tsx` + `noteHighlight.ts`)**: выделение слов цветом маркера (6 цветов) и стилями `B` / `I` / `U` применяется сразу к тексту внутри `contentEditable` без показа `==pink:`, `==`, `**`, `<u>` и `- [ ]`. В `note.content` по-прежнему хранится канонический markdown.
- **Удобные списки покупок**: зелёные и красные кнопки-кружки напротив товаров в обоих экранах — в левом поле `NoteEditor.tsx` и в `ShoppingView.tsx` (клик переводит товар из «К покупке» в «Куплено» с красным кружком и зачёркиванием). Есть кнопки шаблона списка покупок при создании новой заметки (`BottomNav.tsx`, `QuickTemplatesModal.tsx`, пустая заметка в `NoteEditor.tsx`).
- **Интеллектуальные подсказки категорий**: автоматическое предложение `'Финансы'`, `'Покупки'` или `'Событие'` в реальном времени (`smartCategoryDetector.ts`).
- **Аналитика расходов Recharts**: график в `CalculatorView.tsx` с переключателем отображения по общим категориям и по пользовательским тегам, а также гистограмма по месяцам в `ArchiveView.tsx`.
- **Облачная синхронизация между устройствами**: вход через Google, автоматический и ручной режимы, регистрация устройств и слияние изменений с soft-delete tombstone (`firebase.ts` + `syncMerge.ts`). Исправлена ошибка прав Firestore на `/users/{uid}/devices/{deviceId}`.
- **Надёжный релизный пайплайн**: синхронизирован `package-lock.json`, workflows переведены на `Node.js 24` и `softprops/action-gh-release@v3`, добавлена `concurrency`-блокировка, безопасная расшифровка `ANDROID_KEYSTORE_BASE64`, совместимость с Android API 24 и реальная проверка последнего релиза на GitHub в `appUpdater.ts`.

---

## 2. Быстрый старт и восстановление в новом чате / окружении

### Вариант A: Перенос в новый чат AI Studio Build

1. Откройте/импортируйте репозиторий `pippopil/NotebookSmart1` (или скопируйте файлы проекта).
2. Дайте новому ассистенту краткую инструкцию: *«Изучи `README.md`, `firebase-blueprint.json` и `firestore.rules`. Сохраняй все инварианты из раздела 5»*.
3. Убедитесь, что в секретах среды задан `GEMINI_API_KEY` (для `/api/ocr-scan` и `/api/auto-tag`; без него авто-теги переходят в локальный офлайн-режим, а OCR возвращает `503`).
4. Проверьте наличие `firebase-applet-config.json` в корне проекта (он импортируется напрямую в `src/services/firebase.ts`).
5. Выполните контрольную проверку:
   ```bash
   npm install --legacy-peer-deps
   npm run lint
   npm test
   npm run build
   ```
6. Если менялись правила Firestore:
   ```bash
   npx eslint firestore.rules
   ```
   и задеплойте правила (`firestore.rules`) в проект Firebase.

### Вариант B: Локальная разработка

```bash
git clone https://github.com/pippopil/NotebookSmart1.git
cd NotebookSmart1

# Node.js >= 24.12.0 рекомендуется (требование @firebase/* 13.x)
npm install --legacy-peer-deps

# Скопируйте пример env-файла и заполните GEMINI_API_KEY (при необходимости)
cp .env.example .env

# Сервер разработки Express + Vite middleware на http://localhost:3000
npm run dev
```

### Вариант C: Прод-сборка Web/PWA и Android APK

```bash
# Сборка PWA в dist/
npm run build

# Копирование веб-бандла в android/ и обновление плагинов Capacitor
npx cap sync android

# Сборка APK (нужны JDK 21 и Android SDK platforms;android-36)
cd android
chmod +x ./gradlew
./gradlew assembleDebug --no-daemon
```

Готовый файл появится по пути `android/app/build/outputs/apk/debug/app-debug.apk`.

---

## 3. Технологический стек и требования к версиям

| Слой | Технологии и версии |
| --- | --- |
| UI и состояние | React `^19.0.1`, TypeScript `^7.0.2`, Tailwind CSS `^4.3.3` (`@tailwindcss/vite`), Lucide React, Motion |
| Визуализация и списки | Recharts `^3.10.1`, `@tanstack/react-virtual` `^3.14.28`, `html-to-image`, `canvas-confetti` |
| Сборка и PWA | Vite `^8.3.0`, `@vitejs/plugin-react` `^6.1.1`, `vite-plugin-pwa` `^2.0.0` (Workbox `generateSW`) |
| Backend / AI | Node.js **`>=24.12.0`**, Express `^4.21.2`, `tsx`, `dotenv`, `@google/genai` `^2.32.0` (`gemini-3.8-flash`) |
| Облако и синхронизация | Firebase JS SDK `^13.0.0` (Auth Google Sign-In + Firestore) |
| Календарь / праздники | `date-holidays` `^3.39.1`, сервис часовых поясов `src/services/timezone.ts` |
| Мобильный стек | Capacitor `^8.5.3` (`@capacitor/core`, `@capacitor/android`, `@capacitor/cli`, `@capacitor/geolocation` `^8.2.4`) |
| Android toolchain | **JDK 21**, **Gradle `8.14.3`**, **AGP `8.13.0`**, `compileSdk = 36`, `targetSdk = 36`, `minSdk = 24` |
| Тесты и линтинг | Vitest `^5.1.1`, `tsc --noEmit`, ESLint `^10.16.0` + `@firebase/eslint-plugin-security-rules` |

> **Важно:** `package.json` использует `vite@8`, `typescript@7`, `firebase@13` и `vitest@5`. При установке через `npm` используйте флаг `--legacy-peer-deps` (как в GitHub Actions). Для `package-lock.json` поддерживайте актуальную версию через `npm install --package-lock-only --legacy-peer-deps`.

---

## 4. Карта проекта и ключевых файлов

```text
/
├── .env.example                       # Шаблон переменных окружения (без секретов)
├── .github/workflows/
│   ├── android-build.yml              # CI на push/PR в main/master + авто-релиз по package.json
│   └── release.yml                    # Релиз по тегам v* и ручному workflow_dispatch
├── .gitignore                         # Игнорирует node_modules, build, dist, .env*, public/assets/aistudio/
├── CHANGELOG.md                       # История изменений (актуальный блок v2.0.5 сверху)
├── README.md                          # Этот документ восстановления
├── bun.lock                           # Lockfile Bun
├── capacitor.config.json              # Конфиг Capacitor (appId: com.pippopil.notebooksmart, webDir: dist)
├── eslint.config.js                   # Конфиг ESLint для проверки firestore.rules
├── firebase-applet-config.json        # Публичный клиентский конфиг Firebase (не удалять!)
├── firebase-blueprint.json            # Спецификация сущностей и коллекций Firestore
├── firestore.rules                    # Защищённые правила безопасности Firestore
├── firestore.rules.test.ts            # Unit-тесты логики правил безопасности
├── index.html                         # Точка входа HTML, viewport, PWA meta
├── metadata.json                      # Метаданные приложения AI Studio
├── package.json                       # Скрипты, зависимости и главный источник версии (2.0.5)
├── package-lock.json                  # Синхронизированный lockfile npm (2.0.5)
├── server.ts                          # Express-сервер (API OCR, auto-tag, geoip, health + Vite middleware)
├── tsconfig.json                      # Настройки TypeScript (noEmit: true, excludes android/dist)
├── vite.config.ts                     # Vite + React + Tailwind v4 + VitePWA manifest/workbox
├── public/                            # Статика PWA (icon.svg, favicon.ico, pwa-192/512/maskable, apple-touch-icon)
├── scripts/generate-icons.js          # Генератор иконок PWA (sharp)
├── android/
│   ├── build.gradle                   # AGP 8.13.0, google-services 4.4.4
│   ├── variables.gradle               # compileSdk=36, targetSdk=36, minSdk=24, AndroidX версии
│   ├── gradle/wrapper/gradle-wrapper.properties  # Gradle 8.14.3
│   └── app/
│       ├── build.gradle               # versionCode=205, versionName="2.0.5", signingConfigs.debug
│       └── src/main/
│           ├── AndroidManifest.xml    # Разрешения, App Shortcuts, ACTION_SEND, FileProvider, Widget, Alarm
│           ├── java/com/pippopil/notebooksmart/
│           │   ├── MainActivity.java            # BridgeActivity, разрешения, WebChromeClient, intent-ы
│           │   ├── AndroidNativeBridge.java     # JS-мост window.AndroidNative (haptic, widget, alarm, bio, backup, speech)
│           │   ├── NotebookWidgetProvider.java  # Виджет календаря 4×2 (RemoteViews Bitmap)
│           │   └── ReminderReceiver.java        # WakeLock + будильник USAGE_ALARM
│           └── res/                   # layout/widget_notebook.xml, xml/shortcuts.xml, drawable, mipmap, values
└── src/
    ├── main.tsx                       # Монтирование React
    ├── App.tsx                        # Главный контейнер, роутинг вкладок, синхронизация, миграции
    ├── index.css                      # Tailwind v4 (@import "tailwindcss"), стили бумаги и .rich-editor
    ├── version.ts                     # APP_VERSION='2.0.5', APP_BUILD=205, APP_RELEASE_DATE, RELEASES_HISTORY
    ├── types/index.ts                 # Все TypeScript-интерфейсы (Note, ShoppingItem, SyncStatus, SecurityConfig...)
    ├── context/ThemeContext.tsx       # Светлая / тёмная тема
    ├── hooks/
    │   ├── useOnlineStatus.ts         # Отслеживание сети
    │   ├── usePWAInstall.ts           # Логика кнопки установки PWA
    │   ├── useSpeechDictation.ts      # Диктовка (Android SpeechRecognizer + Web Speech API fallback)
    │   └── useSwipeBack.ts            # Свайп назад (с защитой от ложных срабатываний на скролле тулбаров)
    ├── services/
    │   ├── storage.ts                 # LocalStorage + Safe Backup + Pre-update Backup + IndexedDB + инкремент. парсинг
    │   ├── storageMigrations.ts       # Версионные миграции с откатом и 7-дневными снимками
    │   ├── firebase.ts                # Google Sign-In, профиль, заметки, устройства, auto/manual sync
    │   ├── aiTagging.ts               # Клиент /api/auto-tag + локальный офлайн-классификатор
    │   ├── appUpdater.ts              # Реальная проверка GitHub Releases API + Service Worker + SemVer compare
    │   ├── nativeBridge.ts            # TS-обёртка над window.AndroidNative + Web fallbacks
    │   ├── notifications.ts           # Веб/нативные уведомления и звук (Web Audio API)
    │   ├── security.ts                # PIN (SHA-256 + соль) и WebAuthn / Android BiometricPrompt
    │   ├── timezone.ts                # Переключение МСК (UTC+3) / локальный пояс устройства
    │   ├── holidays.ts                # Загрузка праздников через date-holidays
    │   ├── brandMemory.ts             # Память выбранных брендов
    │   └── brandPreferences.ts        # Настройки брендов
    ├── utils/
    │   ├── noteHighlight.ts           # Конвертер markdown <-> clean per-line rich-line HTML (без синтаксиса)
    │   ├── shoppingParser.ts          # Парсер чеклистов (-/*/+/• [ ]/[x]), STARTER_SHOPPING_CONTENT, toggle/append
    │   ├── mathEngine.ts              # Построчный парсер валют, доходов/расходов, %, шт., формул
    │   ├── smartCategoryDetector.ts   # Реалтайм-подсказка категории ('Финансы', 'Покупки', 'Событие')
    │   ├── syncMerge.ts               # Санитизация полей для Firestore, fingerprint, merge + tombstone
    │   ├── exportFormats.ts           # Экспорт/импорт Markdown (.md) и JSON-манифеста (1:1)
    │   ├── geoStores.ts               # Поиск физических магазинов рядом и ссылки на карты
    │   └── voiceFinanceParser.ts      # Парсинг цен/валют из голосовой диктовки
    └── components/
        ├── NoteEditor.tsx             # Direct contentEditable редактор, теги, смарт-категория, кружки покупок, диктовка, OCR
        ├── ShoppingView.tsx           # Экран покупок с зелёными/красными кружками и режимом «В магазине»
        ├── CalculatorView.tsx         # Раздел «Финансы», тумблер авто-расчёта, график Recharts (категории/теги)
        ├── SpendingReportChart.tsx    # Диаграмма расходов по категориям и пользовательским тегам
        ├── MonthlyExpenseChart.tsx    # Гистограмма расходов по месяцам (ArchiveView)
        ├── EventsView.tsx             # Календарь, инспектор дня, фильтры категорий, праздники, скролл всей страницы
        ├── CalendarMonthWidget.tsx    # Виджет месяца с цветовой загруженностью и ближайшим событием
        ├── ArchiveView.tsx            # Архив бюджетов и покупок
        ├── PhysicalStoresMap.tsx      # Карта/список физических магазинов рядом
        ├── SyncAndGitHubModal.tsx     # Аккаунт Google, авто/ручная синхронизация, устройства, JSON/MD бэкап, GitHub
        ├── AppSettingsModal.tsx       # Настройки (часовой пояс, авто-расчёт, тема, безопасность, версия)
        ├── SecuritySettingsModal.tsx  # Настройка PIN и биометрии
        ├── LockScreen.tsx             # Экран блокировки защищённых вкладок
        ├── QuickTemplatesModal.tsx    # Выбор шаблона новой заметки (включая «Список покупок (зелёные кружки)»)
        ├── BottomNav.tsx              # Нижняя навигация и кнопка шаблона списка покупок
        ├── Header.tsx                 # Шапка приложения, версия, настройки, тема
        ├── AboutView.tsx              # О приложении, проверка обновлений с кнопкой скачивания APK, нативные тесты
        ├── ChangelogModal.tsx         # История релизов + реальная проверка GitHub Releases
        ├── ShareNoteModal.tsx         # Красивый экспорт/шаринг заметок (вкл. PNG)
        ├── VirtualizedNotesGrid.tsx   # Виртуализированная сетка заметок (@tanstack/react-virtual)
        ├── NoteCard.tsx               # Карточка заметки на главном экране
        ├── PWAInstallButton.tsx       # Кнопка установки PWA
        ├── ThemeToggle.tsx            # Переключатель День / Ночь
        ├── AppLogo.tsx                # Логотип
        └── ErrorBoundary.tsx          # Перехватчик ошибок рендера
```

---

## 5. Архитектурные инварианты (нельзя ломать)

При любых правках в будущих чатах обязательно соблюдайте следующие правила:

1. **Единый формат `note.content` (канонический markdown):**
   - Выделение цветом хранится как `==color:текст==` (`yellow`, `green`, `pink`, `blue`, `orange`, `purple`), жирный — `**текст**`, курсив — `*текст*`, подчёркнутый — `<u>текст</u>`, пункты покупок — `- [ ] Товар` / `- [x] Товар` (поддерживаются маркеры `-`, `*`, `+`, `•`).
   - В интерфейсе редактора (`NoteEditor.tsx`) пользователь видит **только чистый отформатированный текст** через `markdownToRichDocumentHtml` (без `==pink:`, `==`, `**`, `<u>` и `- [ ]`). Обратная запись выполняется через `serializeRichEditorToMarkdown`.
   - При возврате из «Красивого вида» (`isPreviewMode: true -> false`) `lastSyncedMarkdownRef.current` **обязан** сбрасываться в `null`, иначе вновь смонтированный `contentEditable` останется пустым.
   - На кнопках панели форматирования (`B`, `I`, `U`, 6 цветов, ластик) должны оставаться `onMouseDown={(e) => e.preventDefault()}` и восстановление `savedRangeRef` (`selectionchange`), иначе Android Chrome сбрасывает выделение при тапе.

2. **Синхронное выравнивание строк и кружков покупок:**
   - Каждая логическая строка в `richEditorRef` — прямой дочерний элемент `<div class="rich-line">`.
   - `measureLineHeights()` измеряет реальную высоту каждого `children[i]` (включая переносы на мобильном экране), чтобы зелёные/красные кружки покупок слева и пилюли расчётов справа стояли строго напротив своей строки.

3. **Безопасность хранения и обновлений:**
   - Не удаляйте защиту `IndexedDB` от перезаписи пустым массивом при старте до завершения асинхронного восстановления (`saveNotesToIndexedDB(notes, allowClearEmpty)` в `src/services/storage.ts`).
   - Не меняйте `localStorage`-ключи (`notebook_smart_notes_v1`, `notebook_smart_notes_safe_backup`, `notebook_smart_pre_update_backup`) без версионной миграции в `storageMigrations.ts`.
   - Не меняйте Android `applicationId` (`com.pippopil.notebooksmart`) и не теряйте ключ подписи (`ANDROID_KEYSTORE_BASE64` / cache `notebooksmart-signing-keystore-v1`), иначе APK нельзя будет установить поверх старой версии без удаления данных.

4. **Безопасность Firestore и схем:**
   - В `firestore.rules` правила `allow get` для `/notes/{noteId}` и `/devices/{deviceId}` должны содержать проверку `(resource == null || resource.data.ownerId == request.auth.uid)` — без неё первичное чтение несуществующего документа при регистрации устройства падает с `Missing or insufficient permissions`.
   - Любое новое поле, сохраняемое в Firestore, нужно добавлять одновременно в `firebase-blueprint.json`, `firestore.rules` (`hasOnly(...)` + валидация), `src/utils/syncMerge.ts` и `firestore.rules.test.ts`.

5. **Совместимость Android SDK:**
   - Не используйте API выше **API 24** (`minSdkVersion = 24`) в Java-коде без проверки версии ОС (например, вместо `java.nio.file.Files.readAllBytes` используйте `FileInputStream`).
   - `firebase-applet-config.json` не должен попадать в `.gitignore` — он напрямую импортируется клиентом.

6. **Окружение и UI:**
   - `HMR` отключён (`DISABLE_HMR=true`), ошибки WebSocket в dev-контейнере ожидаемы.
   - Не используйте `window.alert`/`window.open` там, где это блокируется iframe; предпочитайте встроенные баннеры/тосты и ссылки с `target="_blank"`.
   - Не добавляйте приватные API-ключи в клиентский код или `README.md`.

---

## 6. Основные функции и как они устроены

- **Редактор заметок (`NoteEditor.tsx`)**:
  - Управляет заголовком, содержимым, категорией, пользовательскими тегами, стилем бумаги (`grid`, `dark-grid`, `lines`, `plain`, `kraft`, `dots`), датой/временем события, напоминаниями, диктовкой, OCR и режимом «Красивый вид».
  - Имеет быстрые кнопки **«+ Товар»** (добавляет новую строку `- [ ] ` с зелёным кружком), переключатель размера шрифта, кнопку AI авто-тегов и живой баннер подсказки категории.
- **Математический движок (`mathEngine.ts`)**:
  - Глобально включается/выключается тумблером «Автоматический расчёт».
  - Распознаёт доходы (`+`), расходы (`-`), проценты и скидки (`3000 - 15%`), скобки, сокращения (`3 тыс.`, `5к`, `1.5 млн`), разделители тысяч (`3.000`, `3,000`), валюты (`₽`, `$`, `€`, `₸`, `Br`, `₴`) и штуки (`шт.`).
  - Отсеивает годы (`2024 г.`), время (`14:00`), адреса, телефоны и обычные списки дел.
- **Синхронизация (`firebase.ts` + `syncMerge.ts`)**:
  - Привязка к Google-аккаунту пользователя (никаких общих комнат с чужим доступом).
  - Автоматический режим (реалтайм `onSnapshot` + отправка изменений) и ручной режим (накопление локально + кнопка «Синхронизировать сейчас»).
  - Удаление передаётся через tombstone (`isDeleted: true`), чтобы заметка удалялась и на офлайн-устройствах.
  - Инкрементальный парсинг заметок опирается на `lastParsedAt` / `lastParsedHash`.
- **Обновление приложения (`appUpdater.ts`)**:
  - При нажатии «Проверить обновления» проверяет Service Worker (`reg.update()`), запрашивает `https://api.github.com/repos/pippopil/NotebookSmart1/releases/latest` (с таймаутом 5 с и тихим fallback для офлайна/приватного репо), сравнивает SemVer с `APP_VERSION` и при наличии нового релиза показывает дату публикации и прямую кнопку скачивания APK.

---

## 7. Переменные окружения и серверные маршруты (`server.ts`)

### Переменные окружения (см. `.env.example`)

| Переменная | Где используется | Обязательность |
| --- | --- | --- |
| `GEMINI_API_KEY` (или `API_KEY`) | Сервер (`server.ts`) для `/api/ocr-scan` и `/api/auto-tag` | Для AI OCR и облачных авто-тегов; без неё авто-теги работают локально |
| `APP_URL` | Самоссылки, конфигурация хостинга | Автоматически инжектируется в AI Studio |
| `PORT` / `NODE_ENV` | `server.ts` (по умолчанию порт `3000`) | В prod раздаёт статику из `dist/` |
| `DISABLE_HMR` | `vite.config.ts` / `server.ts` | В AI Studio ставится `'true'` |

### Серверные маршруты Express (`server.ts`)

| Метод и путь | Назначение |
| --- | --- |
| `POST /api/ocr-scan` | Распознавание фото, чеков и рукописных списков через `gemini-3.8-flash` (лимит тела `25mb`) |
| `POST /api/auto-tag` | Подбор 3–5 тегов для заметки через `gemini-3.8-flash` (возвращает `503` + `fallback: true`, если ключа нет) |
| `GET /api/ip-location` | Определение города и координат по IP через `ipwho.is` (fallback — Москва) |
| `GET /api/geoip` | Альтернативный IP-геолокатор через `ip-api.com` / `ipwhois.app` |
| `GET /api/health` | Проверка живости сервера (`{ status: 'ok', timestamp }`) |

---

## 8. Firebase: схема Firestore и правила безопасности

- **Конфиг клиента:** `firebase-applet-config.json` (ключи: `projectId`, `appId`, `apiKey`, `authDomain`, `firestoreDatabaseId`, `storageBucket`, `messagingSenderId`, `measurementId`, `oAuthClientId`, `recaptchaSiteKey`).
- **Blueprint:** `firebase-blueprint.json`.
- **Правила:** `firestore.rules` (глобальный default-deny, доступ только владельцу по `request.auth.uid == userId`, на запись требуется `email_verified == true`).

| Путь в Firestore | Назначение | Ключевые обязательные поля |
| --- | --- | --- |
| `/users/{userId}` | Профиль синхронизации | `ownerId`, `displayName`, `autoSyncEnabled`, `lastDeviceLabel`, `createdAt`, `updatedAt` |
| `/users/{userId}/notes/{noteId}` | Заметки и tombstone | `id`, `ownerId`, `title`, `content`, `category`, `tags`, `isPinned`, `isArchived`, `isDeleted`, `clientCreatedAt`, `clientUpdatedAt`, `createdAt`, `updatedAt` |
| `/users/{userId}/devices/{deviceId}` | Список устройств | `id`, `ownerId`, `label`, `platform`, `syncMode`, `lastSyncAt`, `createdAt`, `updatedAt` |

После любых правок `firestore.rules` обязательно проверяйте их линтером и тестами:

```bash
npx eslint firestore.rules
npm test
```

и публикуйте обновлённые правила в Firebase.

---

## 9. Android, Capacitor и нативный мост

- **Интерфейс JS ↔ Java:** `window.AndroidNative` (`AndroidNativeBridge.java`).
- **Основные возможности моста:**
  - Аппаратный виброотклик (`triggerHaptic`: типы 1–5).
  - Виджет рабочего стола 4×2 (`updateWidgetData` → `NotebookWidgetProvider.java`, `SharedPreferences`).
  - Точный будильник (`scheduleReminder` / `cancelReminder` → `AlarmManager.setAlarmClock` + `ReminderReceiver.java` с `WakeLock`, `USAGE_ALARM`, full-screen intent).
  - Системные разрешения уведомлений, точных будильников и исключения из оптимизации батареи.
  - Ярлыки лаунчера (`shortcuts.xml`) и приём `ACTION_SEND` (`text/plain`).
  - Нативная биометрия (`BiometricPrompt` + `DEVICE_CREDENTIAL`).
  - Резервные копии в папку `Documents/NotebookSmart/` (`saveNativeBackupFile`, `listNativeBackupFiles`, `readNativeBackupFile`, `deleteNativeBackupFile`).
  - Нативное распознавание речи (`SpeechRecognizer`, `RECORD_AUDIO`).
- **Примечание про `google-services.json`:** в `android/app/build.gradle` подключение плагина обёрнуто в `try/catch`, поэтому отсутствие файла не ломает сборку APK.

---

## 10. Выпуск нового релиза (GitHub Actions и чеклист версий)

В репозитории два workflow-файла:
- `.github/workflows/android-build.yml` — запускается на `push` / `pull_request` в `main`/`master` и вручную (`workflow_dispatch`). Собирает PWA (`dist/`), синхронизирует Capacitor, собирает `assembleDebug`, сохраняет артефакты и при пуше в `main`/`master` публикует/обновляет релиз с тегом **`v<package.json.version>`**.
- `.github/workflows/release.yml` — запускается на `push` тегов `v*` и вручную (если поле `version` оставить пустым, версия берётся из `package.json`).

### Секреты GitHub (необязательные, но рекомендуемые)

- `ANDROID_KEYSTORE_BASE64` — base64-кодированный постоянный `debug.keystore` (workflow очищает переносы строк и пробелы перед `base64 -d`). Если секрет не задан, используется кэш `actions/cache@v4` (`notebooksmart-signing-keystore-v1`) или генерируется новый ключ.
- `GITHUB_TOKEN` — предоставляется GitHub Actions автоматически (требуется `permissions: contents: write`).

### Чеклист перед выпуском новой версии (например `2.0.6` / build `206`)

Если не поднять версию, GitHub Actions просто перезапишет прежний релиз со старой датой, а Android не увидит обновление! Обновите **все 4 места + lockfile + changelog**:

1. `package.json` → `"version": "2.0.6"`
2. `package-lock.json` → `"version": "2.0.6"` (верхний уровень и `packages[""].version`)
3. `src/version.ts` → `APP_VERSION`, `APP_BUILD`, `APP_RELEASE_DATE` и новая запись сверху `RELEASES_HISTORY` (`isLatest: true`, у прошлой `false`)
4. `android/app/build.gradle` → `versionCode 206`, `versionName "2.0.6"`
5. `android/app/src/main/java/com/pippopil/notebooksmart/AndroidNativeBridge.java` → `getNativeVersion()`
6. `CHANGELOG.md` → новая секция `## [v2.0.6] — ...` сверху

После этого прогоните проверки и отправьте изменения в GitHub:

```bash
npm run lint && npm test && npm run build && npx cap sync android
```

---

## 11. Проверка качества и тестирование

| Команда | Что проверяет |
| --- | --- |
| `npm run lint` | Проверка типов TypeScript (`tsc --noEmit`) |
| `npm test` | Запуск Vitest (`8` тестовых файлов, `41` тест: `mathEngine`, `shoppingParser`, `smartCategoryDetector`, `voiceFinanceParser`, `exportFormats`, `aiTagging`, `storageMigrations`, `firestore.rules`) |
| `npm run build` | Production-сборка Vite + генерация Service Worker PWA в `dist/` |
| `npx eslint firestore.rules` | Аудит правил безопасности Firestore |
| `npx cap sync android` | Проверка и синхронизация веб-бандла в Android-проект |

---

## 12. Типовые ошибки и их решения (Troubleshooting)

| Симптом / ошибка | Причина | Решение |
| --- | --- | --- |
| `Missing or insufficient permissions` при записи в `users/{uid}/devices/{deviceId}` | `allow get` не разрешал проверку несуществующего документа (`resource == null`) или гонка create/update | В `firestore.rules` сохранять `(resource == null || resource.data.ownerId == request.auth.uid)` для `get`; в `firebase.ts` уже есть retry при гонке вкладок |
| Падает `npm install` в GitHub Actions | Устаревший `package-lock.json` или конфликт peer-зависимостей | Поддерживать `package-lock.json` в соответствии с `package.json` (`npm install --package-lock-only --legacy-peer-deps`) и ставить с `--legacy-peer-deps` |
| Предупреждение/ошибка `EBADENGINE` для `@firebase/*` | Требуется Node.js `>=24.12.0` | В обоих workflows уже задано `node-version: 24` |
| Падает публикация релиза (`Too many retries` / Node 20 deprecation) | Устаревший `softprops/action-gh-release@v2` или гонка двух workflow | Используется `softprops/action-gh-release@v3` + блокировка `concurrency` |
| «Сборка прошла, но релиз на GitHub не поменялся и осталась старая дата» | Не была повышена версия в `package.json`, `build.gradle` и `src/version.ts` | Пройти чеклист из раздела 10 и запушить изменения |
| В приложении проверка обновлений всегда пишет «установлена последняя версия» | Раньше в `ChangelogModal.tsx` стояла заглушка `setTimeout`, а `appUpdater.ts` не проверял GitHub API | Исправлено в `v2.0.5`: `appUpdater.ts` сверяет SemVer с `releases/latest` |
| В редакторе видны `==pink:` и `==` вокруг выделенного слова | Старый подход с прозрачным `<textarea>` и backdrop-слоем | Переведено на прямой `contentEditable` (`noteHighlight.ts`); не возвращать backdrop |
| После выхода из «Красивого вида» редактор пустой | `lastSyncedMarkdownRef` остался равен `content` после размонтирования DOM | Сбрасывать `lastSyncedMarkdownRef.current = null` при `isPreviewMode === true` |
| На Android Chrome при тапе по цвету/стилю пропадает выделение | Кнопка забирает фокус до обработчика `onClick` | Держать `onMouseDown={(e) => e.preventDefault()}` и `savedRangeRef` через `selectionchange` |
| Ошибка Android Lint / сбой на Android 7 при чтении бэкапа | `Files.readAllBytes` требует API 26 при `minSdk = 24` | Исправлено в `AndroidNativeBridge.java` на `FileInputStream` + `ByteArrayOutputStream` |

---

## 13. Установка для конечного пользователя

- **Android (APK, рекомендуется):** откройте [GitHub Releases](https://github.com/pippopil/NotebookSmart1/releases/latest), скачайте свежий `NotebookSmart-v2.0.5.apk` (или `NotebookSmart-debug.apk`) и установите. Обновление ставится поверх прежней версии без потери заметок (при одинаковом ключе подписи). Виджет «NotebookSmart — Календарь и События» (4×2) добавляется через долгое нажатие на рабочий стол → «Виджеты».
- **Android / ПК (PWA):** откройте сайт в Chrome / Edge / Яндекс Браузере и нажмите «Установить» (или «Добавить на главный экран»).
- **iPhone / iPad (iOS Safari):** «Поделиться» → «На экран „Домой“».

---

## Лицензия

Проект распространяется под свободной лицензией **MIT License**.
