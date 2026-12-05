import { countOf } from '@/utils/plural'
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { UserCog, Download, Filter, X, CheckCircle, PauseCircle, Trash2, ShieldCheck, ShieldAlert, Pencil, KeyRound } from 'lucide-react'
import toast from 'react-hot-toast'
import apiClient from '@/api/client'
import { PageSpinner } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatDate, cn, toArray } from '@/utils'
import { useAuthStore } from '@/store/authStore'
import PageHero, { HeroPill } from '@/components/ui/PageHero'
import { confirmDialog, confirmDeletion } from '@/components/ui/ConfirmDialog'
import { EditSignInDialog, ResetPasswordDialog } from '../components/UserSignInDialogs'

interface AdminUser {
  id: number
  email: string
  username?: string | null
  is_email_verified?: boolean
  full_name: string
  first_name: string
  last_name: string
  role: string
  youth_type?: string
  is_active: boolean
  is_verified: boolean
  date_joined: string
  profile?: {
    barangay?: string
  }
}

const ROLES = ['youth', 'lgu_admin', 'super_admin']
const ROLE_LABELS: Record<string, string> = {
  youth: 'Youth',
  lgu_admin: 'LGU Admin',
  super_admin: 'Super Admin',
}
const ROLE_BADGE: Record<string, string> = {
  youth: 'badge-blue',
  lgu_admin: 'badge-green',
  super_admin: 'badge-red',
}

const YOUTH_TYPES = [
  { value: 'general_youth', label: 'General Youth' },
  { value: 'sk', label: 'SK Official' },
  { value: 'youth_org_leader', label: 'Youth Organization Leader' },
]

/** Every account, page after page: the list answers 20 at a time. */
async function fetchAllUsers(): Promise<AdminUser[]> {
  const all: AdminUser[] = []
  for (let page = 1; ; page++) {
    const { data } = await apiClient.get('/auth/admin/users/', { params: { page } })
    all.push(...toArray<AdminUser>(data))
    if (!data?.next) return all
  }
}

function apiError(e: any, fallback: string): string {
  const d = e?.response?.data
  if (!d) return fallback
  if (typeof d === 'string') return fallback
  if (d.detail) return String(d.detail)
  const first = Object.values(d).flat()[0]
  return first ? String(first) : fallback
}

