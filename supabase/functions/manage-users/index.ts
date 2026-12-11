import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': 'https://tariqaati.github.io',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
}

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders })

const requiredEnv = (name: string) => {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Missing environment variable: ${name}`)
  return value
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  try {
    const supabaseUrl = requiredEnv('SUPABASE_URL')
    const anonKey = requiredEnv('SUPABASE_ANON_KEY')
    const serviceRoleKey = requiredEnv('SUPABASE_SERVICE_ROLE_KEY')
    const authorization = request.headers.get('Authorization')
    const token = authorization?.replace(/^Bearer\s+/i, '').trim()
    if (!token) return json({ error: 'missing_authorization', message: 'يجب تسجيل الدخول أولاً.' }, 401)

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const { data: authData, error: authError } = await userClient.auth.getUser(token)
    if (authError || !authData.user) return json({ error: 'invalid_session', message: 'جلسة الدخول غير صالحة.' }, 401)

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const { data: requester, error: requesterError } = await adminClient
      .from('profiles')
      .select('id, role, status')
      .eq('id', authData.user.id)
      .maybeSingle()
    if (requesterError) throw requesterError
    if (!requester || requester.role !== 'admin' || requester.status !== 'active') {
      return json({ error: 'forbidden', message: 'هذه العملية متاحة لمسؤول نشط فقط.' }, 403)
    }

    const payload = await request.json() as {
      action?: 'create' | 'update' | 'delete'
      id?: string
      email?: string
      password?: string
      first_name?: string
      last_name?: string
      birth_date?: string | null
      role?: 'admin' | 'user'
      status?: 'active' | 'suspended'
    }
    const action = payload.action

    if (action === 'create') {
      if (!payload.email || !payload.password || payload.password.length < 6) {
        return json({ error: 'invalid_input', message: 'البريد وكلمة المرور (٦ أحرف على الأقل) مطلوبان.' }, 400)
      }
      const { data, error } = await adminClient.auth.admin.createUser({
        email: payload.email.trim().toLowerCase(),
        password: payload.password,
        email_confirm: true,
        user_metadata: {
          first_name: payload.first_name ?? '',
          last_name: payload.last_name ?? '',
          birth_date: payload.birth_date ?? '',
        },
      })
      if (error) throw error
      if (!data.user) throw new Error('تعذر إنشاء المستخدم.')
      const { data: profile, error: profileError } = await adminClient
        .from('profiles')
        .update({
          first_name: payload.first_name ?? '',
          last_name: payload.last_name ?? '',
          birth_date: payload.birth_date || null,
          role: payload.role ?? 'user',
          status: payload.status ?? 'active',
          updated_at: new Date().toISOString(),
        })
        .eq('id', data.user.id)
        .select('*')
        .single()
      if (profileError) throw profileError
      return json({ profile })
    }

    if (!payload.id) return json({ error: 'missing_id', message: 'معرّف المستخدم مطلوب.' }, 400)
    if (payload.id === authData.user.id && (action === 'delete' || payload.status === 'suspended' || payload.role === 'user')) {
      return json({ error: 'self_lockout', message: 'لا يمكنك حذف حسابك أو إيقافه أو إزالة صلاحية مسؤوليتك.' }, 400)
    }

    if (action === 'delete') {
      const { error } = await adminClient.auth.admin.deleteUser(payload.id)
      if (error) throw error
      return json({ success: true })
    }

    if (action === 'update') {
      const { data: updatedAuth, error: authUpdateError } = await adminClient.auth.admin.updateUserById(payload.id, {
        ...(payload.email ? { email: payload.email.trim().toLowerCase() } : {}),
        ...(payload.password ? { password: payload.password } : {}),
        user_metadata: {
          first_name: payload.first_name ?? '',
          last_name: payload.last_name ?? '',
          birth_date: payload.birth_date ?? '',
        },
      })
      if (authUpdateError) throw authUpdateError
      const { data: profile, error: profileError } = await adminClient
        .from('profiles')
        .update({
          ...(payload.email ? { email: payload.email.trim().toLowerCase() } : {}),
          ...(payload.first_name !== undefined ? { first_name: payload.first_name } : {}),
          ...(payload.last_name !== undefined ? { last_name: payload.last_name } : {}),
          ...(payload.birth_date !== undefined ? { birth_date: payload.birth_date || null } : {}),
          ...(payload.role ? { role: payload.role } : {}),
          ...(payload.status ? { status: payload.status } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', payload.id)
        .select('*')
        .single()
      if (profileError) throw profileError
      return json({ profile, user: updatedAuth.user })
    }

    return json({ error: 'invalid_action', message: 'العملية غير معروفة.' }, 400)
  } catch (error) {
    console.error(error)
    return json({ error: 'server_error', message: error instanceof Error ? error.message : 'حدث خطأ غير متوقع.' }, 500)
  }
})
