import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Toaster } from 'sonner'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ThemeProvider } from './context/ThemeContext'
import { AppLayout } from './layouts/AppLayout'
import { SignIn } from './pages/SignIn'
import { Dashboard } from './pages/Dashboard'
import { ImportBackup } from './pages/ImportBackup'
import { PrivateOverview } from './pages/PrivateOverview'
import { NotFound } from './pages/NotFound'

function OwnerRoute({ children }) {
  const { isOwner, loading } = useAuth()
  if (loading) return <div className="skeleton" />
  if (!isOwner) return <NotFound />
  return children
}

function GuardedApp() {
  const { loading, isAuthorized } = useAuth()
  if (loading) {
    return <div className="auth-page"><div className="skeleton" style={{ width: 360, height: 180 }} /></div>
  }
  if (!isAuthorized) return <SignIn />
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/import-backup" element={<OwnerRoute><ImportBackup /></OwnerRoute>} />
        <Route path="/private-overview" element={<OwnerRoute><PrivateOverview /></OwnerRoute>} />
        <Route path="*" element={<NotFound />} />
      </Route>
      <Route path="/signin" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Toaster richColors position="top-right" />
          <GuardedApp />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  )
}
