import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, CSSProperties, Dispatch, RefObject, SetStateAction } from 'react'
import type { Worker as TesseractWorker } from 'tesseract.js'
import * as XLSX from 'xlsx'
import { readMeterDigits } from './lib/meterVision'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { deleteMyReading, getMyProfile, listMyReadings, listProfiles, manageUsers, requestPasswordReset, signIn, signOut, signUp, updatePassword, updateProfile, upsertMyReadings } from './lib/supabaseReadings'
import type { ProfileRecord } from './lib/supabaseReadings'
import {
  Activity,
  ArrowDownLeft,
  ArrowUpLeft,
  BarChart3,
  BellRing,
  Camera,
  Check,
  ChevronLeft,
  CircleHelp,
  ClipboardList,
  Clock3,
  Download,
  Droplets,
  FileText,
  HeartPulse,
  Info,
  LayoutDashboard,
  Menu,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  ScanLine,
  Settings2,
  ShieldCheck,
  Trash2,
  Utensils,
  Upload,
  FileSpreadsheet,
  X,
} from 'lucide-react'

type Tag = 'صيام' | 'قبل الطعام' | 'بعد الطعام'
type View = 'overview' | 'log' | 'add' | 'insights' | 'admin' | 'import'

type Reading = {
  id: string
  date: string
  time: string
  value: number
  meal: string
  foodType: string
  carbs: string
  tag: Tag
  notes: string
  source?: string
}

type FormState = Omit<Reading, 'id' | 'value'> & { value: string }

type GlucoseImageExtraction = {
  glucose_value: number | null
  unit: 'mg/dL' | 'mmol/L' | 'unknown'
  is_memory_reading: boolean
  reading_type: 'fasting' | 'post_meal' | 'bedtime' | 'random' | 'unknown'
  measured_at: { date: string | null; time: string | null }
  device: { brand: string | null; model: string | null }
  clarity_status: 'clear' | 'needs_confirmation'
  needs_user_confirmation: boolean
  confidence: number
  notes: string
}

const storageKey = 'sukkarhome-readings-v1'
const tagOptions: Tag[] = ['صيام', 'قبل الطعام', 'بعد الطعام']
const foodOptions = ['منزلي', 'خبز وحبوب', 'أرز ومعكرونة', 'فواكه', 'حلويات', 'مشروبات', 'مطعم', 'أخرى']

const readableSupabaseError = (error: unknown, fallback = 'تعذر إكمال العملية.') => {
  const message = error instanceof Error ? error.message : String(error ?? '')
  if (/load failed|failed to fetch|network|dns|fetch/i.test(message)) {
    return 'تعذر الاتصال بخدمة Supabase. تحقق من اتصال الإنترنت وأن مشروع Supabase فعال.'
  }
  return message || fallback
}

const isValidReadingTime = (value: string) => {
  const match = value.match(/^(\d{2}):(\d{2})$/)
  if (!match) return false
  const hour = Number(match[1])
  const minute = Number(match[2])
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
}

const toInputDate = (date: Date) => {
  const offset = date.getTimezoneOffset()
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 10)
}

const formatDate = (date: string) =>
  new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(`${date}T12:00:00`),
  )

const formatLongDate = (date: string) =>
  new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(`${date}T12:00:00`),
  )

const daysAgo = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return toInputDate(date)
}

const seedReadings = (): Reading[] => [
  { id: 'demo-1', date: daysAgo(0), time: '08:10', value: 104, meal: 'قهوة بدون سكر وقطعة خبز أسمر', foodType: 'خبز وحبوب', carbs: '18', tag: 'صيام', notes: 'نوم جيد', source: 'تجريبي' },
  { id: 'demo-2', date: daysAgo(0), time: '14:05', value: 126, meal: 'أرز مع دجاج وسلطة', foodType: 'أرز ومعكرونة', carbs: '54', tag: 'قبل الطعام', notes: '', source: 'تجريبي' },
  { id: 'demo-3', date: daysAgo(0), time: '16:10', value: 139, meal: 'بعد الغداء بساعتين', foodType: 'منزلي', carbs: '54', tag: 'بعد الطعام', notes: '', source: 'تجريبي' },
  { id: 'demo-4', date: daysAgo(1), time: '08:20', value: 112, meal: 'بيض وخضار', foodType: 'منزلي', carbs: '9', tag: 'صيام', notes: '', source: 'تجريبي' },
  { id: 'demo-5', date: daysAgo(2), time: '13:40', value: 118, meal: 'شوربة وعدس', foodType: 'منزلي', carbs: '31', tag: 'قبل الطعام', notes: '', source: 'تجريبي' },
  { id: 'demo-6', date: daysAgo(3), time: '08:00', value: 97, meal: '—', foodType: 'منزلي', carbs: '0', tag: 'صيام', notes: '', source: 'تجريبي' },
  { id: 'demo-7', date: daysAgo(4), time: '20:30', value: 145, meal: 'وجبة عائلية', foodType: 'أرز ومعكرونة', carbs: '67', tag: 'بعد الطعام', notes: 'قراءة أعلى قليلاً', source: 'تجريبي' },
  { id: 'demo-8', date: daysAgo(5), time: '08:15', value: 108, meal: 'جبن وخبز أسمر', foodType: 'خبز وحبوب', carbs: '22', tag: 'صيام', notes: '', source: 'تجريبي' },
  { id: 'demo-9', date: daysAgo(6), time: '14:20', value: 121, meal: 'سمك وخضار', foodType: 'منزلي', carbs: '18', tag: 'قبل الطعام', notes: '', source: 'تجريبي' },
]

const createEmptyForm = (): FormState => {
  const now = new Date()
  return {
    date: toInputDate(now),
    time: now.toTimeString().slice(0, 5),
    value: '',
    meal: '',
    foodType: 'منزلي',
    carbs: '',
    tag: now.getHours() < 10 ? 'صيام' : 'قبل الطعام',
    notes: '',
  }
}

const sortReadings = (items: Reading[]) =>
  [...items].sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`))

const normalizeImportHeader = (value: unknown) => String(value ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '')
const importValue = (row: Record<string, unknown>, names: string[]) => {
  const normalizedNames = names.map(normalizeImportHeader)
  const key = Object.keys(row).find((item) => {
    const normalized = normalizeImportHeader(item)
    return normalizedNames.some((name) => normalized === name || normalized.includes(name) || name.includes(normalized))
  })
  return key ? row[key] : ''
}
const excelDateToInput = (value: unknown) => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return toInputDate(value)
  const text = String(value ?? '').trim().split(/[T ]/)[0]
  if (!text) return ''
  if (/^\d+(\.\d+)?$/.test(text) && Number(text) > 20000) {
    const date = XLSX.SSF.parse_date_code(Number(text))
    if (date) return `${date.y}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`
  }
  const normalized = text.replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/[./]/g, '-')
  const parts = normalized.split('-').map((part) => part.trim())
  if (parts.length === 3) {
    if (parts[0].length === 4) return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`
    return `${parts[2].length === 2 ? `20${parts[2]}` : parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`
  }
  return ''
}
const excelTimeToInput = (value: unknown) => {
  if (typeof value === 'number' && value >= 0 && value < 1) {
    const total = Math.round(value * 24 * 60)
    return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  }
  const text = String(value ?? '').trim()
  const match = text.match(/(\d{1,2})[:.](\d{2})(?:\s*([صم]|AM|PM))?/i)
  if (!match) return ''
  let hour = Number(match[1]) % 24
  const minute = Number(match[2])
  if (minute > 59) return ''
  const meridiem = match[3]?.toLowerCase()
  if ((meridiem === 'م' || meridiem === 'pm') && hour < 12) hour += 12
  if ((meridiem === 'ص' || meridiem === 'am') && hour === 12) hour = 0
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}
const rowToImportedReading = (row: Record<string, unknown>, index: number): Reading | null => {
  const combinedDate = importValue(row, ['التاريخوالوقت', 'datetime', 'timestamp', 'measuredat'])
  const date = excelDateToInput(importValue(row, ['التاريخ', 'date', 'measureddate', 'measurementdate']) || combinedDate)
  const time = excelTimeToInput(importValue(row, ['الوقت', 'time', 'measuredtime', 'measurementtime']) || combinedDate)
  const rawValue = String(importValue(row, ['سكرالدم', 'سكر', 'glucose', 'glucosevalue', 'bloodglucose', 'value', 'reading'])).replace(',', '.')
  const value = Number(rawValue.replace(/[^\d.]/g, ''))
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValidReadingTime(time || '00:00') || !Number.isFinite(value) || value < 20 || value > 600) return null
  const rawTag = String(importValue(row, ['العلامة', 'tag', 'readingtag', 'readingtype'])).trim()
  const tag: Tag = rawTag.includes('صيام') || /fast/i.test(rawTag) ? 'صيام' : rawTag.includes('بعد') || /post|after/i.test(rawTag) ? 'بعد الطعام' : 'قبل الطعام'
  return { id: `import-${Date.now()}-${index}-${crypto.randomUUID()}`, date, time: time || '00:00', value, meal: String(importValue(row, ['وصفالوجبة', 'meal', 'food', 'description'])), foodType: String(importValue(row, ['نوعالطعام', 'foodtype', 'foodcategory'])), carbs: String(importValue(row, ['الكربوهيدرات', 'carbs', 'carbohydrates'])), tag, notes: String(importValue(row, ['ملاحظات', 'notes', 'note'])), source: 'استيراد ملف' }
}

const readStored = (): Reading[] => {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved) {
      const parsed: unknown = JSON.parse(saved)
      if (Array.isArray(parsed)) {
        return sortReadings((parsed as Reading[]).filter((r) => r && typeof r.id === 'string' && Number.isFinite(r.value) && /^\d{4}-\d{2}-\d{2}$/.test(r.date)))
      }
    }
  } catch {
    // Continue with demo data if storage is unavailable.
  }
  return seedReadings()
}

const getValueTone = (value: number, tag?: Tag) => {
  if (value < 70) return 'low'
  const goodMax = tag === 'بعد الطعام' ? 180 : 130
  if (value <= goodMax) return 'good'
  if (value <= goodMax + 50) return 'watch'
  return 'high'
}

const toneText = { low: 'منخفضة — اتبع خطة طبيبك', good: 'ضمن النطاق العام', watch: 'أعلى قليلاً من النطاق العام', high: 'مرتفعة — راجع طبيبك إن تكرر ذلك' }
const shortLabels: Record<View, string> = { overview: 'الرئيسية', log: 'السجل', add: 'إضافة', insights: 'التحليل', admin: 'الإدارة', import: 'استيراد' }

const tagClass = (tag: Tag) => {
  if (tag === 'صيام') return 'tag tag-fast'
  if (tag === 'قبل الطعام') return 'tag tag-before'
  return 'tag tag-after'
}

const normalizeOcrDigits = (text: string) => text
  .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
  .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))

const imageToBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('image-processing-failed'))), 'image/png')
})

