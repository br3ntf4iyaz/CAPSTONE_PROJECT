import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, X } from 'lucide-react'
import apiClient from '@/api/client'
import { confirmDialog } from '@/components/ui/ConfirmDialog'
import { LUCENA_BARANGAYS } from '../pages/YouthRegisterPage'

export interface RegistrationDetails { full_name: string; age: number; barangay: string; gender: string }

const ageFrom = (birthdate?: string | null) => {
  if (!birthdate) return ''
  const b = new Date(birthdate)
  if (Number.isNaN(b.getTime())) return ''
  const now = new Date()
  let a = now.getFullYear() - b.getFullYear()
  if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) a -= 1
  return a > 0 ? String(a) : ''
}

/** Asked before anyone registers for an event, so LYDO has the person's details in front of them when it approves. Filled in from the profile when it is there. */
export default function EventRegisterModal({ event, onClose, onSubmit }: {
  event: { id: number; title: string; requires_approval?: boolean }
  onClose: () => void
  onSubmit: (d: RegistrationDetails) => Promise<unknown>
}) {
  const me = useQuery({ queryKey: ['me'], queryFn: () => apiClient.get('/auth/me/').then(r => r.data), staleTime: 60_000 })
  const [name, setName] = useState('')
  const [age, setAge] = useState('')
  const [barangay, setBarangay] = useState('')
  const [gender, setGender] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [filled, setFilled] = useState(false)
  const asking = useRef(false)   // the "Are you sure" box is open on top of this one

  useEffect(() => {
    if (!me.data || filled) return
    setFilled(true)
    const p = me.data.profile
    setName(me.data.full_name || [me.data.first_name, me.data.last_name].filter(Boolean).join(' '))
    setAge(ageFrom(p?.birthdate))
    setBarangay(p?.barangay && LUCENA_BARANGAYS.includes(p.barangay) ? p.barangay : '')
    setGender(['Male', 'Female', 'Prefer not to say'].includes(p?.gender) ? p.gender : '')
  }, [me.data, filled])

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !asking.current && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  const submit = async () => {
    setError('')
    if (name.trim().split(/\s+/).length < 2) return setError('Write your full name (first and last name).')
    if (!age || Number(age) < 10) return setError('Choose your age.')
    if (!barangay) return setError('Choose your barangay.')
    if (!gender) return setError('Choose your gender.')
    if (asking.current) return
    asking.current = true
    const sure = await confirmDialog({
      title: 'Are you sure you want to register for this event?',
      description: `${event.title}${event.requires_approval ? '. LYDO checks your details before approving your registration.' : ''}`,
      confirmLabel: 'Yes, register', cancelLabel: 'Cancel', tone: 'primary', icon: 'send',
    })
    // let the same key press that closed it pass before this box listens again
    window.setTimeout(() => { asking.current = false }, 200)
    if (!sure) return
    setBusy(true)
    try {
      await onSubmit({ full_name: name.trim(), age: Number(age), barangay, gender })
      onClose()
    } catch (e: any) {
      setError(e?.response?.data?.detail ?? 'Registration failed. Please try again.')
    } finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 z-[69] flex items-center justify-center bg-black/50 p-3" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-md space-y-4 overflow-auto rounded-2xl bg-white p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-ink-900">Register for this event</h2>
            <p className="text-sm text-ink-600">{event.title}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100"><X size={18} /></button>
        </div>
        <p className="rounded-xl bg-ink-50 p-3 text-xs leading-5 text-ink-600">
          Fill in your details. {event.requires_approval ? 'LYDO checks them before approving your registration. ' : ''}Only LYDO sees them, and they are used for this event only.
        </p>
        <label className="block text-sm font-semibold">Full name <span className="text-red-500">*</span>
          <input className="input mt-1 w-full font-normal" value={name} onChange={e => setName(e.target.value)} placeholder="First name and last name" />
        </label>
        <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2">
          <label className="block text-sm font-semibold">Age <span className="text-red-500">*</span>
            <select className="input mt-1 w-full font-normal" value={age} onChange={e => setAge(e.target.value)}>
              <option value="">Select age</option>
              {Array.from({ length: 71 }, (_, i) => String(10 + i)).map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label className="block text-sm font-semibold">Gender <span className="text-red-500">*</span>
            <select className="input mt-1 w-full font-normal" value={gender} onChange={e => setGender(e.target.value)}>
              <option value="">Select gender</option>
              <option>Female</option><option>Male</option><option>Prefer not to say</option>
            </select>
          </label>
        </div>
        <label className="block text-sm font-semibold">Barangay <span className="text-red-500">*</span>
          <select className="input mt-1 w-full font-normal" value={barangay} onChange={e => setBarangay(e.target.value)}>
            <option value="">Select barangay</option>
            {LUCENA_BARANGAYS.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm font-semibold text-red-800">{error}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn-ghost btn-sm">Cancel</button>
          <button onClick={submit} disabled={busy} className="btn-primary btn-sm">{busy && <Loader2 size={14} className="animate-spin" />} {event.requires_approval ? 'Send registration' : 'Register'}</button>
        </div>
      </div>
    </div>
  )
}
