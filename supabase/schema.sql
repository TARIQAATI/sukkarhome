-- سُكّر هوم: جدول قراءات السكر وسياسات العزل بين المستخدمين

create table if not exists public.glucose_readings (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  measured_date date not null,
  measured_time time not null,
  glucose_value numeric(8, 2) not null check (glucose_value >= 0 and glucose_value <= 2000),
  meal text not null default '',
  food_type text not null default '',
  carbs text not null default '',
  reading_tag text not null default 'صيام',
  notes text not null default '',
  source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists glucose_readings_user_date_idx
  on public.glucose_readings (user_id, measured_date desc, measured_time desc);

alter table public.glucose_readings enable row level security;

-- صلاحيات PostgREST الأساسية؛ RLS يحدد الصفوف المسموح بها بعد ذلك.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.glucose_readings to authenticated;

-- إعادة إنشاء السياسات بأمان إذا تم تشغيل الملف أكثر من مرة
 drop policy if exists "Users can read their own glucose readings" on public.glucose_readings;
 drop policy if exists "Users can insert their own glucose readings" on public.glucose_readings;
 drop policy if exists "Users can update their own glucose readings" on public.glucose_readings;
 drop policy if exists "Users can delete their own glucose readings" on public.glucose_readings;

create policy "Users can read their own glucose readings"
on public.glucose_readings
for select
to authenticated
using (auth.uid() = user_id);

create policy "Users can insert their own glucose readings"
on public.glucose_readings
for insert
to authenticated
with check (auth.uid() = user_id);

create policy "Users can update their own glucose readings"
on public.glucose_readings
for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "Users can delete their own glucose readings"
on public.glucose_readings
for delete
to authenticated
using (auth.uid() = user_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_glucose_readings_updated_at on public.glucose_readings;
create trigger set_glucose_readings_updated_at
before update on public.glucose_readings
for each row execute function public.set_updated_at();