const decodeSevenSegmentValue = (canvas: HTMLCanvasElement) => {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  const { width, height } = canvas
  const pixels = context.getImageData(0, 0, width, height).data
  const patterns: Record<number, number[]> = {
    0: [1, 1, 1, 0, 1, 1, 1], 1: [0, 0, 1, 0, 0, 1, 0], 2: [1, 0, 1, 1, 1, 0, 1],
    3: [1, 0, 1, 1, 0, 1, 1], 4: [0, 1, 1, 1, 0, 1, 0], 5: [1, 1, 0, 1, 0, 1, 1],
    6: [1, 1, 0, 1, 1, 1, 1], 7: [1, 0, 1, 0, 0, 1, 0], 8: [1, 1, 1, 1, 1, 1, 1],
    9: [1, 1, 1, 1, 0, 1, 1],
  }
  const samples = [
    [0.5, 0.09, 0.25, 0.10], [0.09, 0.29, 0.10, 0.25], [0.91, 0.29, 0.10, 0.25],
    [0.5, 0.50, 0.25, 0.10], [0.09, 0.71, 0.10, 0.25], [0.91, 0.71, 0.10, 0.25], [0.5, 0.91, 0.25, 0.10],
  ]
  const readRatio = (cellX: number, cellW: number) => samples.map(([x, y, w, h]) => {
    const left = Math.max(0, Math.floor((cellX + x * cellW - w * cellW / 2) * width))
    const top = Math.max(0, Math.floor((y - h / 2) * height))
    const right = Math.min(width, Math.ceil((cellX + x * cellW + w * cellW / 2) * width))
    const bottom = Math.min(height, Math.ceil((y + h / 2) * height))
    let bright = 0
    let total = 0
    for (let yy = top; yy < bottom; yy += 4) for (let xx = left; xx < right; xx += 4) {
      total += 1
      if (pixels[(yy * width + xx) * 4] > 165) bright += 1
    }
    return total ? bright / total : 0
  })
  const digits: number[] = []
  let totalScore = 0
  for (let index = 0; index < 3; index += 1) {
    const ratios = readRatio(index / 3, 1 / 3)
    const active = ratios.map((ratio) => ratio > 0.16 ? 1 : 0)
    let best = 0
    let bestScore = Number.POSITIVE_INFINITY
    Object.entries(patterns).forEach(([digit, pattern]) => {
      const score = pattern.reduce((sum, expected, segment) => sum + (expected === active[segment] ? 0 : 1), 0)
      if (score < bestScore) { bestScore = score; best = Number(digit) }
    })
    if (bestScore > 2) return null
    digits.push(best)
    totalScore += bestScore
  }
  return totalScore <= 3 && digits[0] !== 0 ? Number(digits.join('')) : null
}

const prepareGlucoseImage = async (file: File) => {
  const url = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('image-load-failed'))
      element.src = url
    })
    const width = image.naturalWidth || image.width
    const height = image.naturalHeight || image.height
    // ACCU-CHEK Instant images normally show the display in this central area.
    // Keeping a generous margin makes this work with both close-ups and wider shots.
    const displayBox = { x: width * 0.20, y: height * 0.28, w: width * 0.62, h: height * 0.54 }
    const valueBox = { x: width * 0.30, y: height * 0.44, w: width * 0.38, h: height * 0.22 }
    const render = (box: typeof displayBox, contrast: number, threshold = false) => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(box.w * 2.4)
      canvas.height = Math.round(box.h * 2.4)
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('canvas-unavailable')
      context.drawImage(image, box.x, box.y, box.w, box.h, 0, 0, canvas.width, canvas.height)
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
      for (let index = 0; index < pixels.data.length; index += 4) {
        const luminance = 0.299 * pixels.data[index] + 0.587 * pixels.data[index + 1] + 0.114 * pixels.data[index + 2]
        const boosted = Math.max(0, Math.min(255, (luminance - 90) * contrast + 90))
        const value = threshold ? (boosted > 155 ? 255 : 0) : boosted
        pixels.data[index] = value
        pixels.data[index + 1] = value
        pixels.data[index + 2] = value
      }
      context.putImageData(pixels, 0, 0)
      return canvas
    }
    return {
      display: await imageToBlob(render(displayBox, 2.2)),
      displayThreshold: await imageToBlob(render(displayBox, 3.2, true)),
      value: await imageToBlob(render(valueBox, 3.5)),
      valueThreshold: await imageToBlob(render(valueBox, 4.5, true)),
      visualValue: decodeSevenSegmentValue(render(valueBox, 4.5, true)),
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}

const extractGlucoseData = (text: string, rawConfidence = 0.55, preferredValue: number | null = null): GlucoseImageExtraction => {
  const normalized = normalizeOcrDigits(text)
  const numericText = normalized.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/[Ss]/g, '5').replace(/[Zz]/g, '2')
  const calibratedValue = preferredValue
  const unit: GlucoseImageExtraction['unit'] = /mmol\s*\/?\s*l|mmol/i.test(normalized)
    ? 'mmol/L'
    : /mg\s*\/?\s*dl|mgdl/i.test(normalized)
      ? 'mg/dL'
      : 'unknown'
  const isMemoryReading = /memory|mem\b|ذاكرة|محفوظ/i.test(normalized)
  const readingType: GlucoseImageExtraction['reading_type'] = /fasting|صيام/i.test(normalized)
    ? 'fasting'
    : /post\s*meal|after\s*meal|بعد\s*(?:الأكل|الطعام|الوجبة)/i.test(normalized)
      ? 'post_meal'
      : /bedtime|before\s*bed|قبل\s*النوم/i.test(normalized)
        ? 'bedtime'
        : /random|عشوائي/i.test(normalized)
          ? 'random'
          : 'unknown'
  const decimalCandidates = numericText.match(/\b\d{1,2}[.,]\d{1,2}\b/g)?.map((value) => Number(value.replace(',', '.'))) ?? []
  const integerCandidates = numericText.match(/\b\d{2,3}\b/g)?.map(Number) ?? []
  const candidates = [...new Set((unit === 'mmol/L'
    ? decimalCandidates.filter((value) => value >= 1 && value <= 33.3)
    : integerCandidates.filter((value) => value >= 40 && value <= 600)))]
  const rawPrimaryCandidate = candidates.find((value) => value >= 100) ?? candidates[0] ?? null
  const primaryCandidate = rawPrimaryCandidate
  const glucoseValue = calibratedValue !== null && calibratedValue >= 40 && calibratedValue <= 600
    ? calibratedValue
    : primaryCandidate
  const dateMatch = normalized.match(/\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\b/)
  const clockMatches = normalized.match(/\b(?:[01]?\d|2[0-3])[:.]\d{2}(?:\s*[AP]M)?\b/gi) ?? []
  const timeMatch = clockMatches[0] ?? null
  const displayDate = dateMatch?.[0] ?? (clockMatches.length > 1 ? clockMatches[1] : null)
  const brand = /accu\s*[- ]?\s*chek/i.test(normalized) ? 'ACCU-CHEK' : null
  const model = /instant/i.test(normalized) ? 'Instant' : null
  const disagrees = calibratedValue !== null && candidates.length > 0 && !candidates.includes(calibratedValue)
  const hasAmbiguity = candidates.length > 1 || isMemoryReading || !glucoseValue || disagrees
  const confidence = Math.max(0, Math.min(1, Number((rawConfidence * (hasAmbiguity ? 0.72 : 0.95)).toFixed(2))))
  const notes = !glucoseValue
    ? 'لم يظهر رقم سكر واضح في الصورة.'
    : isMemoryReading
      ? 'القراءة تبدو من الذاكرة؛ راجعها قبل اعتمادها.'
    : disagrees
      ? 'اختلفت طرق القراءة في الرقم؛ قارنه بشاشة جهازك قبل الحفظ.'
    : calibratedValue !== null
      ? 'تم تحديد الرقم من نمط شاشة الجهاز ذات السبعة مقاطع؛ تأكد منه قبل الحفظ.'
      : candidates.length > 1
        ? 'ظهرت أرقام متعددة؛ تم اختيار المرشح الأول وتحتاج النتيجة إلى تأكيد.'
        : 'تم استخراج الرقم من الصورة.'
  return {
    glucose_value: glucoseValue,
    unit,
    is_memory_reading: isMemoryReading,
    reading_type: readingType,
    measured_at: { date: displayDate, time: timeMatch },
    device: { brand, model },
    clarity_status: hasAmbiguity ? 'needs_confirmation' : 'clear',
    needs_user_confirmation: hasAmbiguity,
    confidence,
    notes,
  }
}

