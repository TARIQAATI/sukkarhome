-- سُكّر هوم: ملفات المستخدمين والصلاحيات
-- نفّذ هذا الملف بعد إنشاء حساب tarq422@gmail.com في Authentication > Users.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  first_name text not null default '',
  last_name text not null default '',
  birth_date date,
  role text not null default 'user' check (role in ('admin', 'user')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists profiles_email_idx on public.profiles (lower(email));

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and status = 'active'
  );
$$;

grant execute on function public.is_admin() to authenticated;

alter table public.profiles enable row level security;

drop policy if exists "Users can read their own profile" on public.profiles;
drop policy if exists "Users can update their own profile" on public.profiles;
drop policy if exists "Admins can manage profiles" on public.profiles;

create policy "Users can read their own profile"
on public.profiles for select to authenticated
using (id = auth.uid() or public.is_admin());

create policy "Users can update their own profile"
on public.profiles for update to authenticated
using (id = auth.uid() or public.is_admin())
with check (id = auth.uid() or public.is_admin());

create policy "Admins can manage profiles"
on public.profiles for all to authenticated
using (public.is_admin())
with check (public.is_admin());

grant select, insert, update, delete on public.profiles to authenticated;

grant usage on schema public to authenticated;

-- حماية إضافية: المستخدم العادي لا يستطيع تغيير دوره أو حالته أو بريده
-- حتى لو أرسل طلب UPDATE مباشرة إلى Supabase.
create or replace function public.protect_profile_security_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and old.id = auth.uid() and not public.is_admin() then
    new.email = old.email;
    new.role = old.role;
    new.status = old.status;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_security_fields on public.profiles;
create trigger protect_profile_security_fields
before update on public.profiles
for each row execute function public.protect_profile_security_fields();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, first_name, last_name, birth_date)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'first_name', ''),
    coalesce(new.raw_user_meta_data ->> 'last_name', ''),
    nullif(new.raw_user_meta_data ->> 'birth_date', '')::date
  )
  on conflict (id) do update set
    email = excluded.email,
    first_name = excluded.first_name,
    last_name = excluded.last_name,
    birth_date = excluded.birth_date,
    updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- إنشاء ملفات للمستخدمين الموجودين مسبقًا.
insert into public.profiles (id, email, first_name, last_name, birth_date)
select
  id,
  coalesce(email, ''),
  coalesce(raw_user_meta_data ->> 'first_name', ''),
  coalesce(raw_user_meta_data ->> 'last_name', ''),
  nullif(raw_user_meta_data ->> 'birth_date', '')::date
from auth.users
on conflict (id) do update set
  email = excluded.email,
  updated_at = now();

-- تعيين المسؤول الأول. إذا لم يظهر صف، أنشئ الحساب أولًا ثم أعد تشغيل هذا السطر.
update public.profiles
set role = 'admin', status = 'active', updated_at = now()
where lower(email) = lower('tarq422@gmail.com');

-- منع المستخدم الموقوف من قراءة أو تعديل السجلات.
drop policy if exists "Users can read their own glucose readings" on public.glucose_readings;
drop policy if exists "Users can insert their own glucose readings" on public.glucose_readings;
drop policy if exists "Users can update their own glucose readings" on public.glucose_readings;
drop policy if exists "Users can delete their own glucose readings" on public.glucose_readings;

create policy "Users can read their own glucose readings"
on public.glucose_readings for select to authenticated
using (auth.uid() = user_id and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active'));

create policy "Users can insert their own glucose readings"
on public.glucose_readings for insert to authenticated
with check (auth.uid() = user_id and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active'));

create policy "Users can update their own glucose readings"
on public.glucose_readings for update to authenticated
using (auth.uid() = user_id and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active'))
with check (auth.uid() = user_id and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active'));

create policy "Users can delete their own glucose readings"
on public.glucose_readings for delete to authenticated
using (auth.uid() = user_id and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active'));
