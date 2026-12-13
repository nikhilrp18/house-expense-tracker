import { useMemo } from 'react'
import { AuthContext } from './useAuth'
import { OWNER_EMAIL } from '../lib/constants'

// Open-access mode: authentication is intentionally disabled so all pages are directly accessible.
export function AuthProvider({ children }) {
  const value = useMemo(
    () => ({
      session: null,
      user: {
        email: OWNER_EMAIL,
        id: 'open-access-owner',
      },
      profile: {
        email: OWNER_EMAIL,
        name: 'Owner',
        role: 'owner',
        is_active: true,
      },
      loading: false,
      authError: '',
      authEnabled: false,
      isOwner: true,
      isHelper: false,
      isAuthorized: true,
      signOut: async () => {},
    }),
    [],
  )

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}