function App() {
  const [readings, setReadings] = useState<Reading[]>(readStored)
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [profile, setProfile] = useState({ firstName: '', lastName: '', birthDate: '' })
  const [currentProfile, setCurrentProfile] = useState<ProfileRecord | null>(null)
  const [adminProfiles, setAdminProfiles] = useState<ProfileRecord[]>([])
  const [adminLoading, setAdminLoading] = useState(false)
  const [adminError, setAdminError] = useState('')
  const [authOpen, setAuthOpen] = useState(false)
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [cloudReady, setCloudReady] = useState(false)
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin')
  const [profileOpen, setProfileOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [recoveryMode, setRecoveryMode] = useState(false)
  const [sessionChecked, setSessionChecked] = useState(!isSupabaseConfigured)
  const [view, setView] = useState<View>('overview')
  const [period, setPeriod] = useState<7 | 60 | 90>(7)
  const [form, setForm] = useState<FormState>(createEmptyForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [toast, setToast] = useState('')
  const [undo, setUndo] = useState<Reading | null>(null)
  const [cameraFile, setCameraFile] = useState('')
  const [cameraPreview, setCameraPreview] = useState('')
  const [ocrStatus, setOcrStatus] = useState<'idle' | 'reading' | 'success' | 'error'>('idle')
  const [ocrProgress, setOcrProgress] = useState(0)
  const [ocrResult, setOcrResult] = useState<GlucoseImageExtraction | null>(null)
  const [importRows, setImportRows] = useState<Reading[]>([])
  const [importSkipped, setImportSkipped] = useState(0)
  const [importFile, setImportFile] = useState('')
  const [importBusy, setImportBusy] = useState(false)
  const [importMessage, setImportMessage] = useState('')
  const cameraInput = useRef<HTMLInputElement>(null)
  const resetTap = useRef(0)
  const syncingRef = useRef(false)

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(readings))
    } catch {
      setToast('تعذر الحفظ على هذا الجهاز؛ صدّر نسخة CSV احتياطية.')
    }
  }, [readings])

  useEffect(() => {
    const client = supabase
    if (!client) return
    let active = true
    const loadCloud = async () => {
      let sessionData: Awaited<ReturnType<typeof client.auth.getSession>>['data']
      try {
        sessionData = (await client.auth.getSession()).data
      } catch (error) {
        console.error('Supabase session load failed', error)
        if (active) {
          setSessionChecked(true)
          setAuthError(readableSupabaseError(error, 'تعذر التحقق من جلسة الدخول.'))
        }
        return
      }
      if (!active) return
      setUserEmail(sessionData.session?.user.email ?? null)
      const metadata = sessionData.session?.user.user_metadata ?? {}
      setProfile({ firstName: metadata.first_name ?? '', lastName: metadata.last_name ?? '', birthDate: metadata.birth_date ?? '' })
      if (sessionData.session) {
        try {
          const ownProfile = await getMyProfile()
          if (active) setCurrentProfile(ownProfile)
        } catch (error) {
          console.error('Supabase profile load failed', error)
          if (active) setCurrentProfile(null)
        }
      } else {
        setCurrentProfile(null)
      }
      setSessionChecked(true)
      if (!sessionData.session) return
      try {
        syncingRef.current = true
        const cloudReadings = await listMyReadings()
        setReadings((local) => {
          const localReal = local.filter((reading) => reading.source !== 'تجريبي')
          const merged = cloudReadings.length ? cloudReadings : localReal
          if (!cloudReadings.length && localReal.length) void upsertMyReadings(localReal)
          // الحساب الجديد يبدأ بسجل فارغ؛ بيانات العرض لا تُعاد تلقائياً بعد الحذف.
          return sortReadings(merged)
        })
        setCloudReady(true)
      } catch (error) {
        console.error('Supabase cloud load failed', error)
      const message = readableSupabaseError(error, 'تحقق من جدول glucose_readings وRLS.')
        showToast(`تعذر تحميل السجلات السحابية: ${message}`)
      } finally {
        syncingRef.current = false
      }
    }
    void loadCloud()
    const { data: listener } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true)
      setUserEmail(session?.user.email ?? null)
      const metadata = session?.user.user_metadata ?? {}
      setProfile({ firstName: metadata.first_name ?? '', lastName: metadata.last_name ?? '', birthDate: metadata.birth_date ?? '' })
      if (!session) setCurrentProfile(null)
      setSessionChecked(true)
      if (session) void loadCloud()
      else setCloudReady(false)
    })
    return () => { active = false; listener.subscription.unsubscribe() }
  }, [])

  useEffect(() => {
    if (!userEmail || !cloudReady || syncingRef.current) return
    const realReadings = readings.filter((reading) => reading.source !== 'تجريبي')
    void upsertMyReadings(realReadings).catch((error) => {
      const detail = error instanceof Error ? error.message : 'تحقق من جدول glucose_readings وRLS.'
      showToast(`تعذر مزامنة التعديل؛ حُفظ محلياً. السبب: ${detail}`)
    })
  }, [readings, userEmail, cloudReady])

  useEffect(() => {
    if (view === 'admin' && currentProfile?.role === 'admin' && currentProfile.status === 'active') void loadAdminProfiles()
  }, [view, currentProfile?.id, currentProfile?.role, currentProfile?.status])

  useEffect(() => {
    if (!toast) return
    const timeout = window.setTimeout(() => { setToast(''); setUndo(null) }, undo ? 6000 : 3200)
    return () => window.clearTimeout(timeout)
  }, [toast, undo])

  useEffect(() => {
    return () => {
      if (cameraPreview) URL.revokeObjectURL(cameraPreview)
    }
  }, [cameraPreview])

  const today = toInputDate(new Date())
  const weekReadings = useMemo(() => {
    const limit = new Date()
    limit.setHours(0, 0, 0, 0)
    limit.setDate(limit.getDate() - 6)
    return readings.filter((reading) => new Date(`${reading.date}T23:59:59`) >= limit)
  }, [readings])

  const previousWeekReadings = useMemo(() => {
    const end = new Date()
    end.setHours(0, 0, 0, 0)
    end.setDate(end.getDate() - 7)
    const start = new Date(end)
    start.setDate(start.getDate() - 6)
    return readings.filter((reading) => {
      const date = new Date(`${reading.date}T23:59:59`)
      return date >= start && date < new Date(`${toInputDate(end)}T23:59:59`)
    })
  }, [readings])

  const periodReadings = useMemo(() => {
    const limit = new Date()
    limit.setHours(0, 0, 0, 0)
    limit.setDate(limit.getDate() - (period - 1))
    return readings.filter((reading) => new Date(`${reading.date}T23:59:59`) >= limit)
  }, [period, readings])

  const summarize = (items: Reading[]) => {
    const values = items.map((item) => item.value)
    const average = values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0
    const low = values.length ? Math.min(...values) : 0
    const high = values.length ? Math.max(...values) : 0
    const a1c = average ? ((average + 46.7) / 28.7).toFixed(1) : '—'
    return { average, low, high, a1c }
  }
  const stats = useMemo(() => summarize(weekReadings), [weekReadings])
  const periodStats = useMemo(() => summarize(periodReadings), [periodReadings])

  const trendPercent = useMemo(() => {
    if (!stats.average || !previousWeekReadings.length) return null
    const previousAverage = Math.round(previousWeekReadings.reduce((sum, reading) => sum + reading.value, 0) / previousWeekReadings.length)
    return previousAverage ? Math.round(((stats.average - previousAverage) / previousAverage) * 100) : null
  }, [previousWeekReadings, stats.average])

  const dailyCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    weekReadings.forEach((reading) => {
      counts[reading.date] = (counts[reading.date] ?? 0) + 1
    })
    return counts
  }, [weekReadings])

  const daysWithReadings = Object.keys(dailyCounts).length
  const missingDays = Math.max(0, 7 - daysWithReadings)
  // ثلاثة قياسات يومياً هدف إرشادي فقط، وليس حداً يمنع المستخدم أو ينبهه.
  const hasDailyLimit = false
  const weeklyPercent = Math.min(100, Math.round((daysWithReadings / 7) * 100))
  const latest = [...readings].sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`))[0]

  const chartData = useMemo(() => {
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date()
      date.setDate(date.getDate() - (6 - index))
      const key = toInputDate(date)
      const dayReadings = weekReadings.filter((reading) => reading.date === key)
      const average = dayReadings.length
        ? Math.round(dayReadings.reduce((sum, reading) => sum + reading.value, 0) / dayReadings.length)
        : 0
      return { key, label: new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { weekday: 'short' }).format(date), average, count: dayReadings.length }
    })
  }, [weekReadings])

  const showToast = (message: string) => { setUndo(null); setToast(message) }

  const handleAuth = async (email: string, password: string, details?: { firstName: string; lastName: string; birthDate: string }) => {
    if (!isSupabaseConfigured) {
      showToast('أضف إعدادات Supabase أولاً قبل تسجيل الدخول.')
      return
    }
    setAuthError('')
    setAuthBusy(true)
    try {
      const result = authMode === 'signin' ? await signIn(email, password) : await signUp(email, password, details ?? { firstName: '', lastName: '', birthDate: '' })
      if (result.error) throw result.error
      if (authMode === 'signup' && result.data.user && result.data.user.identities?.length === 0) {
        throw new Error('هذا البريد مسجل مسبقاً. استخدم تسجيل الدخول أو استعد كلمة المرور.')
      }
      setAuthOpen(false)
      setAuthError('')
      showToast(authMode === 'signin' ? 'تم تسجيل الدخول والمزامنة.' : 'تم إنشاء الحساب. تحقق من بريدك إذا طلب Supabase ذلك.')
    } catch (error) {
      const message = readableSupabaseError(error)
      setAuthError(message)
      showToast(message)
    } finally {
      setAuthBusy(false)
    }
  }

  const handlePasswordReset = async (email: string) => {
    if (!email.trim()) {
      setAuthError('اكتب بريدك الإلكتروني أولاً ثم اضغط استعادة كلمة المرور.')
      return
    }
    setAuthError('')
    try {
      const { error } = await requestPasswordReset(email)
      if (error) throw error
      setAuthOpen(false)
      showToast('تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'تعذر إرسال رابط الاستعادة.'
      setAuthError(message)
      showToast(message)
    }
  }

  const handlePasswordUpdate = async (password: string) => {
    try {
      const { error } = await updatePassword(password)
      if (error) throw error
      setRecoveryMode(false)
      showToast('تم تحديث كلمة المرور بنجاح.')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'تعذر تحديث كلمة المرور.'
      setAuthError(message)
      showToast(message)
    }
  }

  const handleProfileUpdate = async (nextProfile: typeof profile) => {
    const { error } = await updateProfile(nextProfile)
    if (error) throw error
    setProfile(nextProfile)
    setProfileOpen(false)
    showToast('تم تحديث بيانات ملفك الشخصي.')
  }

  const loadAdminProfiles = async () => {
    if (!isAdmin) return
    setAdminLoading(true)
    setAdminError('')
    try {
      setAdminProfiles(await listProfiles())
    } catch (error) {
      const message = error instanceof Error ? error.message : 'تعذر تحميل ملفات المستخدمين.'
      setAdminError(message)
    } finally {
      setAdminLoading(false)
    }
  }

  const handleManagedProfileUpdate = async (id: string, changes: Pick<ProfileRecord, 'first_name' | 'last_name' | 'birth_date' | 'role' | 'status'>) => {
    try {
      const { profile: updated } = await manageUsers({ action: 'update', id, ...changes })
      if (!updated) throw new Error('تعذر استلام الملف المحدث من الوظيفة الخلفية.')
      setAdminProfiles((items) => items.map((item) => item.id === id ? updated : item))
      if (id === currentProfile?.id) setCurrentProfile(updated)
      showToast('تم حفظ تعديلات المستخدم.')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'تعذر حفظ تعديل المستخدم.'
      showToast(message)
      throw error
    }
  }

  const handleManagedProfileCreate = async (payload: { email: string; password: string; first_name: string; last_name: string; birth_date: string; role: ProfileRecord['role']; status: ProfileRecord['status'] }) => {
    const { profile: created } = await manageUsers({ action: 'create', ...payload })
    if (!created) throw new Error('تم إنشاء الحساب لكن تعذر تحميل ملف المستخدم.')
    setAdminProfiles((items) => [created, ...items])
    showToast('تم إنشاء المستخدم بنجاح.')
  }

  const handleManagedProfileDelete = async (id: string) => {
    await manageUsers({ action: 'delete', id })
    setAdminProfiles((items) => items.filter((item) => item.id !== id))
    showToast('تم حذف المستخدم نهائياً.')
  }

  const handleSignOut = async () => {
    try {
      await signOut()
      setCloudReady(false)
      showToast('تم تسجيل الخروج. السجلات المحلية ما زالت محفوظة على هذا الجهاز.')
    } catch {
      showToast('تعذر تسجيل الخروج.')
    }
  }

  const openAdd = () => {
    setEditingId(null)
    setForm(createEmptyForm())
    setCameraFile('')
    setCameraPreview('')
    setOcrStatus('idle')
    setOcrProgress(0)
    setOcrResult(null)
    setView('add')
    setMenuOpen(false)
  }

  const openAddAndCamera = () => {
    openAdd()
    window.setTimeout(() => cameraInput.current?.click(), 120)
  }

  const handleEdit = (reading: Reading) => {
    setEditingId(reading.id)
    setForm({ ...reading, value: String(reading.value) })
    setView('add')
    setMenuOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const numericValue = Number(form.value)
    if (!form.date || !form.time || !Number.isFinite(numericValue)) {
      showToast('أدخل التاريخ والوقت وقراءة صحيحة قبل الحفظ.')
      return
    }
    if (numericValue < 20 || numericValue > 600) {
      showToast('القراءة خارج نطاق الجهاز (٢٠–٦٠٠ مج/دل). تأكد من الرقم.')
      return
    }
    const advisory = numericValue < 70
      ? ' القراءة منخفضة؛ اتبع خطة طبيبك وعالج الهبوط فوراً إن ظهرت أعراض.'
      : numericValue > 300
        ? ' القراءة مرتفعة جداً؛ تواصل مع طبيبك.'
        : ''
    const nextReading: Reading = { ...form, id: editingId ?? crypto.randomUUID(), value: numericValue }
    setReadings((current) => {
      const next = editingId ? current.map((item) => (item.id === editingId ? nextReading : item)) : [nextReading, ...current]
      return sortReadings(next)
    })
    showToast((editingId ? 'تم تحديث القراءة بنجاح.' : 'تم حفظ القراءة في السجل.') + advisory)
    setEditingId(null)
    setForm(createEmptyForm())
    setView('overview')
  }

  const handleDelete = (id: string) => {
    const removed = readings.find((reading) => reading.id === id)
    if (!removed) return
    setReadings((current) => current.filter((reading) => reading.id !== id))
    if (userEmail && removed.source !== 'تجريبي') void deleteMyReading(id).catch(() => showToast('حُذفت محلياً، وتعذر حذف النسخة السحابية.'))
    showToast('تم حذف القراءة.')
    setUndo(removed)
  }

  const handleUndo = () => {
    if (undo) setReadings((current) => sortReadings([undo, ...current]))
    setUndo(null)
    setToast('تمت استعادة القراءة.')
  }

  const handleResetDemo = () => {
    const now = Date.now()
    if (now - resetTap.current > 4000) {
      resetTap.current = now
      showToast('سيستبدل هذا سجلك الحالي ببيانات العرض. اضغط مرة أخرى خلال ٤ ثوانٍ للتأكيد.')
      return
    }
    resetTap.current = 0
    setReadings(seedReadings())
    showToast('تمت استعادة بيانات العرض التجريبية.')
  }

  const handleCameraChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      showToast('اختر صورة بصيغة JPG أو PNG أو HEIC.')
      return
    }
    setCameraFile(file.name)
    setCameraPreview(URL.createObjectURL(file))
    setOcrStatus('reading')
    setOcrProgress(0)
    setOcrResult(null)
    showToast('جارٍ استخراج JSON من صورة الجهاز…')
    const resetInput = () => { if (event.target) event.target.value = '' }
    try {
      const quick = await readMeterDigits(file)
      if (quick.value !== null) {
        const extraction = extractGlucoseData('mg/dL', quick.confidence, quick.value)
        setOcrResult(extraction)
        setForm((current) => ({ ...current, value: String(quick.value) }))
        setOcrProgress(100)
        setOcrStatus('success')
        showToast(`قرأت الرقم ${quick.value}. قارنه بشاشة الجهاز قبل الحفظ.`)
        resetInput()
        return
      }
    } catch {
      // fall through to the slower text-recognition fallback
    }
    let worker: TesseractWorker | undefined
    try {
      const { createWorker, PSM } = await import('tesseract.js')
      worker = await createWorker('eng', 1, {
        logger: (message) => {
          if (message.status === 'recognizing text') setOcrProgress(Math.round(message.progress * 100))
        },
      })
      const variants = await prepareGlucoseImage(file)
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: '300' })
      const displayResult = await worker.recognize(variants.display)
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: '0123456789' })
      const valueResult = await worker.recognize(variants.value)
      const valueThresholdResult = await worker.recognize(variants.valueThreshold)
      await worker.terminate()
      worker = undefined
      const ocrText = [displayResult.data.text, valueResult.data.text, valueThresholdResult.data.text].join('\n')
      const confidences = [displayResult, valueResult, valueThresholdResult]
        .map((item) => item.data.confidence)
        .filter((value): value is number => typeof value === 'number' && value > 0)
      const rawConfidence = confidences.length ? Math.max(...confidences) / 100 : 0.55
      const extraction = extractGlucoseData(ocrText, rawConfidence, variants.visualValue)
      setOcrResult(extraction)
      if (extraction.glucose_value !== null) setForm((current) => ({ ...current, value: String(extraction.glucose_value) }))
      setOcrProgress(100)
      setOcrStatus('success')
      showToast('تم تحليل الصورة وتعبئة القراءة. راجع الرقم قبل الحفظ.')
    } catch {
      setOcrResult({ glucose_value: null, unit: 'unknown', is_memory_reading: false, reading_type: 'unknown', measured_at: { date: null, time: null }, device: { brand: null, model: null }, clarity_status: 'needs_confirmation', needs_user_confirmation: true, confidence: 0, notes: 'تعذر تحليل الصورة.' })
      setOcrStatus('error')
      showToast('تعذر تحليل الصورة؛ راجع الرقم وأدخله يدوياً قبل الحفظ.')
    } finally {
      if (worker) await worker.terminate()
      if (event.target) event.target.value = ''
    }
  }

  const exportCSV = () => {
    const headers = ['التاريخ', 'الوقت', 'سكر الدم مج/دل', 'العلامة', 'نوع الطعام', 'وصف الوجبة', 'الكربوهيدرات غ', 'ملاحظات']
    const rows = readings.map((reading) => [reading.date, reading.time, reading.value, reading.tag, reading.foodType, reading.meal, reading.carbs, reading.notes])
    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell ?? '').split('"').join('""')}"`).join(','))
      .join('\n')
    const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `sukkar-home-${today}.csv`
    link.click()
    URL.revokeObjectURL(url)
    showToast('تم تجهيز ملف CSV يمكن فتحه مباشرةً في Excel.')
  }

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setImportBusy(true)
    setImportFile(file.name)
    setImportMessage('جارٍ تحليل الصفوف…')
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, raw: false, dateNF: 'dd/mm/yyyy' })
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false })
      const headerIndex = matrix.findIndex((cells) => {
        const headers = cells.map(normalizeImportHeader)
        return headers.some((header) => header.includes('التاريخ') || header === 'date') &&
          headers.some((header) => header.includes('سكر') || header.includes('glucose') || header === 'value')
      })
      const dataStart = headerIndex >= 0 ? headerIndex + 1 : 0
      const headers = headerIndex >= 0 ? matrix[headerIndex] : []
      const indexOf = (names: string[], fallback: number) => {
        const wanted = names.map(normalizeImportHeader)
        const found = headers.findIndex((header) => {
          const normalized = normalizeImportHeader(header)
          return wanted.some((name) => normalized === name || normalized.includes(name) || name.includes(normalized))
        })
        return found >= 0 ? found : fallback
      }
      const dateIndex = indexOf(['التاريخ', 'date', 'measureddate', 'measurementdate'], 0)
      const timeIndex = indexOf(['الوقت', 'time', 'measuredtime', 'measurementtime'], 1)
      const glucoseIndex = indexOf(['سكرالدم', 'سكر', 'glucose', 'glucosevalue', 'bloodglucose', 'value', 'reading'], 2)
      const tagIndex = indexOf(['العلامة', 'tag', 'readingtag', 'readingtype'], 3)
      const mealTypeIndex = indexOf(['نوعالطعام', 'foodtype', 'foodcategory'], 4)
      const mealIndex = indexOf(['وصفالوجبة', 'meal', 'food', 'description'], 5)
      const carbsIndex = indexOf(['الكربوهيدرات', 'carbs', 'carbohydrates'], 6)
      const notesIndex = indexOf(['ملاحظات', 'notes', 'note'], 7)
      let rows: Record<string, unknown>[] = matrix.slice(dataStart).filter((cells) => cells.some((cell) => String(cell ?? '').trim() !== '')).map((cells) => ({
        'التاريخ': cells[dateIndex], 'الوقت': cells[timeIndex], 'سكر الدم': cells[glucoseIndex], 'العلامة': cells[tagIndex],
        'نوع الطعام': cells[mealTypeIndex], 'وصف الوجبة': cells[mealIndex], 'الكربوهيدرات': cells[carbsIndex], 'ملاحظات': cells[notesIndex],
      }))
      let parsed = rows.map(rowToImportedReading).filter((item): item is Reading => Boolean(item))
      // fallback للملفات التي لا تحتوي صف عناوين ويمكن أن تكون فيها أعمدة إضافية.
      if (!parsed.length) {
        rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
        parsed = rows.map(rowToImportedReading).filter((item): item is Reading => Boolean(item))
      }
      // لا نحذف القراءات المتطابقة: تكرار النتيجة قد يكون قراءة حقيقية، خصوصًا
      // عند الاستيراد من جهاز أو ملف يحتوي على قياسات في أوقات مختلفة.
      const validRows = parsed
      const skippedRows = rows.length - validRows.length
      setImportRows(validRows)
      setImportSkipped(skippedRows)
      setImportMessage(validRows.length ? `تم العثور على ${validRows.length} قراءة صالحة${skippedRows ? `، وتم تجاهل ${skippedRows} صفوف غير صالحة فقط.` : '.'}` : `لم يتم العثور على قراءة صالحة. تم فحص ${rows.length} صفوف.`)
      if (!rows.length) showToast('الملف لا يحتوي على صفوف بيانات.')
      else if (!validRows.length) showToast('لم توجد قراءات صالحة قابلة للاستيراد.')
      else showToast(`تمت قراءة ${validRows.length} قراءة، بما فيها القراءات المتكررة. راجع المعاينة قبل الحفظ.`)
    } catch (error) {
      setImportRows([])
      setImportSkipped(0)
      setImportMessage('تعذر قراءة الملف. تأكد من أنه CSV أو Excel وأن الصف الأول يحتوي أسماء الأعمدة.')
      showToast(error instanceof Error ? `تعذر قراءة الملف: ${error.message}` : 'تعذر قراءة ملف Excel أو CSV.')
    } finally { setImportBusy(false) }
  }

  const commitImportedRows = () => {
    if (!importRows.length) return
    setReadings((current) => sortReadings([...importRows, ...current]))
    showToast(`تم استيراد ${importRows.length} قراءة ومزامنتها.`)
    setImportRows([])
    setImportFile('')
    setView('log')
  }

  const printPDF = () => {
    window.print()
  }

  const refreshApplication = () => {
    if (window.confirm('سيتم تحديث الصفحة. تأكد من حفظ أي بيانات أدخلتها أولاً. هل تريد المتابعة؟')) {
      window.location.reload()
    }
  }

  const navItems: { id: View; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'نظرة عامة', icon: LayoutDashboard },
    { id: 'log', label: 'سجل القراءات', icon: ClipboardList },
    { id: 'add', label: 'إضافة قراءة', icon: Plus },
    { id: 'insights', label: 'تحليل ومشاركة', icon: BarChart3 },
    { id: 'import', label: 'استيراد ملف', icon: Upload },
    ...(currentProfile?.role === 'admin' && currentProfile.status === 'active' ? [{ id: 'admin' as const, label: 'إدارة المستخدمين', icon: ShieldCheck }] : []),
  ]

  const displayName = profile.firstName || 'مستخدم'
  const initials = displayName.slice(0, 1)
  const isAdmin = currentProfile?.role === 'admin' && currentProfile.status === 'active'

  if (isSupabaseConfigured && !sessionChecked) return <div className="auth-screen"><div className="auth-loading">جارٍ التحقق من الحساب…</div></div>
  if (isSupabaseConfigured && recoveryMode) return <AuthPanel recovery fullPage busy={authBusy} errorMessage={authError} onPasswordUpdate={handlePasswordUpdate} onClose={() => setRecoveryMode(false)} />
  if (isSupabaseConfigured && !userEmail) return <AuthPanel fullPage mode={authMode} busy={authBusy} errorMessage={authError} onModeChange={(mode) => { setAuthError(''); setAuthMode(mode) }} onSubmit={handleAuth} onForgot={handlePasswordReset} onClose={() => undefined} />

  return (
    <div className="app-shell">
      <aside className={`sidebar no-print ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><Droplets size={23} strokeWidth={2.5} /></div>
          <div>
            <strong>سُكّر هوم</strong>
            <span>رفيقك اليومي</span>
          </div>
          <button className="icon-button sidebar-close" onClick={() => setMenuOpen(false)} aria-label="إغلاق القائمة"><X size={18} /></button>
        </div>
        <nav className="main-nav" aria-label="التنقل الرئيسي">
          <span className="nav-label">المتابعة</span>
          {navItems.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${view === id ? 'active' : ''}`} onClick={() => { setView(id); setMenuOpen(false) }}>
              <Icon size={18} />
              <span>{label}</span>
              {id === 'log' && <em>{readings.length}</em>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-note"><ShieldCheck size={17} /><span>{userEmail ? 'مزامنة سحابية محمية' : 'بياناتك محفوظة محلياً على هذا الجهاز'}</span></div>
          <button className="nav-item muted" onClick={() => userEmail ? setProfileOpen(true) : setAuthOpen(true)}><Settings2 size={18} /><span>الإعدادات</span></button>
          <button className="profile-chip" onClick={() => userEmail ? setProfileOpen(true) : setAuthOpen(true)}><div className="avatar">{initials}</div><div><strong>{userEmail ? `${profile.firstName} ${profile.lastName}`.trim() : 'تسجيل الدخول'}</strong><span>{userEmail ? 'إعدادات الملف وتسجيل الخروج' : 'لمزامنة السجلات بين الأجهزة'}</span></div><MoreHorizontal size={17} /></button>
        </div>
      </aside>

      {menuOpen && <button className="sidebar-overlay no-print" onClick={() => setMenuOpen(false)} aria-label="إغلاق القائمة" />}

      <main className="main-content">
        <header className="topbar no-print">
          <div className="topbar-title"><button className="mobile-menu icon-button" onClick={() => setMenuOpen(true)} aria-label="فتح القائمة"><Menu size={21} /></button><div><span className="eyebrow">{formatLongDate(today)}</span><h1>{view === 'overview' ? 'نظرة هادئة على يومك' : navItems.find((item) => item.id === view)?.label}</h1></div></div>
          <div className="topbar-actions"><button className="help-button" onClick={() => showToast('تذكير: النتائج المنزلية للمراقبة وليست بديلاً عن الطبيب.')}><CircleHelp size={17} /><span>مساعدة</span></button><button className="refresh-button" onClick={refreshApplication} aria-label="تحديث التطبيق" title="تحديث التطبيق"><RefreshCw size={18} /><span>تحديث</span></button><div className="notification-wrap"><button className="notification-button" onClick={() => setNotificationsOpen((open) => !open)} aria-label="الإشعارات"><BellRing size={18} />{notificationsOpen && <i />}</button>{notificationsOpen && <div className="notification-panel"><strong>التنبيهات</strong><p>لا توجد تنبيهات جديدة.</p><button className="link-button" onClick={() => setNotificationsOpen(false)}>إغلاق</button></div>}</div><button className="avatar top-avatar" onClick={() => userEmail ? setProfileOpen(true) : setAuthOpen(true)} aria-label={userEmail ? 'فتح الملف الشخصي' : 'تسجيل الدخول'}>{initials}</button></div>
        </header>

        <div className="page-wrap">
          {view === 'overview' && (
            <>
              <section className="welcome-row">
                <div><p className="section-kicker">ملخص اليوم {readings.some((item) => item.source === 'تجريبي') && <span className="demo-pill">بيانات عرض</span>}</p><h2>مرحباً {displayName}</h2><p className="muted-copy">آخر قراءة لديك <strong>{latest?.value ?? '—'} مج/دل</strong> · {latest ? formatLongDate(latest.date) : 'لم تسجل قراءة بعد'}</p></div>
                <div className="quick-actions no-print"><button className="button secondary" onClick={openAddAndCamera}><ScanLine size={17} /> قراءة بالكاميرا</button><button className="button primary" onClick={openAdd}><Plus size={18} /> إضافة قراءة</button><input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={handleCameraChange} /></div>
              </section>

              <section className="stat-grid">
                <div className="stat-card featured"><div className="stat-card-top"><span className="stat-icon teal"><Droplets size={17} /></span><span className="stat-label">متوسط آخر ٧ أيام</span><span className={`trend ${trendPercent !== null && trendPercent <= 0 ? 'good' : 'caution'}`}>{trendPercent === null ? 'لا مقارنة' : <>{trendPercent <= 0 ? <ArrowDownLeft size={14} /> : <ArrowUpLeft size={14} />} {Math.abs(trendPercent)}%</>}</span></div><div className="stat-value">{stats.average || '—'} <small>مج/دل</small></div><div className="stat-foot"><span>{trendPercent === null ? 'تحتاج أسبوعاً سابقاً للمقارنة' : 'مقارنة بالأسبوع السابق'}</span><span className="tiny-spark"><i /><i /><i /><i /><i /><i /></span></div></div>
                <div className="stat-card"><div className="stat-card-top"><span className="stat-icon orange"><ClipboardList size={17} /></span><span className="stat-label">قياسات هذا الأسبوع</span><span className="stat-target">هدف إرشادي</span></div><div className="stat-value">{weekReadings.length} <small>قراءة</small></div><div className="progress-line"><span style={{ width: `${weeklyPercent}%` }} /></div><div className="stat-foot"><span>تغطية {daysWithReadings} من ٧ أيام</span><span>غير إلزامي</span></div></div>
                <div className="stat-card"><div className="stat-card-top"><span className="stat-icon purple"><HeartPulse size={17} /></span><span className="stat-label">تقدير HbA1c</span><span className="info-mini"><Info size={13} /></span></div><div className="stat-value">{stats.a1c} <small>%</small></div><div className="stat-foot"><span>تقديري من متوسط القراءات</span><span className="neutral-dot" /> ليس تشخيصاً</div></div>
                <div className="stat-card"><div className="stat-card-top"><span className="stat-icon blue"><Clock3 size={17} /></span><span className="stat-label">آخر قراءة</span><span className={`reading-dot ${latest ? getValueTone(latest.value, latest.tag) : ''}`} /></div><div className="stat-value">{latest?.value ?? '—'} <small>مج/دل</small></div><div className="stat-foot"><span>{latest ? latest.time : '—'}</span><span>{latest ? formatDate(latest.date) : 'أضف أول قراءة'}</span></div></div>
              </section>

              <section className="dashboard-grid">
                <div className="panel chart-panel"><div className="panel-header"><div><p className="section-kicker">رسم الاتجاه</p><h3>قراءات الأيام السبعة</h3></div><div className="legend"><span><i className="legend-dot dot-teal" />متوسط اليوم</span><span><i className="legend-dot dot-orange" />كل قراءة</span></div></div><div className="chart-area"><div className="chart-y"><span>180</span><span>120</span><span>60</span><span>0</span></div><div className="chart-bars">{chartData.map((item) => <div className="chart-column" key={item.key}><div className="bar-wrap">{item.count > 0 && <span className="bar-value">{item.average}</span>}<div className={`chart-bar ${item.average > 140 ? 'warning' : ''}`} style={{ height: `${item.average ? Math.max(10, Math.min(90, (item.average / 200) * 100)) : 5}%` }} /></div><span className="chart-day">{item.label}</span><small>{item.count ? `${item.count} قياس` : '—'}</small></div>)}</div></div><div className="chart-caption"><span><i className="axis-line" /> متوسط القراءة اليومي بوحدة مج/دل</span><button className="link-button" onClick={() => setView('insights')}>عرض التحليل الكامل <ChevronLeft size={14} /></button></div></div>

                <div className="panel adherence-panel"><div className="panel-header"><div><p className="section-kicker">إيقاعك الأسبوعي</p><h3>تغطية الأيام</h3></div><button className="icon-button" onClick={() => showToast('٣ قراءات يومياً لمدة ٧ أيام هدف إرشادي فقط، وليس شرطاً أو التزاماً.') }><Info size={17} /></button></div><div className="ring-wrap"><div className="progress-ring" style={{ '--progress': `${weeklyPercent * 3.6}deg` } as CSSProperties}><div><strong>{weeklyPercent}%</strong><span>تغطية الأيام</span></div></div><div className="ring-copy"><strong>{weekReadings.length} قراءة</strong><span>مسجلة هذا الأسبوع</span><small><Check size={13} /> {daysWithReadings} أيام بها قياسات · هدف اختياري</small></div></div><div className={`alert-note ${missingDays > 0 ? 'attention' : 'success'}`}><span className="alert-icon">{missingDays > 0 ? <BellRing size={16} /> : <Check size={16} />}</span><p>{missingDays > 0 ? `لديك ${missingDays} ${missingDays === 1 ? 'يوم' : 'أيام'} بلا قياس هذا الأسبوع — للمعلومة فقط.` : 'لديك قراءة في كل أيام الأسبوع.'}</p></div></div>
              </section>

              <section className="bottom-grid"><div className="panel recent-panel"><div className="panel-header"><div><p className="section-kicker">نشاطك الأخير</p><h3>آخر القراءات</h3></div><button className="link-button" onClick={() => setView('log')}>عرض السجل <ChevronLeft size={14} /></button></div><div className="reading-list">{readings.slice(0, 4).map((reading) => <ReadingRow key={reading.id} reading={reading} onEdit={handleEdit} onDelete={handleDelete} compact />)}</div></div><div className="panel tip-panel"><div className="tip-illustration"><Utensils size={25} /></div><div><p className="section-kicker">تذكير اليوم</p><h3>سجّل الوجبة لا الرقم فقط</h3><p>إضافة وصف بسيط للوجبة والكربوهيدرات تساعدك على فهم سبب تغيّر القراءة.</p><button className="text-action" onClick={openAdd}>أضف ملاحظة لقراءة <ArrowUpLeft size={15} /></button></div></div></section>
            </>
          )}

          {view === 'add' && <AddReadingView form={form} setForm={setForm} onSubmit={handleSubmit} editingId={editingId} onCancel={() => { setEditingId(null); setView('overview') }} onCamera={() => cameraInput.current?.click()} cameraFile={cameraFile} cameraPreview={cameraPreview} ocrStatus={ocrStatus} ocrProgress={ocrProgress} ocrResult={ocrResult} cameraInput={cameraInput} onCameraChange={handleCameraChange} />}

          {view === 'log' && <LogView readings={readings} period={period} setPeriod={setPeriod} onEdit={handleEdit} onDelete={handleDelete} onAdd={openAdd} onExport={exportCSV} />}

          {view === 'insights' && <InsightsView readings={periodReadings} stats={periodStats} weeklyCount={weekReadings.length} missingDays={missingDays} hasDailyLimit={hasDailyLimit} onExport={exportCSV} onPDF={printPDF} onReset={handleResetDemo} />}

          {view === 'import' && <ImportReadingsView fileName={importFile} message={importMessage} rows={importRows} skipped={importSkipped} busy={importBusy} onFile={handleImportFile} onCommit={commitImportedRows} onClear={() => { setImportRows([]); setImportFile(''); setImportSkipped(0); setImportMessage('') }} />}

          {view === 'admin' && (isAdmin ? <AdminView profiles={adminProfiles} loading={adminLoading} error={adminError} currentUserId={currentProfile?.id ?? ''} onRefresh={loadAdminProfiles} onSave={handleManagedProfileUpdate} onCreate={handleManagedProfileCreate} onDelete={handleManagedProfileDelete} /> : <section className="panel access-denied"><ShieldCheck size={30} /><h2>لا تملك صلاحية الوصول</h2><p>هذه الصفحة متاحة لمسؤول النظام النشط فقط.</p><button className="button primary" onClick={() => setView('overview')}>العودة للرئيسية</button></section>)}
        </div>
        <footer className="app-footer no-print"><span>سُكّر هوم · أداة متابعة منزلية</span><span>البيانات تبقى على جهازك · <button onClick={() => showToast('هذه الأداة للمراقبة المنزلية ولا تستبدل استشارة الطبيب.')}>تنبيه صحي</button></span></footer>
      </main>
      <nav className={`bottom-nav no-print ${view === 'add' ? 'is-hidden' : ''}`} aria-label="التنقل السريع">
        {navItems.filter(({ id }) => id !== 'admin' && id !== 'import').map(({ id, icon: Icon }) => (
          <button key={id} className={`bottom-item ${view === id ? 'active' : ''} ${id === 'add' ? 'fab' : ''}`} aria-current={view === id ? 'page' : undefined} onClick={() => (id === 'add' ? openAdd() : setView(id))}>
            <Icon size={id === 'add' ? 24 : 20} /><span>{shortLabels[id]}</span>
          </button>
        ))}
      </nav>
      {authOpen && <AuthPanel mode={authMode} busy={authBusy} onModeChange={setAuthMode} onSubmit={handleAuth} onForgot={handlePasswordReset} onClose={() => setAuthOpen(false)} />}
      {profileOpen && <ProfilePanel profile={profile} email={userEmail ?? ''} onSave={handleProfileUpdate} onSignOut={handleSignOut} onClose={() => setProfileOpen(false)} />}
      {toast && <div className="toast" role="status"><Check size={17} /><span>{toast}</span>{undo && <button className="toast-undo" onClick={handleUndo}>تراجع</button>}<button onClick={() => setToast('')} aria-label="إغلاق"><X size={14} /></button></div>}
    </div>
  )
}

