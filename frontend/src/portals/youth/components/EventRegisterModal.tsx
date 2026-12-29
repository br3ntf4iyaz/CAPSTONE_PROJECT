import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, X } from 'lucide-react'
import { eventsApi } from '@/api'
import { LUCENA_BARANGAYS } from '../pages/YouthRegisterPage'

export interface RegistrationDetails { full_name: string; age: number; barangay: string; gender: string }

/** Asked before anyone registers for an event, so LYDO has the person's details in front of them when it approves.
 *  Filled in from the verified ID (the profile fills what the ID could not give), then checked once before it is sent. */
export default function EventRegisterModal({ event, onClose, onSubmit }: {
  event: { id: number; title: string }
  onClose: () => void
  onSubmit: (d: RegistrationDetails) => Promise<unknown>
}) {
  const me = useQuery({ queryKey: ['my-registration-details'], queryFn: () => eventsApi.myRegistrationDetails().then(r => r.data) })
  const [name, setName] = useState('')
  const [age, setAge] = useState('')
  const [barangay, setBarangay] = useState('')
  const [gender, setGender] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [filled, setFilled] = useState(false)
  const [checking, setChecking] = useState(false)   // the second step: the person checks the details before they are sent
  const [confirmed, setConfirmed] = useState(false)

  useEffect(() => {
    if (!me.data || filled) return
    setFilled(true)
    const d = me.data
    setName(d.full_name || '')
    setAge(d.age ? String(d.age) : '')
    setBarangay(LUCENA_BARANGAYS.includes(d.barangay) ? d.barangay : '')
    setGender(['Male', 'Female', 'Prefer not to say'].includes(d.gender) ? d.gender : '')
  }, [me.data, filled])

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  const fromId: string[] = me.data?.from_id ?? []
  const idMark = (field: string) => fromId.includes(field) && <span className="ml-1 text-xs font-normal text-emerald-700">from your ID</span>

  // step 1: the form is complete; step 2 shows everything back before anything is sent
  const review = () => {
    setError('')
    if (name.trim().split(/\s+/).length < 2) return setError('Write your full name (first and last name).')
    if (!age || Number(age) < 10) return setError('Choose your age.')
    if (!barangay) return setError('Choose your barangay.')
    if (!gender) return setError('Choose your gender.')
    setConfirmed(false)
    setChecking(true)
  }

  const submit = async () => {
    setError('')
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
        {checking ? (
          <>
            <p className="text-sm font-semibold text-ink-900">Check your details before you register</p>
            <dl className="divide-y divide-ink-100 rounded-xl border border-ink-200 text-sm">
              {[['Full name', name.trim()], ['Age', age], ['Gender', gender], ['Barangay', barangay]].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 px-3 py-2">
                  <dt className="text-ink-500">{label}</dt>
                  <dd className="text-right font-semibold text-ink-900">{value}</dd>
                </div>
              ))}
            </dl>
            <label className="flex cursor-pointer items-start gap-2 text-sm text-ink-700">
              <input type="checkbox" className="mt-0.5 rounded" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
              These details are correct and match my ID
            </label>
          </>
        ) : (
          <>
            <p className="rounded-xl bg-ink-50 p-3 text-xs leading-5 text-ink-600">
              {me.isLoading ? 'Reading your verified ID…' : 'Filled in from your verified ID and profile. Correct anything that is wrong. '}
              Only LYDO sees it, for this event only.
            </p>
            <label className="block text-sm font-semibold">Full name <span className="text-red-500">*</span>{idMark('full_name')}
              <input className="input mt-1 w-full font-normal" value={name} onChange={e => setName(e.target.value)} placeholder="First name and last name" />
            </label>
            <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2">
              <label className="block text-sm font-semibold">Age <span className="text-red-500">*</span>{idMark('age')}
                <select className="input mt-1 w-full font-normal" value={age} onChange={e => setAge(e.target.value)}>
                  <option value="">Select age</option>
                  {Array.from({ length: 71 }, (_, i) => String(10 + i)).map(a => <option key={a} value={a}>{a}</option>)}
                </select>
              </label>
              <label className="block text-sm font-semibold">Gender <span className="text-red-500">*</span>{idMark('gender')}
                <select className="input mt-1 w-full font-normal" value={gender} onChange={e => setGender(e.target.value)}>
                  <option value="">Select gender</option>
                  <option>Female</option><option>Male</option><option>Prefer not to say</option>
                </select>
              </label>
            </div>
            <label className="block text-sm font-semibold">Barangay <span className="text-red-500">*</span>{idMark('barangay')}
              <select className="input mt-1 w-full font-normal" value={barangay} onChange={e => setBarangay(e.target.value)}>
                <option value="">Select barangay</option>
                {LUCENA_BARANGAYS.map(b => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
          </>
        )}
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm font-semibold text-red-800">{error}</p>}
        <div className="flex justify-end gap-2">
          {checking ? (
            <>
              <button onClick={() => setChecking(false)} disabled={busy} className="btn-ghost btn-sm">Back and edit</button>
              <button onClick={submit} disabled={busy || !confirmed} className="btn-primary btn-sm">{busy && <Loader2 size={14} className="animate-spin" />} Register</button>
            </>
          ) : (
            <>
              <button onClick={onClose} className="btn-ghost btn-sm">Cancel</button>
              <button onClick={review} disabled={me.isLoading} className="btn-primary btn-sm">Next</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
