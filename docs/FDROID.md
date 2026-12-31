# Публикация в F-Droid

## Что собирается

`android-fdroid/` — отдельное приложение `io.github.igorsckachko.letopis.offline`. Сайт лежит внутри APK, разрешений нет (в том числе на интернет), сторонних библиотек нет. F-Droid сам собирает APK из исходного кода и подписывает своим ключом, ваши ключи не нужны.

Это не обновление приложения из RuStore: у них разные данные. Перенос — через «Сохранить копию в файл» и «Загрузить из файла».

## Подача заявки

1. Проверьте APK на телефоне: GitHub → Actions → «Android F-Droid» → последний запуск → `letopis-fdroid-test`.
2. GitHub → Releases → Draft a new release → тег `v1.0` на ветке `main` → Publish release.
3. Зарегистрируйтесь на https://gitlab.com.
4. Откройте https://gitlab.com/fdroid/fdroiddata → Fork.
5. В своей копии: папка `metadata` → «+» → New file → имя `io.github.igorsckachko.letopis.offline.yml` → вставьте содержимое [файла](fdroid/io.github.igorsckachko.letopis.offline.yml).
6. Commit message `New App: io.github.igorsckachko.letopis.offline`, ветка с именем `io.github.igorsckachko.letopis.offline`.
7. Create merge request в `fdroid/fdroiddata`, шаблон «App inclusion».
8. Отвечайте на замечания проверяющих. После принятия приложение появляется в каталоге не сразу, обычно через несколько дней.

## Новая версия

Увеличьте `versionCode` и `versionName` в `android-fdroid/app/build.gradle`, добавьте `fastlane/metadata/android/*/changelogs/<versionCode>.txt`, создайте тег `v<versionName>`. F-Droid увидит тег сам.

Изменения сайта попадают в приложение F-Droid только с новой версией.