function ImportReadingsView({ fileName, message, rows, skipped, busy, onFile, onCommit, onClear }: { fileName: string; message: string; rows: Reading[]; skipped: number; busy: boolean; onFile: (event: ChangeEvent<HTMLInputElement>) => Promise<void>; onCommit: () => void; onClear: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  return <section className="import-view"><div className="view-heading"><div><p className="section-kicker">استيراد البيانات</p><h2>استيراد قراءات من ملف</h2><p className="muted-copy">ارفع ملف CSV أو Excel صادرًا من جهازك أو تطبيقك، ثم راجع القراءات قبل حفظها.</p></div><div className="heading-actions"><button className="button primary" onClick={() => input.current?.click()} disabled={busy}><Upload size={17} /> {busy ? 'جارٍ قراءة الملف…' : 'اختيار ملف'}</button><input ref={input} type="file" accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" hidden onChange={(event) => void onFile(event)} /></div></div><div className="import-guide panel"><FileSpreadsheet size={24} /><div><strong>الأعمدة المدعومة</strong><p>التاريخ، الوقت، سكر الدم، العلامة، نوع الطعام، وصف الوجبة، الكربوهيدرات، ملاحظات. يقبل التطبيق أسماء عربية أو إنجليزية شائعة.</p></div></div>{message && <div className="alert-note success"><Info size={16} /><p>{message}</p></div>}{fileName && <p className="file-note"><Check size={14} /> الملف: {fileName}</p>}{rows.length > 0 && <><div className="import-result-bar"><strong>{rows.length} قراءة جاهزة للاستيراد</strong><span>{skipped ? `تم تجاهل ${skipped} صفوف غير صالحة أو مكررة` : 'لم يتم العثور على تكرار'}</span></div><div className="panel import-preview"><div className="import-preview-head"><span>التاريخ والوقت</span><span>القراءة</span><span>العلامة</span><span>الوجبة</span></div>{rows.slice(0, 50).map((row) => <div className="import-row" key={row.id}><span>{row.date} · {row.time}</span><strong>{row.value} مج/دل</strong><span className={tagClass(row.tag)}>{row.tag}</span><span>{row.meal || '—'}</span></div>)}</div><div className="form-actions import-actions"><button className="button secondary" onClick={onClear}>إلغاء</button><button className="button primary" onClick={onCommit}>استيراد وحفظ {rows.length} قراءة</button></div></>}{!rows.length && !busy && <div className="panel empty-state import-empty"><FileSpreadsheet size={34} /><h3>لم تختر ملفًا بعد</h3><p>اختر ملف CSV أو Excel للبدء. لن تُحفظ أي قراءة قبل مراجعتك.</p></div>}</section>
}

function AdminView({ profiles, loading, error, currentUserId, onRefresh, onSave, onCreate, onDelete }: { profiles: ProfileRecord[]; loading: boolean; error: string; currentUserId: string; onRefresh: () => Promise<void>; onSave: (id: string, changes: Pick<ProfileRecord, 'first_name' | 'last_name' | 'birth_date' | 'role' | 'status'>) => Promise<void>; onCreate: (payload: { email: string; password: string; first_name: string; last_name: string; birth_date: string; role: ProfileRecord['role']; status: ProfileRecord['status'] }) => Promise<void>; onDelete: (id: string) => Promise<void> }) {
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Pick<ProfileRecord, 'first_name' | 'last_name' | 'birth_date' | 'role' | 'status'> | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState('')
  const [newUser, setNewUser] = useState({ email: '', password: '', first_name: '', last_name: '', birth_date: '', role: 'user' as ProfileRecord['role'] })
  const [busy, setBusy] = useState(false)
  const filtered = profiles.filter((item) => `${item.first_name} ${item.last_name} ${item.email}`.toLowerCase().includes(query.toLowerCase().trim()))
  const beginEdit = (item: ProfileRecord) => {
    setEditingId(item.id)
    setDraft({ first_name: item.first_name, last_name: item.last_name, birth_date: item.birth_date, role: item.role, status: item.status })
  }
  const save = async () => {
    if (!editingId || !draft) return
    setBusy(true)
    try { await onSave(editingId, draft); setEditingId(null); setDraft(null) } finally { setBusy(false) }
  }
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setCreateBusy(true)
    setCreateError('')
    try {
      await onCreate({ ...newUser, status: 'active' })
      setCreateOpen(false)
      setNewUser({ email: '', password: '', first_name: '', last_name: '', birth_date: '', role: 'user' })
    } catch (caught) {
      setCreateError(caught instanceof Error ? caught.message : 'تعذر إنشاء المستخدم.')
    } finally { setCreateBusy(false) }
  }
  const deleteUser = async (item: ProfileRecord) => {
    if (item.id === currentUserId) return
    if (!window.confirm(`سيتم حذف حساب ${item.email} نهائياً. هل تريد المتابعة؟`)) return
    try { await onDelete(item.id) } catch (caught) { window.alert(caught instanceof Error ? caught.message : 'تعذر حذف المستخدم.') }
  }
  return <section className="admin-view"><div className="view-heading"><div><p className="section-kicker">صلاحيات النظام</p><h2>إدارة المستخدمين</h2><p className="muted-copy">تحكم في حالة الحساب ودوره وبيانات الملف الشخصي. عزل سجلات السكر يتم عبر RLS في Supabase.</p></div><div className="heading-actions no-print"><button className="button secondary" onClick={() => void onRefresh()} disabled={loading}><RefreshCw size={16} className={loading ? 'spin' : ''} /> تحديث</button><button className="button primary" onClick={() => { setCreateError(''); setCreateOpen(true) }}><Plus size={17} /> إضافة مستخدم</button></div></div><div className="admin-summary"><div className="panel admin-stat"><span>إجمالي الحسابات</span><strong>{profiles.length}</strong></div><div className="panel admin-stat"><span>حسابات نشطة</span><strong>{profiles.filter((item) => item.status === 'active').length}</strong></div><div className="panel admin-stat"><span>مسؤولون</span><strong>{profiles.filter((item) => item.role === 'admin').length}</strong></div></div><div className="panel admin-panel"><div className="admin-toolbar"><label className="field-label">بحث عن مستخدم<input className="text-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="الاسم أو البريد الإلكتروني" /></label><span className="result-count">{filtered.length} مستخدم</span></div>{error && <div className="auth-error" role="alert">{error}</div>}{loading ? <div className="empty-state"><RefreshCw size={28} className="spin" /><p>جارٍ تحميل المستخدمين…</p></div> : filtered.length === 0 ? <div className="empty-state"><ShieldCheck size={28} /><h3>لا توجد نتائج</h3><p>تأكد من كلمة البحث أو نفّذ تحديثاً.</p></div> : <div className="admin-table">{filtered.map((item) => { const isEditing = editingId === item.id && draft; return <div className={`admin-user-row ${item.status === 'suspended' ? 'is-suspended' : ''}`} key={item.id}>{isEditing ? <div className="admin-edit-form"><div className="form-grid two"><label className="field-label">الاسم الأول<input className="text-input" value={draft.first_name} onChange={(event) => setDraft({ ...draft, first_name: event.target.value })} /></label><label className="field-label">الاسم الثاني<input className="text-input" value={draft.last_name} onChange={(event) => setDraft({ ...draft, last_name: event.target.value })} /></label><label className="field-label">تاريخ الميلاد<input className="text-input" type="date" value={draft.birth_date ?? ''} onChange={(event) => setDraft({ ...draft, birth_date: event.target.value || null })} /></label><label className="field-label">الدور<select className="text-input" value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value as ProfileRecord['role'] })}><option value="user">مستخدم</option><option value="admin">مسؤول</option></select></label></div><div className="admin-edit-actions"><button className="button secondary" onClick={() => { setEditingId(null); setDraft(null) }}>إلغاء</button><button className="button primary" onClick={() => void save()} disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ التعديل'}</button></div></div> : <><div className="admin-user-main"><div className="avatar">{(item.first_name || item.email).slice(0, 1).toUpperCase()}</div><div><strong>{`${item.first_name} ${item.last_name}`.trim() || 'بدون اسم'}</strong><span>{item.email}</span></div></div><div className="admin-badges"><span className={`admin-badge ${item.role}`}>{item.role === 'admin' ? 'مسؤول' : 'مستخدم'}</span><span className={`admin-badge ${item.status}`}>{item.status === 'active' ? 'نشط' : 'موقوف'}</span></div><div className="admin-row-actions"><button className="button secondary" onClick={() => beginEdit(item)}><Pencil size={15} /> تعديل</button><button className={`button ${item.status === 'active' ? 'danger' : 'soft'}`} disabled={item.id === currentUserId && item.status === 'active'} onClick={() => void onSave(item.id, { first_name: item.first_name, last_name: item.last_name, birth_date: item.birth_date, role: item.role, status: item.status === 'active' ? 'suspended' : 'active' })}>{item.status === 'active' ? 'إيقاف' : 'تفعيل'}</button><button className="button danger" disabled={item.id === currentUserId} onClick={() => void deleteUser(item)}><Trash2 size={15} /> حذف</button></div></>}</div>})}</div>}</div><div className="admin-security-note"><ShieldCheck size={18} /><div><strong>حماية الحسابات</strong><p>تعديل الملفات وإنشاء وحذف الحسابات يمر عبر Edge Function ويتحقق من مسؤول نشط. لا يتم عرض هذه الصفحة للمستخدم العادي.</p></div></div>{createOpen && <div className="modal-backdrop no-print" role="dialog" aria-modal="true" aria-label="إضافة مستخدم"><div className="panel auth-panel"><div className="panel-header"><div><p className="section-kicker">حساب جديد</p><h3>إضافة مستخدم</h3></div><button className="icon-button" onClick={() => setCreateOpen(false)} aria-label="إغلاق"><X size={18} /></button></div>{createError && <div className="auth-error" role="alert">{createError}</div>}<form onSubmit={create}><label className="field-label">البريد الإلكتروني<input className="text-input" type="email" value={newUser.email} onChange={(event) => setNewUser({ ...newUser, email: event.target.value })} required /></label><label className="field-label">كلمة المرور<input className="text-input" type="password" minLength={6} value={newUser.password} onChange={(event) => setNewUser({ ...newUser, password: event.target.value })} required /></label><div className="form-grid two"><label className="field-label">الاسم الأول<input className="text-input" value={newUser.first_name} onChange={(event) => setNewUser({ ...newUser, first_name: event.target.value })} required /></label><label className="field-label">الاسم الثاني<input className="text-input" value={newUser.last_name} onChange={(event) => setNewUser({ ...newUser, last_name: event.target.value })} required /></label><label className="field-label">تاريخ الميلاد<input className="text-input" type="date" value={newUser.birth_date} onChange={(event) => setNewUser({ ...newUser, birth_date: event.target.value })} required /></label><label className="field-label">الدور<select className="text-input" value={newUser.role} onChange={(event) => setNewUser({ ...newUser, role: event.target.value as ProfileRecord['role'] })}><option value="user">مستخدم</option><option value="admin">مسؤول</option></select></label></div><button className="button primary auth-submit" disabled={createBusy}>{createBusy ? 'جارٍ إنشاء الحساب…' : 'إنشاء المستخدم'}</button></form></div></div>}</section>
}

