import { supabase } from './supabase'

export type CloudReading = {
  id: string
  date: string
  time: string
  value: number
  meal: string
  foodType: string
  carbs: string
  tag: 'صيام' | 'قبل الطعام' | 'بعد الطعام'
  notes: string
  source?: string
}

type CloudRow = {
  id: string
  user_id: string
  measured_date: string
  measured_time: string
  glucose_value: number
  meal: string
  food_type: string
  carbs: string
  reading_tag: CloudReading['tag']
  notes: string
  source: string | null
}

function requireSupabase() {
  if (!supabase) {
    throw new Error('Supabase غير مهيأ. أضف VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY.')
  }
  return supabase
}

function isValidCloudTime(value: string) {
  const match = value.match(/^(\d{2}):(\d{2})$/)
  if (!match) return false
  const hour = Number(match[1])
  const minute = Number(match[2])
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
}

export async function signUp(email: string, password: string, profile: { firstName: string; lastName: string; birthDate: string }) {
  const client = requireSupabase()
  return client.auth.signUp({
    email,
    password,
    options: { data: { first_name: profile.firstName, last_name: profile.lastName, birth_date: profile.birthDate } },
  })
}

export async function signIn(email: string, password: string) {
  const client = requireSupabase()
  return client.auth.signInWithPassword({ email, password })
}

export async function signOut() {
  const client = requireSupabase()
  return client.auth.signOut()
}

export async function requestPasswordReset(email: string) {
  const client = requireSupabase()
  return client.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}${window.location.pathname}`,
  })
}

export async function updatePassword(password: string) {
  const client = requireSupabase()
  return client.auth.updateUser({ password })
}

export async function updateProfile(profile: { firstName: string; lastName: string; birthDate: string }) {
  const client = requireSupabase()
  return client.auth.updateUser({ data: { first_name: profile.firstName, last_name: profile.lastName, birth_date: profile.birthDate } })
}

function toCloudRow(reading: CloudReading, userId: string): CloudRow {
  return {
    id: reading.id,
    user_id: userId,
    measured_date: reading.date,
    measured_time: reading.time,
    glucose_value: reading.value,
    meal: reading.meal,
    food_type: reading.foodType,
    carbs: reading.carbs,
    reading_tag: reading.tag,
    notes: reading.notes,
    source: reading.source ?? null,
  }
}

function fromCloudRow(row: CloudRow): CloudReading {
  return {
    id: row.id,
    date: row.measured_date,
    time: row.measured_time.slice(0, 5),
    value: Number(row.glucose_value),
    meal: row.meal,
    foodType: row.food_type,
    carbs: row.carbs,
    tag: row.reading_tag,
    notes: row.notes,
    source: row.source ?? undefined,
  }
}

export async function listMyReadings(): Promise<CloudReading[]> {
  const client = requireSupabase()
  const { data: userResult, error: userError } = await client.auth.getUser()
  if (userError) throw userError
  if (!userResult.user) return []

  const { data, error } = await client
    .from('glucose_readings')
    .select('*')
    .eq('user_id', userResult.user.id)
    .order('measured_date', { ascending: false })
    .order('measured_time', { ascending: false })

  if (error) throw error
  return (data as CloudRow[]).map(fromCloudRow)
}

export async function upsertMyReadings(readings: CloudReading[]) {
  const client = requireSupabase()
  const { data: userResult, error: userError } = await client.auth.getUser()
  if (userError) throw userError
  if (!userResult.user) throw new Error('يجب تسجيل الدخول قبل مزامنة السجلات.')

  // لا ترفع بيانات العرض التجريبية إلى حساب المستخدم.
  const rows = readings
    .filter((reading) => reading.source !== 'تجريبي' && /^\d{4}-\d{2}-\d{2}$/.test(reading.date) && isValidCloudTime(reading.time) && Number.isFinite(reading.value))
    .map((reading) => toCloudRow(reading, userResult.user.id))

  if (rows.length === 0) return []

  const { data, error } = await client
    .from('glucose_readings')
    .upsert(rows, { onConflict: 'id' })
    .select('*')

  if (error) throw new Error(`Supabase ${error.code ?? 'error'}: ${error.message}${error.details ? ` — ${error.details}` : ''}`)
  return (data as CloudRow[]).map(fromCloudRow)
}

export async function deleteMyReading(id: string) {
  const client = requireSupabase()
  const { error } = await client.from('glucose_readings').delete().eq('id', id)
  if (error) throw error
}

export type ProfileRecord = {
  id: string
  email: string
  first_name: string
  last_name: string
  birth_date: string | null
  role: 'admin' | 'user'
  status: 'active' | 'suspended'
  created_at: string
  updated_at: string
}

export async function getMyProfile(): Promise<ProfileRecord | null> {
  const client = requireSupabase()
  const { data: userResult, error: userError } = await client.auth.getUser()
  if (userError) throw userError
  if (!userResult.user) return null

  const { data, error } = await client.from('profiles').select('*').eq('id', userResult.user.id).maybeSingle()
  if (error) throw error
  return data as ProfileRecord | null
}

export async function listProfiles(): Promise<ProfileRecord[]> {
  const client = requireSupabase()
  const { data, error } = await client.from('profiles').select('*').order('created_at', { ascending: false })
  if (error) throw error
  return (data as ProfileRecord[]) ?? []
}

export async function updateManagedProfile(id: string, changes: Pick<ProfileRecord, 'first_name' | 'last_name' | 'birth_date' | 'role' | 'status'>) {
  const client = requireSupabase()
  const { data, error } = await client.from('profiles').update({ ...changes, updated_at: new Date().toISOString() }).eq('id', id).select('*').single()
  if (error) throw error
  return data as ProfileRecord
}

export async function manageUsers(payload: Record<string, unknown>) {
  const client = requireSupabase()
  const { data, error } = await client.functions.invoke('manage-users', { body: payload })
  if (error) throw error
  if (data?.error) throw new Error(data.message ?? 'تعذر تنفيذ عملية إدارة المستخدم.')
  return data as { profile?: ProfileRecord; success?: boolean }
}
