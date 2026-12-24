#!/bin/zsh
set -euo pipefail
umask 077
cd "${0:A:h}"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:$PATH"
echo "ACORE · Подключение OpenAI"
echo "Создайте ключ на https://platform.openai.com/api-keys"
echo "Проверка отправит один короткий тестовый запрос. Расходы спишутся с баланса API."
echo "После успешной проверки ключ сохранится в личной папке ACORE на этом Mac."
echo "Чтобы отменить, нажмите Enter без ввода ключа."
read -rs 'acoreKey?Ключ OpenAI (ввод скрыт)   '
echo
[[ -n "$acoreKey" ]] || exit 0
print -rn -- "$acoreKey" | node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types scripts/connect-openai.mjs
unset acoreKey
echo "Готово. Обновите страницу http://localhost:3001/admin/assistant"
