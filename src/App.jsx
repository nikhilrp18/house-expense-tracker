
import { useEffect, useState } from 'react'

function App() {
  const [status, setStatus] = useState('Initializing Supabase...')
  const [balances, setBalances] = useState([])

  useEffect(() => {
    async function testConnection() {
      try {
        const { supabase } = await import('./lib/supabaseClient')

        setStatus('Supabase initialized. Fetching balances...')

        const { data, error } = await supabase
          .from('balance_accounts')
          .select('*')
          .order('account_type')

        if (error) {
          setStatus(`Database error: ${error.message}`)
          return
        }

        setBalances(data || [])
        setStatus('Supabase connected successfully!')
      } catch (error) {
        setStatus(`Initialization error: ${error.message}`)
      }
    }

    testConnection()
  }, [])

  return (
    <div style={{ padding: '30px', fontFamily: 'Arial', color: '#222' }}>
      <h1>House Construction Tracker</h1>
      <h3>{status}</h3>

      {balances.map((item) => (
        <p key={item.id}>
          {item.account_type}: ₹{item.current_balance}
        </p>
      ))}
    </div>
  )
}

export default App
