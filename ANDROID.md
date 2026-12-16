# نسخة Android لتطبيق سُكّر هوم

تم إنشاء نسخة Android مستقلة باستخدام Capacitor داخل مجلد `android/`. لا تغيّر هذه النسخة كود واجهة الويب؛ بل تستخدم نفس موارد React ونفس Supabase Auth وقاعدة البيانات.

## المتطلبات

- Node.js 22 أو أحدث متوافق مع المشروع.
- Android Studio.
- Android SDK Platform 35 أو أحدث.
- Android SDK Build-Tools.
- Java 17 أو أحدث.

## تجهيز موارد التطبيق

من جذر المشروع:

```bash
pnpm install
pnpm run build:android
pnpm exec cap sync android
```

## فتح المشروع في Android Studio

```bash
pnpm exec cap open android
```

ثم من Android Studio اختر جهازًا فعليًا أو محاكيًا واضغط Run.

## إنشاء APK تجريبي

من مجلد المشروع:

```bash
cd android
./gradlew assembleDebug
```

يظهر الملف هنا:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

## إنشاء APK للإصدار النهائي

يجب إنشاء مفتاح توقيع خاص بالتطبيق من Android Studio ثم اختيار:

```text
Build > Generate Signed App Bundle or APK
```

لا تضع ملف مفتاح التوقيع أو كلمات مروره داخل GitHub.

## ملاحظات مهمة

- معرّف التطبيق: `com.tariqaati.sukkarhome`
- اسم التطبيق: `سُكّر هوم`
- يتم استخدام نفس حسابات Supabase والسجلات السحابية الموجودة في نسخة الويب.
- الكاميرا واستيراد الملفات يعملان عبر واجهة WebView الخاصة بـ Capacitor.
- بناء الويب المعتاد يبقى عبر `pnpm build` ولا يتغير.