function ProfilePanel({ profile, email, onSave, onSignOut, onClose }: { profile: { firstName: string; lastName: string; birthDate: string }; email: string; onSave: (profile: { firstName: string; lastName: string; birthDate: string }) => Promise<void>; onSignOut: () => Promise<void>; onClose: () => void }) {
  const [draft, setDraft] = useState(profile)
  const [busy, setBusy] = useState(false)
  return <div className="modal-backdrop no-print" role="dialog" aria-modal="true" aria-label="إعدادات الملف الشخصي"><div className="panel auth-panel"><div className="panel-header"><div><p className="section-kicker">ملفي الصحي</p><h3>إعدادات الملف الشخصي</h3></div><button className="icon-button" onClick={onClose} aria-label="إغلاق"><X size={18} /></button></div><p className="muted-copy">{email}</p><form onSubmit={async (event) => { event.preventDefault(); setBusy(true); try { await onSave(draft) } finally { setBusy(false) } }}><label className="field-label">الاسم الأول<input className="text-input" value={draft.firstName} onChange={(event) => setDraft({ ...draft, firstName: event.target.value })} required /></label><label className="field-label">الاسم الثاني<input className="text-input" value={draft.lastName} onChange={(event) => setDraft({ ...draft, lastName: event.target.value })} required /></label><label className="field-label">تاريخ الميلاد<input className="text-input" type="date" value={draft.birthDate} onChange={(event) => setDraft({ ...draft, birthDate: event.target.value })} required /></label><button className="button primary auth-submit" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ التغييرات'}</button></form><button className="button secondary auth-submit" onClick={() => void onSignOut()}>تسجيل الخروج</button></div></div>
}