export default function AdminUsersPage() {
  const qc = useQueryClient()
  const auth = useAuthStore()
  const isSuperAdmin = auth.user?.role === 'super_admin'
  const myId = auth.user?.id

  const [filters, setFilters] = useState({ role: '', barangay: '', is_active: '', is_verified: '' })
  const [search, setSearch] = useState('')
  const [showExportModal, setShowExportModal] = useState(false)
  const [editing, setEditing] = useState<AdminUser | null>(null)
  const [resetting, setResetting] = useState<AdminUser | null>(null)
  const [exportColumns, setExportColumns] = useState({
    name: true, email: true, role: true, barangay: true, active: true, date_joined: true,
  })

  const { data: users = [], isLoading } = useQuery<AdminUser[]>({
    queryKey: ['admin-users-full'],
    queryFn: fetchAllUsers,
  })

  // Suspend / reactivate use their own endpoints, so each one is written in the audit log.
  const toggleActive = useMutation({
    mutationFn: ({ id, is_active }: { id: number; is_active: boolean }) =>
      apiClient.post(`/auth/admin/users/${id}/${is_active ? 'activate' : 'deactivate'}/`),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['admin-users-full'] })
      toast.success(v.is_active ? 'Account reactivated' : 'Account suspended')
    },
    onError: (e) => toast.error(apiError(e, 'Failed to update user')),
  })

  const removeUser = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/auth/admin/users/${id}/`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users-full'] })
      toast.success('Account deleted')
    },
    onError: (e) => toast.error(apiError(e, 'Failed to delete the account')),
  })

  // Only a Super Admin can act on staff accounts; nobody can act on their own account.
  const cannotManage = (u: AdminUser) => u.id === myId || (u.role !== 'youth' && !isSuperAdmin)
  const whyNot = (u: AdminUser) => u.id === myId ? 'You cannot do this to your own account' : (u.role !== 'youth' && !isSuperAdmin) ? 'Only a Super Admin can manage staff accounts' : undefined

  // one may edit one's own sign-in details, but a staff account of somebody else needs a Super Admin
  const cannotEditSignIn = (u: AdminUser) => u.id !== myId && u.role !== 'youth' && !isSuperAdmin

  const changeType = useMutation({
    mutationFn: ({ id, youth_type }: { id: number; youth_type: string }) =>
      apiClient.patch(`/auth/admin/users/${id}/`, { youth_type }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users-full'] })
      toast.success('Youth type updated')
    },
    onError: (e) => toast.error(apiError(e, 'Failed to update the youth type')),
  })

  const changeRole = useMutation({
    mutationFn: ({ id, role }: { id: number; role: string }) =>
      apiClient.patch(`/auth/admin/users/${id}/`, { role }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users-full'] })
      toast.success('Role updated')
    },
    onError: (e) => toast.error(apiError(e, 'Failed to update role')),
  })

  const filtered = users.filter(u => {
    if (filters.role && u.role !== filters.role) return false
    if (filters.barangay && !u.profile?.barangay?.toLowerCase().includes(filters.barangay.toLowerCase())) return false
    if (filters.is_active === 'true' && !u.is_active) return false
    if (filters.is_active === 'false' && u.is_active) return false
    if (filters.is_verified === 'true' && !u.is_verified) return false
    if (filters.is_verified === 'false' && u.is_verified) return false
    if (search && ![u.full_name, u.email, u.username].some(v => v?.toLowerCase().includes(search.toLowerCase()))) return false
    return true
  })

  const exportCSV = () => {
    const colDefs: { key: keyof typeof exportColumns; header: string; value: (u: AdminUser) => string | number }[] = [
      { key: 'name', header: 'Name', value: u => u.full_name },
      { key: 'email', header: 'Email', value: u => u.email },
      { key: 'role', header: 'Role', value: u => u.role },
      { key: 'barangay', header: 'Barangay', value: u => u.profile?.barangay ?? '' },
      { key: 'active', header: 'Active', value: u => u.is_active ? 'Yes' : 'No' },
      { key: 'date_joined', header: 'Date Joined', value: u => formatDate(u.date_joined) },
    ]
    const activeCols = colDefs.filter(c => exportColumns[c.key])
    const headers = ['ID', ...activeCols.map(c => c.header)]
    const rows = filtered.map(u => [u.id, ...activeCols.map(c => c.value(u))])
    const csv = [headers, ...rows].map(r => r.join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'users.csv'; a.click()
    URL.revokeObjectURL(url)
    setShowExportModal(false)
  }

  const clearFilters = () => setFilters({ role: '', barangay: '', is_active: '', is_verified: '' })
  const hasFilters = Object.values(filters).some(Boolean) || !!search

  if (isLoading) return <PageSpinner />

  return (
    <div className="space-y-5">
      <PageHero compact eyebrow="Youth and community" title="User Management" description="Accounts, roles and access of everyone on the platform." icon={UserCog}>
        <HeroPill><UserCog size={15} className="text-accent-300" /> {filtered.length} of {countOf(users.length, 'User')}</HeroPill>
        <button onClick={() => setShowExportModal(true)} className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/15 px-4 py-1.5 text-sm font-semibold backdrop-blur-sm transition-colors hover:bg-white/25 disabled:opacity-50">
          <Download size={14} /> Export Users
        </button>
      </PageHero>

      {/* Filters */}
      <div className="card p-4">
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <Filter size={14} className="text-gray-400" />
          <span className="text-sm font-medium text-gray-700">Filters</span>
          {hasFilters && (
            <button onClick={() => { clearFilters(); setSearch('') }} className="ml-auto text-xs text-red-500 hover:text-red-700 flex items-center gap-1">
              <X size={13} /> Clear
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <input
            className="input"
            placeholder="Search name, email or username…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <select value={filters.role} onChange={e => setFilters(f => ({ ...f, role: e.target.value }))} className="input">
            <option value="">All Roles</option>
            {ROLES.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
          <input
            className="input"
            placeholder="Barangay…"
            value={filters.barangay}
            onChange={e => setFilters(f => ({ ...f, barangay: e.target.value }))}
          />
          <select value={filters.is_active} onChange={e => setFilters(f => ({ ...f, is_active: e.target.value }))} className="input">
            <option value="">All Status</option>
            <option value="true">Active</option>
            <option value="false">Suspended</option>
          </select>
          <select value={filters.is_verified} onChange={e => setFilters(f => ({ ...f, is_verified: e.target.value }))} className="input">
            <option value="">All Verification</option>
            <option value="true">Verified</option>
            <option value="false">Not Verified</option>
          </select>
        </div>
      </div>

      {/* Export columns modal */}
      {showExportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-gray-800">Choose Export Columns</h2>
              <button onClick={() => setShowExportModal(false)} className="p-1 rounded-lg hover:bg-gray-100">
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-gray-500">
              Exporting <strong>{filtered.length}</strong> user{filtered.length !== 1 ? 's' : ''} matching current filters. ID is always included.
            </p>
            <div className="space-y-2">
              {(
                [
                  { key: 'name', label: 'Name' },
                  { key: 'email', label: 'Email' },
                  { key: 'role', label: 'Role' },
                  { key: 'barangay', label: 'Barangay' },
                  { key: 'active', label: 'Active Status' },
                  { key: 'date_joined', label: 'Date Joined' },
                ] as { key: keyof typeof exportColumns; label: string }[]
              ).map(({ key, label }) => (
                <label key={key} className="flex items-center gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={exportColumns[key]}
                    onChange={e => setExportColumns(prev => ({ ...prev, [key]: e.target.checked }))}
                    className="w-4 h-4 accent-primary"
                  />
                  <span className="text-sm text-gray-700">{label}</span>
                </label>
              ))}
            </div>
            <div className="flex gap-2 pt-2">
              <button onClick={exportCSV} className="btn-primary flex-1 justify-center">
                <Download size={14} /> Download CSV
              </button>
              <button onClick={() => setShowExportModal(false)} className="btn-secondary flex-1 justify-center">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {editing && <EditSignInDialog user={editing} onClose={() => setEditing(null)} />}
      {resetting && <ResetPasswordDialog user={resetting} onClose={() => setResetting(null)} />}

      {/* Table */}
      <div className="table-wrap">
        {filtered.length === 0 ? (
          <EmptyState icon={UserCog} title="No users found" description="Try adjusting your search or filters." className="py-12" />
        ) : (
          <table>
            <thead>
              <tr>
                <th>Name and email</th>
                <th>Role</th>
                <th>Barangay</th>
                <th>Joined</th>
                <th>Status</th>
                <th>Verification</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(u => (
                <tr key={u.id}>
                  <td className="min-w-[12rem] max-w-[15rem]">
                    <div>
                      <p className="font-medium">{u.full_name}</p>
                      <p className="break-all text-xs text-gray-500">{u.email}</p>
                      {u.username && <p className="break-all text-[11px] text-gray-400">@{u.username}</p>}
                    </div>
                  </td>
                  <td>
                    {isSuperAdmin && u.id !== myId ? (
                      <select
                        value={u.role}
                        onChange={async e => {
                          const role = e.target.value
                          const ok = await confirmDialog({
                            title: `Change ${u.full_name}'s role?`,
                            description: `Their role will become ${ROLE_LABELS[role] ?? role}. This changes what they can access.`,
                            confirmLabel: 'Change Role',
                            tone: 'primary',
                          })
                          if (ok) changeRole.mutate({ id: u.id, role })
                        }}
                        className={cn('text-xs rounded px-1.5 py-0.5 border-0 font-medium cursor-pointer', ROLE_BADGE[u.role] ?? 'badge-gray')}
                      >
                        {ROLES.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                      </select>
                    ) : (
                      <span className={ROLE_BADGE[u.role] ?? 'badge-gray'}>{ROLE_LABELS[u.role] ?? u.role}</span>
                    )}
                    {u.role === 'youth' && (
                      <select
                        aria-label={`Youth type of ${u.full_name}`}
                        value={u.youth_type ?? 'general_youth'}
                        onChange={async e => {
                          const youth_type = e.target.value
                          const label = YOUTH_TYPES.find(t => t.value === youth_type)?.label ?? youth_type
                          const ok = await confirmDialog({
                            title: `Change ${u.full_name} to ${label}?`,
                            description: 'This decides which portal and features the youth account sees. The account, email and password stay the same. A change is recorded in the audit log.',
                            confirmLabel: 'Change',
                            tone: 'primary',
                          })
                          if (ok) changeType.mutate({ id: u.id, youth_type })
                        }}
                        className="mt-1 block text-[11px] rounded border border-gray-200 bg-white px-1 py-0.5 text-gray-600"
                      >
                        {YOUTH_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                    )}
                  </td>
                  <td className="text-gray-500 text-xs">{u.profile?.barangay ?? '\u2014'}</td>
                  <td className="whitespace-nowrap text-xs text-gray-500">{formatDate(u.date_joined)}</td>
                  <td>
                    <span className={u.is_active ? 'badge-green' : 'badge-red'}>
                      {u.is_active ? 'Active' : 'Suspended'}
                    </span>
                  </td>
                  <td>
                    {u.is_verified ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                        <ShieldCheck size={11} /> Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                        <ShieldAlert size={11} /> Not Verified
                      </span>
                    )}
                  </td>
                  <td>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditing(u)}
                        disabled={cannotEditSignIn(u)}
                        title={cannotEditSignIn(u) ? 'Only a Super Admin can manage staff accounts' : 'Edit email and username'}
                        aria-label={`Edit the email and username of ${u.full_name}`}
                        className="rounded-lg border border-ink-200 bg-white p-1.5 text-ink-700 transition-colors hover:bg-ink-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setResetting(u)}
                        disabled={cannotManage(u)}
                        title={u.id === myId ? 'Change your own password in My Space' : whyNot(u) ?? 'Reset password'}
                        aria-label={`Reset the password of ${u.full_name}`}
                        className="rounded-lg border border-ink-200 bg-white p-1.5 text-ink-700 transition-colors hover:bg-ink-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <KeyRound size={14} />
                      </button>
                      <button
                        onClick={async () => {
                          if (u.is_active && !(await confirmDialog({
                            title: `Suspend ${u.full_name}?`,
                            description: 'They will not be able to sign in until you reactivate the account. Nothing of theirs is deleted.',
                            confirmLabel: 'Suspend',
                            tone: 'danger',
                          }))) return
                          toggleActive.mutate({ id: u.id, is_active: !u.is_active })
                        }}
                        disabled={toggleActive.isPending || cannotManage(u)}
                        title={whyNot(u) ?? (u.is_active ? 'Suspend' : 'Reactivate')}
                        aria-label={`${u.is_active ? 'Suspend' : 'Reactivate'} ${u.full_name}`}
                        className={cn(
                          'text-xs flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed',
                          u.is_active ? 'rounded-lg border border-amber-300 bg-white px-2 py-1.5 font-semibold text-amber-700 transition-colors hover:bg-amber-50' : 'btn-sm btn-primary'
                        )}
                      >
                        {u.is_active ? <><PauseCircle size={13} /> <span className="max-2xl:sr-only">Suspend</span></> : <><CheckCircle size={13} /> <span className="max-2xl:sr-only">Reactivate</span></>}
                      </button>
                      <button
                        onClick={async () => {
                          if (await confirmDeletion({
                            what: 'account',
                            name: `${u.full_name} (${u.email})`,
                            note: 'Their ID photos and what they submitted are deleted too. Feedback they sent stays on record with their name, for accountability. If you only want to stop them from signing in, use Suspend instead.',
                          })) removeUser.mutate(u.id)
                        }}
                        disabled={removeUser.isPending || cannotManage(u)}
                        title={whyNot(u) ?? 'Delete this account for good'}
                        aria-label={`Delete the account of ${u.full_name}`}
                        className="rounded-lg border border-red-200 bg-white p-1.5 text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
