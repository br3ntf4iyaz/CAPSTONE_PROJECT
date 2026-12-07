import axios from 'axios'
import { authStore } from '@/store/authStore'

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api'

export const apiClient = axios.create({
  baseURL: BASE_URL,
  headers: { 'Content-Type': 'application/json' },
})

// Attach access token to every request — read from in-memory store to prevent
// cross-tab contamination (another tab logging in as a different user would
// overwrite localStorage but cannot change authStore._access in this tab)
apiClient.interceptors.request.use((config) => {
  const access = authStore.access
  if (access) config.headers.Authorization = `Bearer ${access}`
  return config
})

/** Calls that are safe to repeat when the connection or a gateway fails: reads, and signing in. */
function isRepeatable(config: any): boolean {
  const method = String(config?.method ?? 'get').toLowerCase()
  if (['get', 'head', 'options'].includes(method)) return true
  return method === 'post' && /\/auth\/(login|token\/refresh)\/?$/.test(String(config?.url ?? ''))
}

// When an access token expires, every call of the page that is waiting for the server gets a 401 at once. They must share ONE renewal:
// a refresh token works once (the old one is blacklisted), so six renewals at the same time load the server six times, and five of them fail.
let renewing: Promise<{ access: string; refresh: string }> | null = null
function renewTokens(refresh: string) {
  if (!renewing) {
    renewing = axios.post(`${BASE_URL}/auth/token/refresh/`, { refresh })
      .then(res => {
        authStore.refreshTokens(res.data.access, res.data.refresh)
        return res.data as { access: string; refresh: string }
      })
      .finally(() => { renewing = null })
  }
  return renewing
}

// Refresh token on 401, and repeat safe calls once or twice when the network or a gateway (502/503/504) fails
apiClient.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config
    const status = error.response?.status
    const gatewayProblem = !error.response || status === 502 || status === 503 || status === 504
    if (original && gatewayProblem && isRepeatable(original) && (original._tries ?? 0) < 2) {   // a slow server must not be asked four times for the same thing
      original._tries = (original._tries ?? 0) + 1
      await new Promise(r => setTimeout(r, 1500 * original._tries))
      return apiClient(original)
    }
    // the password was made temporary while this tab was open: show the screen that replaces it
    if (error.response?.data?.code === 'password_change_required' && authStore.user && !authStore.user.must_change_password) {
      authStore.setUser({ ...authStore.user, must_change_password: true })
    }
    // a suspension or restriction decided while this tab was open: read the account again, so the screen says so
    const code = error.response?.data?.code
    if ((code === 'account_suspended' || code === 'account_restricted') && authStore.user) {
      if (code === 'account_suspended' && !authStore.user.account_notice?.suspended) {
        authStore.setUser({ ...authStore.user, account_notice: { suspended: true, active: [] } })
      }
      apiClient.get('/auth/me/').then(r => authStore.setUser(r.data)).catch(() => {})
    }
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true
      const refresh = authStore.refresh
      // another call of this page already got a newer access token while this one was waiting: just repeat it with that token
      if (authStore.access && original.headers?.Authorization !== `Bearer ${authStore.access}`) {
        original.headers.Authorization = `Bearer ${authStore.access}`
        return apiClient(original)
      }
      if (refresh) {
        try {
          const data = await renewTokens(refresh)
          original.headers.Authorization = `Bearer ${data.access}`
          return apiClient(original)
        } catch {
          authStore.logout()
        }
      } else {
        authStore.logout()
      }
    }
    return Promise.reject(error)
  }
)

export default apiClient
