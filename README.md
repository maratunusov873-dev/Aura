Aura

Локально: npm install && npm start, затем http://localhost:3000 (Node 22).

Render

1. Залейте все файлы в репозиторий GitHub.
2. Render → New → Web Service → ваш репозиторий.
3. Build: npm install, Start: npm start.
4. Чтобы аккаунты и файлы не пропадали: платный тариф → Disks, Mount Path /var/data, переменная DATA_DIR=/var/data.

Владелец

В Render → Environment добавьте ADMIN_PASSWORD (ваш надёжный пароль). Вход: umarat552@gmail.com и этот пароль.

Сброс всех данных

Добавьте переменную RESET_DATA=1 и перезапустите: всё сотрётся один раз. Для повторного сброса поменяйте число.
