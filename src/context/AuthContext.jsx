import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { OWNER_EMAIL } from '../lib/constants'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState('')

  async function loadProfile(currentSession) {
    if (!currentSession?.user?.email) {
      setProfile(null)
      return
    }
    const email = currentSession.user.email.toLowerCase()
    const { data, error } = await supabase
      .from('authorized_users')
      .select('email, name, role, is_active')
      .ilike('email', email)
      .maybeSingle()

    if (error || !data || data.is_active === false) {
      setAuthError('This account is not authorized to use the application.')
      await supabase.auth.signOut()
      setProfile(null)
      setSession(null)
      return
    }
    setAuthError('')
    setProfile(data)
  }

  useEffect(() => {
    let mounted = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return
      setSession(data.session)
      await loadProfile(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      loadProfile(next)
    })
    return () => {
      mounted = false
      sub.subscription.unsubscribe()
    }
  }, [])

  const email = session?.user?.email?.toLowerCase() || ''
  const isOwner = email === OWNER_EMAIL
  const isHelper = Boolean(profile) && !isOwner

  const value = useMemo(
    () => ({
      session,
      user: session?.user || null,
      profile,
      loading,
      authError,
      isOwner,
      isHelper,
      isAuthorized: Boolean(profile),
      signOut: () => supabase.auth.signOut(),
    }),
    [session, profile, loading, authError, isOwner, isHelper],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
