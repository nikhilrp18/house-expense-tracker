import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { useTheme } from '../context/useTheme'
import { InstallButton } from '../components/InstallButton'

export function AppLayout() {
  const { authEnabled, signOut } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const [open, setOpen] = useState(false)

  const nav = (
    <>
      <NavLink className="nav-btn" to="/" end onClick={() => setOpen(false)}>Dashboard</NavLink>
      <NavLink className="nav-btn" to="/import-backup" onClick={() => setOpen(false)}>
        Import & Backup
      </NavLink>
      <NavLink className="nav-btn" to="/private-overview" onClick={() => setOpen(false)}>
        Private Overview
      </NavLink>
    </>
  )

  return (
    <div className="app-shell">
      {open && <div className="overlay" onClick={() => setOpen(false)} aria-hidden="true" />}
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div className="brand">
            <h1>House Tracker</h1>
            <p>Construction expense & fund tracker</p>
          </div>
          {open && (
            <button
              className="icon-btn mobile-nav"
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close menu"
            >
              ×
            </button>
          )}
        </div>
        <nav>{nav}</nav>
        <div className="sidebar-foot">
          <div className="helper-chip">Direct Access Mode</div>
          <InstallButton />
          <button className="btn secondary" type="button" onClick={toggleTheme}>
            {theme === 'light' ? 'Dark mode' : 'Light mode'}
          </button>
          {authEnabled && (
            <button className="btn secondary" type="button" onClick={signOut}>Sign out</button>
          )}
        </div>
      </aside>
      <main className="main">
        <div className="mobile-header">
          <button
            className="icon-btn mobile-nav"
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            aria-expanded={open}
          >
            ☰ Menu
          </button>
          <span className="mobile-brand">House Tracker</span>
        </div>
        <Outlet />
      </main>
    </div>
  )
}
