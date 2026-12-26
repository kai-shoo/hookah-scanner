# Локальные проверки сканера

Из корня рабочей копии Git выполните `node scripts/check-local.mjs`. Нужны
Node.js 26, Python 3, Git, пакеты `@playwright/test` и `qrcode`, а также
совместимый Chromium headless shell. Скрипт ничего не устанавливает.
Если пакеты уже есть в обычном `node_modules`, указывать `NODE_PATH` не нужно.

## Подготовка вне репозитория

Для ветки без npm-манифеста можно взять точные зависимости из локальной
ссылки `origin/main`. Команды для Bash читают оба файла из одного коммита.
Сеть нужна при первой установке. Сохраните путь к временному каталогу для
повторных запусков из других терминалов.

```bash
node --version  # v26.14.0
qa=$(mktemp -d /tmp/hookah-qa.XXXXXXXX) &&
rev=$(git rev-parse --verify origin/main) &&
git show "$rev:package.json" > "$qa/package.json" &&
git show "$rev:package-lock.json" > "$qa/package-lock.json" &&
npm ci --prefix "$qa" --ignore-scripts --include=dev &&
"$qa/node_modules/.bin/playwright" install chromium --only-shell &&
export NODE_PATH="$qa/node_modules" &&
echo "$NODE_PATH"
```

## Прогон

```bash
node scripts/check-local.mjs
```

Скрипт проверяет запуск Chromium, печатает версии Playwright и браузера,
затем создаёт сборку через `scripts/preview.mjs`. На этой сборке по очереди
запускаются тесты Node и Playwright. По умолчанию Node выполняет до двух
тестовых файлов одновременно, а Playwright использует до двух воркеров.
`SCAN_WORKERS` принимает одно из значений `1`, `2`, `3`, `4` для обоих этапов.
На загруженной машине можно выбрать `1`.

Сервер Playwright слушает только `127.0.0.1`. По умолчанию используется
порт `14173`. Для параллельного запуска выберите другой свободный порт
(`SCAN_PORT` от 1 до 65535, только десятичные цифры).

```bash
SCAN_PORT=15173 SCAN_WORKERS=1 node scripts/check-local.mjs
```

Скрипт сам задаёт `SCAN_DIST` для обоих этапов и удаляет свою временную
сборку после прогона, включая случай ошибки. Ранее заданный каталог
`SCAN_DIST` остаётся нетронутым. Не раздавайте по HTTP корень проекта,
где могут быть локальные данные. При сбое дальнейшие этапы не выполняются,
код выхода упавшего процесса передаётся вызывающей оболочке.

## Раздельный запуск

Файлы `*.test.cjs` выполняет Node. Некоторые из них открывают Chromium через
API Playwright, поэтому им тоже нужен совместимый браузер. Файлы `*.spec.cjs`
выполняет CLI Playwright. Запускайте его из того же пакета, что использует Node.
Если запуск браузера завершается ошибкой, сохраните исходное сообщение и
проверьте установку командой `node "$cli" install chromium --only-shell`
после определения `cli` ниже.

```bash
cli=$(node -p "require.resolve('@playwright/test/cli')") &&
preview=$(mktemp -d) &&
export SCAN_DIST="$preview/dist" &&
node scripts/preview.mjs "$SCAN_DIST" &&
node --test --test-concurrency="${SCAN_WORKERS-2}" 'checks/*.test.cjs' &&
node "$cli" test --config checks/playwright.config.cjs
```

Этот вариант оставляет временную сборку `$SCAN_DIST` для отдельных проверок.

## Быстрая проверка и скриншоты

```bash
node scripts/check-local.mjs --smoke
node scripts/check-local.mjs --smoke --trace
```

В режиме smoke после всех тестов Node и сборки выполняется только
`checks/scanner.spec.cjs`. Флаг `--trace` можно использовать и для полного
прогона. Путь к отдельному каталогу с трассировками напечатан в строке
`Playwright traces`. Укажите его вместо значения ниже. Чтобы посмотреть
скриншоты на шкале времени, откройте нужный архив локально.

```bash
traces=/tmp/hookah-traces-XXXXXX
find "$traces" -name trace.zip
cli=$(node -p "require.resolve('@playwright/test/cli')")
node "$cli" show-trace "$(find "$traces" -name trace.zip -print -quit)"
```

Архивы содержат снимки, сетевые запросы и тестовые данные. Они остаются
во временном каталоге для разбора. Не добавляйте их в Git.

## Проверка интеграции с каталогом Rails

Отдельно можно проверить встроенный сканер на ширинах 320, 390 и 1280 пикселей.
Нужна сборка `$SCAN_DIST` из предыдущего раздела с поддержкой кнопки `#lookup`
и запуска без SDK Telegram. В каталоге проекта нужны локальные `catalog/`,
Ruby, установленные гемы, собранный CSS и готовая тестовая база SQLite.
Запустите из корня сканера в том же терминале.

```bash
node scripts/check-catalog.cjs
```

Если `catalog/` находится в другой рабочей копии, передайте путь к родительской
папке аргументом `node scripts/check-catalog.cjs "$PROJECT_ROOT"`.
Скрипт копирует сборку и тестовое приложение во временный каталог,
запускает Puma на свободном локальном порту и перехватывает POST-запросы
для QR и GTIN-14. В обычный прогон и smoke эта проверка не входит.

Если в рабочей копии есть отдельный локальный каталог Rails, из корня
запустите `catalog/bin/local test`. Требования и настройка окружения описаны
в `catalog/README.md`. Команда сканера не запускает Rails и не требует
локальной базы.
