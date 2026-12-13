# Бесплатная публикация без банковской карты

Проект использует две бесплатные службы:

- **GitHub Pages** — статический сайт и постоянная ссылка;
- **Supabase** — база RSVP-ответов и кабинет пары.

Render, Node.js-сервер и постоянный диск не требуются.

## GitHub Pages

Статическая сборка публикуется в отдельную ветку `gh-pages`:

```bash
npm run deploy
```

Команда выполняет `npm run build` и отправляет содержимое `dist` в `gh-pages`.

В настройках репозитория **Settings → Pages → Build and deployment** выбраны:

- **Source:** Deploy from a branch;
- **Branch:** `gh-pages`;
- **Folder:** `/ (root)`.

## Supabase

1. Создайте бесплатный проект Supabase.
2. Откройте SQL Editor и выполните `supabase/schema.sql`, заменив `CHANGE_ME_ADMIN_CODE` на приватный код для кабинета.
3. В **Project Settings → API Keys** скопируйте Project URL и **publishable** key в `supabase.js`.
4. Не добавляйте в репозиторий secret/service_role ключи.

## Проверка

- откройте главную страницу на телефоне;
- отправьте тестовый RSVP-ответ;
- откройте `admin.html` и введите код из `private_settings`;
- проверьте статистику, изменение ответа и CSV;
- удалите тестовый ответ;
- отправляйте гостям только ссылку на главную страницу.
