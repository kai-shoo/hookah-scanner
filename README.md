# Hookah Scan

[Открыть сканер](https://kai-shoo.github.io/hookah-scanner/) · [Тестовый бот](https://t.me/HookahScanTestBot)

Статический Telegram Mini App. Распознаёт QR, EAN-13 и Data Matrix с камеры или фотографии на устройстве. Последние 20 уникальных результатов сохраняются в localStorage. Историю можно очистить. Поиска по каталогу и проверки подлинности нет.

Для разработки запустите `python3 -m http.server 8000 --bind 127.0.0.1` и откройте http://localhost:8000. Для камеры на телефоне нужен HTTPS. GitHub Pages публикует корень main.

В vendor лежат reader IIFE и WebAssembly из zxing-wasm 3.1.9 (MIT) на основе ZXing-C++ (Apache-2.0). SDK Telegram загружается с telegram.org. Токен бота для сайта не нужен.