function AuthPanel({ mode = 'signin', busy, errorMessage = '', onModeChange, onSubmit, onForgot, recovery = false, fullPage = false, onPasswordUpdate, onClose }: { mode?: 'signin' | 'signup'; busy: boolean; errorMessage?: string; onModeChange?: (mode: 'signin' | 'signup') => void; onSubmit?: (email: string, password: string, details?: { firstName: string; lastName: string; birthDate: string }) => Promise<void>; onForgot?: (email: string) => Promise<void>; recovery?: boolean; fullPage?: boolean; onPasswordUpdate?: (password: string) => Promise<void>; onClose: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [formError, setFormError] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const content = recovery ? <><p className="section-kicker">استعادة الحساب</p><h3>تعيين كلمة مرور جديدة</h3><form onSubmit={(event) => { event.preventDefault(); if (password !== confirmPassword) { setFormError('كلمتا المرور غير متطابقتين.'); return }; void onPasswordUpdate?.(password) }}><label className="field-label">كلمة المرور الجديدة<input className="text-input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} required /></label><label className="field-label">إعادة إدخال كلمة المرور<input className="text-input" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={6} required /></label><button className="button primary auth-submit" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ كلمة المرور'}</button></form></> : <><div className="panel-header"><div><p className="section-kicker">مزامنة آمنة</p><h3>{mode === 'signin' ? 'تسجيل الدخول' : 'إنشاء حساب جديد'}</h3></div>{!fullPage && <button className="icon-button" onClick={onClose} aria-label="إغلاق"><X size={18} /></button>}</div><p className="muted-copy">احفظ سجلاتك في حسابك للوصول إليها من الهاتف والكمبيوتر.</p><form onSubmit={(event) => { event.preventDefault(); if (mode === 'signup' && password !== confirmPassword) { setFormError('كلمتا المرور غير متطابقتين.'); return }; setFormError(''); void onSubmit?.(email, password, { firstName, lastName, birthDate }) }}>{mode === 'signup' && <><label className="field-label">الاسم الأول<input className="text-input" value={firstName} onChange={(event) => setFirstName(event.target.value)} required /></label><label className="field-label">الاسم الثاني<input className="text-input" value={lastName} onChange={(event) => setLastName(event.target.value)} required /></label><label className="field-label">تاريخ الميلاد<input className="text-input" type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} required /></label></>}<label className="field-label">البريد الإلكتروني<input className="text-input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" /></label><label className="field-label">كلمة المرور<input className="text-input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} required autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} /></label>{mode === 'signup' && <label className="field-label">إعادة إدخال كلمة المرور<input className="text-input" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={6} required /></label>}<button className="button primary auth-submit" type="submit" disabled={busy}>{busy ? 'جارٍ التنفيذ…' : mode === 'signin' ? 'دخول ومزامنة' : 'إنشاء الحساب'}</button></form>{formError && <div className="auth-error" role="alert">{formError}</div>}{mode === 'signin' && onForgot && <button className="link-button auth-switch" onClick={() => void onForgot(email)}>هل نسيت كلمة المرور؟</button>}<button className="link-button auth-switch" onClick={() => onModeChange?.(mode === 'signin' ? 'signup' : 'signin')}>{mode === 'signin' ? 'ليس لديك حساب؟ أنشئ حساباً' : 'لديك حساب؟ سجّل الدخول'}</button></> 
  return <div className={`${fullPage ? 'auth-screen' : 'modal-backdrop no-print'}`} role="dialog" aria-modal="true" aria-label="حساب سُكّر هوم"><div className="panel auth-panel">{errorMessage && <div className="auth-error" role="alert">{errorMessage}</div>}{content}</div></div>
}

