import { useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'

export function SignIn() {
  const { authError } = useAuth()
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)

  async function sendCode(e) {
    e.preventDefault()
    setLoading(true)
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: true },
      })
      if (error) throw error
      setSent(true)
      toast.success('Verification code sent to your email')
    } catch (err) {
      toast.error(err.message || 'Could not send the code')
    } finally {
      setLoading(false)
    }
  }

  async function verify(e) {
    e.preventDefault()
    setLoading(true)
    try {
      const { error } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: otp.trim(),
        type: 'email',
      })
      if (error) throw error
      toast.success('Signed in')
    } catch (err) {
      toast.error(err.message || 'Invalid code')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="card auth-card">
        <h1 style={{ marginTop: 0, fontSize: 28 }}>House Construction Tracker</h1>
        <p className="muted">Sign in with a one-time code. Only authorized accounts can enter.</p>
        {authError && <p className="badge invalid">{authError}</p>}
        {!sent ? (
          <form onSubmit={sendCode}>
            <label>
              Email
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </label>
            <button className="btn" type="submit" disabled={loading}>
              {loading ? 'Sending…' : 'Send verification code'}
            </button>
          </form>
        ) : (
          <form onSubmit={verify}>
            <label>
              Code sent to {email}
              <input
                inputMode="numeric"
                required
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                placeholder="6-digit code"
              />
            </label>
            <div className="row">
              <button className="btn" type="submit" disabled={loading}>
                {loading ? 'Verifying…' : 'Verify and sign in'}
              </button>
              <button className="btn secondary" type="button" onClick={() => setSent(false)}>
                Use a different email
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
