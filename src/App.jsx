
import { useEffect, useState } from 'react'
import { supabase } from './lib/supabaseClient'

function App() {
  const [status, setStatus] = useState('Checking connection...')
  const [balances, setBalances] = useState([])

  useEffect(() => {
    async function testConnection() {
      const { data, error } = await supabase
        .from('balance_accounts')
        .select('*')
        .order('account_type')

      if (error) {
        setStatus(`Connection failed: ${error.message}`)
        return
      }

      setBalances(data || [])
      setStatus('Supabase connected successfully!')
    }

    testConnection()
  }, [])

  return (
    <div style={{ padding: '30px', fontFamily: 'Arial' }}>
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