function ReadingRow({ reading, onEdit, onDelete, compact = false }: { reading: Reading; onEdit: (reading: Reading) => void; onDelete: (id: string) => void; compact?: boolean }) {
  return <div className={`reading-row ${compact ? 'compact' : ''}`}><div className={`reading-value ${getValueTone(reading.value, reading.tag)}`}><strong>{reading.value}</strong><span>مج/دل</span></div><div className="reading-meta"><strong>{formatDate(reading.date)} <span>·</span> {reading.time}</strong><span>{reading.meal || 'بدون وصف وجبة'}</span></div><span className={tagClass(reading.tag)}>{reading.tag}</span><div className="row-actions no-print"><button onClick={() => onEdit(reading)} aria-label="تعديل"><Pencil size={15} /></button><button onClick={() => onDelete(reading.id)} aria-label="حذف"><Trash2 size={15} /></button></div></div>
}

function AddReadingView({ form, setForm, onSubmit, editingId, onCancel, onCamera, cameraFile, cameraPreview, ocrStatus, ocrProgress, ocrResult, cameraInput, onCameraChange }: { form: FormState; setForm: Dispatch<SetStateAction<FormState>>; onSubmit: (event: FormEvent<HTMLFormElement>) => void; editingId: string | null; onCancel: () => void; onCamera: () => void; cameraFile: string; cameraPreview: string; ocrStatus: 'idle' | 'reading' | 'success' | 'error'; ocrProgress: number; ocrResult: GlucoseImageExtraction | null; cameraInput: RefObject<HTMLInputElement | null>; onCameraChange: (event: ChangeEvent<HTMLInputElement>) => void }) {
  const update = (key: keyof FormState, value: string) => setForm((current) => ({ ...current, [key]: value }))
  const galleryInput = useRef<HTMLInputElement>(null)
  return <section className="form-view"><div className="view-heading"><div><p className="section-kicker">تسجيل جديد</p><h2>{editingId ? 'تعديل قراءة محفوظة' : 'أضف قراءة السكر'}</h2><p className="muted-copy">كل قراءة صغيرة تضيف صورة أوضح عن يومك.</p></div><div className="view-heading-actions"><button className="button secondary no-print" onClick={onCamera}><Camera size={17} /> فتح الكاميرا</button><button className="button secondary no-print" onClick={() => galleryInput.current?.click()}><FileText size={16} /> اختيار صورة</button><input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={onCameraChange} /><input ref={galleryInput} type="file" accept="image/*" hidden onChange={onCameraChange} /></div></div><div className="form-layout"><form className="panel form-card" onSubmit={onSubmit}><div className="form-card-heading"><span className="number-badge">١</span><div><h3>بيانات القياس</h3><p>أدخل القيم كما تظهر على جهازك</p></div></div><div className="form-grid two"><label>التاريخ<span className="required">*</span><input type="date" value={form.date} onChange={(event) => update('date', event.target.value)} required /></label><label>الوقت<span className="required">*</span><input type="time" value={form.time} onChange={(event) => update('time', event.target.value)} required /></label></div><label className="glucose-field">سكر الدم <span className="required">*</span><div className="unit-input"><input type="number" min="1" max="1000" inputMode="decimal" placeholder="مثال: 108" value={form.value} onChange={(event) => update('value', event.target.value)} required /><span>مج/دل</span></div>{Number(form.value) >= 20 && <small className={`live-tone ${getValueTone(Number(form.value), form.tag)}`} aria-live="polite">{toneText[getValueTone(Number(form.value), form.tag)]}</small>}<small>القراءة الموجودة على شاشة ACCU-CHEK® Instant — يمكنك تعديل الرقم بعد القراءة الآلية</small></label><div className="form-card-heading second"><span className="number-badge">٢</span><div><h3>السياق الغذائي</h3><p>اختياري، لكنه مفيد لفهم الاتجاه</p></div></div><fieldset className="tag-field"><legend>علامة القياس</legend><div className="tag-options">{tagOptions.map((tag) => <button type="button" key={tag} className={`tag-choice ${form.tag === tag ? 'selected' : ''} ${tagClass(tag)}`} onClick={() => update('tag', tag)}><span className="radio-dot">{form.tag === tag && <Check size={12} />}</span>{tag}</button>)}</div></fieldset><div className="form-grid two"><label>نوع الطعام<select value={form.foodType} onChange={(event) => update('foodType', event.target.value)}>{foodOptions.map((food) => <option key={food}>{food}</option>)}</select></label><label>الكربوهيدرات <span className="optional">اختياري</span><div className="unit-input"><input type="number" min="0" placeholder="0" value={form.carbs} onChange={(event) => update('carbs', event.target.value)} /><span>غ</span></div></label></div><label>وصف الوجبة <span className="optional">اختياري</span><input type="text" placeholder="مثال: أرز مع دجاج وسلطة" value={form.meal} onChange={(event) => update('meal', event.target.value)} /></label><label>ملاحظة صحية <span className="optional">اختياري</span><textarea rows={3} placeholder="كيف كان شعورك؟ أي دواء أو نشاط مرتبط؟" value={form.notes} onChange={(event) => update('notes', event.target.value)} /></label><div className="form-actions"><button type="button" className="button secondary" onClick={onCancel}>إلغاء</button><button type="submit" className="button primary"><Check size={17} /> {editingId ? 'حفظ التعديل' : 'حفظ القراءة'}</button></div></form><aside className="form-aside"><div className="camera-card"><div className="camera-icon"><ScanLine size={23} /></div><h3>قراءة الرقم من صورة الجهاز</h3><p>التقط صورة واضحة للشاشة أو اختر صورة محفوظة من الهاتف. سيحاول النموذج استخراج الرقم تلقائياً.</p>{cameraPreview && <div className="camera-preview"><img src={cameraPreview} alt="صورة شاشة جهاز قياس السكر" /></div>}<div className="camera-choice-row"><button className="button soft" onClick={onCamera}><Camera size={16} /> الكاميرا</button><button className="button soft" onClick={() => galleryInput.current?.click()}><FileText size={16} /> من الجهاز</button></div>{ocrStatus === 'reading' && <div className="ocr-status reading"><RefreshCw size={14} className="spin" /><span>جارٍ قراءة الصورة… {ocrProgress}%</span></div>}{cameraFile && <small className="file-note"><Check size={13} /> {cameraFile}</small>}</div><div className="safe-card"><ShieldCheck size={19} /><div><strong>خصوصيتك أولاً</strong><p>تتم قراءة الصورة داخل المتصفح، ولا تُرفع إلى خادم من التطبيق.</p></div></div></aside></div></section>
}

