# Фотографии для checks/formats.spec.cjs

Синтетические PNG созданы в Zint 2.16.0. Для запуска тестов Zint не нужен.
Чтобы повторить генерацию, выполните из корня проекта

```sh
cd checks/fixtures
/usr/bin/zint -b EANX --scale=3 --notext -d '4006381333931' -o ean13.png
/usr/bin/zint -b DATAMATRIX --scale=8 -w 4 --vwhitesp=4 --gs1 -d '[01]09506000134352[21]TEST42' -o gs1.png
/usr/bin/zint -b DATAMATRIX --scale=8 -w 4 --vwhitesp=4 --rotate=90 -d 'Hookah Scan 42' -o text-90.png
```

В GS1 Data Matrix квадратные скобки обозначают идентификаторы для Zint.
В результате сканирования после AI 01 идут ровно 14 цифр GTIN, затем AI 21
и серийный номер TEST42. Разделитель GS не нужен, поскольку AI 01 имеет
фиксированную длину, а AI 21 завершает код. Оба режима возвращают строку
без начального FNC1 и без скобок. Обычный текстовый Data Matrix повёрнут на 90°.
