# manage-users Edge Function

وظيفة خلفية لإدارة مستخدمي Supabase Auth من لوحة المسؤول في «سُكّر هوم».

## الحماية

- تقرأ رمز Bearer من جلسة Supabase الحالية.
- تتحقق من المستخدم عبر `auth.getUser()`.
- تتحقق من جدول `public.profiles` أن الدور `admin` والحالة `active`.
- تستخدم `SUPABASE_SERVICE_ROLE_KEY` داخل بيئة Edge Function فقط.
- تمنع المسؤول من حذف نفسه أو إيقاف نفسه أو إزالة صلاحية المسؤول من نفسه.
- لا تضع `SUPABASE_SERVICE_ROLE_KEY` في React أو `.env.production` أو GitHub.

## النشر من Supabase CLI

بعد تثبيت Supabase CLI وتسجيل الدخول:

```bash
supabase login
supabase link --project-ref ycikraigkgddpemocjqi
supabase functions deploy manage-users
```

تتحقق بوابة Supabase من JWT أولاً، ثم تتحقق الوظيفة نفسها من الجلسة ومن كون المستخدم مسؤولاً نشطاً.

في لوحة Supabase افتح:

`Project Settings → Edge Functions → Secrets`

وأضف:

```text
SUPABASE_SERVICE_ROLE_KEY = المفتاح السري للخادم فقط
```

تكون `SUPABASE_URL` و`SUPABASE_ANON_KEY` متاحين عادةً تلقائياً للوظيفة. إذا طلبت لوحة Supabase إضافتهما، استخدم قيم المشروع نفسها، وليس مفتاح `service_role` مكان المفتاح العام.

## العمليات المدعومة

ترسل الواجهة طلب POST إلى الوظيفة مع جلسة المستخدم:

- `action: "create"` مع `email`, `password`, `first_name`, `last_name`, `birth_date`, `role`, `status`.
- `action: "update"` مع `id` والحقول المراد تعديلها.
- `action: "delete"` مع `id`.

بعد النشر، سجّل الخروج ثم الدخول مجدداً في التطبيق، ثم جرّب تعديل مستخدم من صفحة «إدارة المستخدمين».