function LogView({ readings, period, setPeriod, onEdit, onDelete, onAdd, onExport }: { readings: Reading[]; period: 7 | 60 | 90; setPeriod: (period: 7 | 60 | 90) => void; onEdit: (reading: Reading) => void; onDelete: (id: string) => void; onAdd: () => void; onExport: () => void }) {
  const filtered = readings.filter((reading) => {
    const limit = new Date()
    limit.setHours(0, 0, 0, 0)
    limit.setDate(limit.getDate() - (period - 1))
    return new Date(`${reading.date}T23:59:59`) >= limit
  }).sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`))
  return <section className="log-view"><div className="view-heading"><div><p className="section-kicker">السجل الزمني</p><h2>كل قراءاتك في مكان واحد</h2><p className="muted-copy">يمكنك تعديل أي قراءة أو حذفها قبل مشاركة السجل.</p></div><div className="heading-actions no-print"><button className="button secondary" onClick={onExport}><Download size={16} /> تصدير CSV / Excel</button><button className="button primary" onClick={onAdd}><Plus size={17} /> قراءة جديدة</button></div></div><div className="filter-row no-print"><div className="segmented"><span>عرض آخر</span>{([7, 60, 90] as const).map((value) => <button key={value} className={period === value ? 'active' : ''} onClick={() => setPeriod(value)}>{value === 7 ? '٧ أيام' : `${value} يوم`}</button>)}</div><span className="result-count">{filtered.length} قراءة في الفترة</span></div><div className="panel log-card"><div className="log-table-head"><span>القراءة</span><span>التاريخ والوقت</span><span>الوجبة</span><span>العلامة</span><span className="no-print">إجراء</span></div>{filtered.length ? filtered.map((reading) => <ReadingRow key={reading.id} reading={reading} onEdit={onEdit} onDelete={onDelete} />) : <div className="empty-state"><ClipboardList size={30} /><h3>لا توجد قراءات في هذه الفترة</h3><p>ابدأ بإضافة أول قراءة لتظهر هنا.</p><button className="button primary" onClick={onAdd}><Plus size={17} /> إضافة قراءة</button></div>}</div></section>
}

function InsightsView({ readings, stats, weeklyCount, missingDays, hasDailyLimit, onExport, onPDF, onReset }: { readings: Reading[]; stats: { average: number; low: number; high: number; a1c: string }; weeklyCount: number; missingDays: number; hasDailyLimit: boolean; onExport: () => void; onPDF: () => void; onReset: () => void }) {
  const tagCounts = tagOptions.map((tag) => ({ tag, count: readings.filter((reading) => reading.tag === tag).length }))
  return <section className="insights-view"><div className="view-heading"><div><p className="section-kicker">تحليل ومشاركة</p><h2>صورة أعمق عن نمطك</h2><p className="muted-copy">ملخص قابل للمشاركة مع الطبيب أو أخصائي التغذية.</p></div><div className="heading-actions no-print"><button className="button secondary" onClick={onPDF}><FileText size={16} /> حفظ PDF</button><button className="button primary" onClick={onExport}><Download size={16} /> تصدير CSV / Excel</button></div></div><div className="insight-grid"><div className="panel insight-hero"><div><span className="insight-label">متوسط الفترة المحددة</span><strong>{stats.average || '—'} <small>مج/دل</small></strong><p>تقدير HbA1c: <b>{stats.a1c}%</b> <Info size={13} /></p></div><div className="hero-wave"><svg viewBox="0 0 300 100" preserveAspectRatio="none"><path d="M0 73 C35 71, 48 50, 77 62 S122 45, 150 56 S205 80, 230 52 S265 59, 300 34" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" /><path d="M0 73 C35 71, 48 50, 77 62 S122 45, 150 56 S205 80, 230 52 S265 59, 300 34 V100 H0 Z" fill="currentColor" opacity=".08" /></svg></div></div><div className="panel range-card"><div className="panel-header"><div><p className="section-kicker">نطاق القراءات</p><h3>منخفض إلى مرتفع</h3></div><Activity size={19} /></div><div className="range-values"><div><strong>{stats.low || '—'}</strong><span>أدنى قراءة</span></div><div className="range-track"><span style={{ left: `${Math.min(100, Math.max(0, ((stats.low - 40) / 180) * 100))}%` }} /><i style={{ left: `${Math.min(100, Math.max(0, ((stats.high - 40) / 180) * 100))}%` }} /></div><div className="align-left"><strong>{stats.high || '—'}</strong><span>أعلى قراءة</span></div></div><div className="range-scale"><span>٤٠</span><span>المدى المستهدف يختلف حسب خطة الطبيب</span><span>٢٢٠</span></div></div><div className="panel breakdown-card"><div className="panel-header"><div><p className="section-kicker">توزيع القياسات</p><h3>متى تقيس عادة؟</h3></div><BarChart3 size={19} /></div><div className="breakdown-list">{tagCounts.map(({ tag, count }) => <div className="breakdown-row" key={tag}><span className={tagClass(tag)}>{tag}</span><div className="mini-progress"><span style={{ width: `${readings.length ? Math.max(3, (count / readings.length) * 100) : 0}%` }} /></div><strong>{count}</strong></div>)}</div></div><div className="panel guidance-card"><div className="guidance-icon"><BellRing size={20} /></div><div><p className="section-kicker">ملاحظات المتابعة</p><h3>{hasDailyLimit ? 'خفف كثافة القياس في يوم واحد' : missingDays > 0 ? 'أكمل تغطية أيام الأسبوع' : 'إيقاع قياس متوازن'}</h3><p>{hasDailyLimit ? 'الحد المفضل في هذا النموذج هو ثلاثة اختبارات في اليوم. التزم بخطة الطبيب إذا كانت مختلفة.' : missingDays > 0 ? `لديك ${missingDays} أيام بلا قراءة خلال الأسبوع الحالي. تسجيل قراءة واحدة في اليوم يساعد على ظهور الاتجاه.` : `لديك ${weeklyCount} قراءة هذا الأسبوع. واصل تسجيل الوجبة والسياق للحصول على تحليل أدق.`}</p></div></div></div><div className="share-strip no-print"><div><ShieldCheck size={18} /><span>الملخص جاهز للمشاركة، ولا يتضمن بيانات إلا من السجل المحلي.</span></div><div><button className="text-action" onClick={onReset}>استعادة بيانات العرض <RefreshCw size={14} /></button></div></div></section>
}

export default App
