import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'
import { InstallButton } from '../components/InstallButton'

export function AppLayout() {
  const { profile, isOwner, signOut } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const [open, setOpen] = useState(false)

  const nav = (
    <>
      <NavLink className="nav-btn" to="/" end onClick={() => setOpen(false)}>Dashboard</NavLink>
      {isOwner && (
        <>
          <NavLink className="nav-btn" to="/import-backup" onClick={() => setOpen(false)}>
            Import & Backup
          </NavLink>
          <NavLink className="nav-btn" to="/private-overview" onClick={() => setOpen(false)}>
            Private Overview
          </NavLink>
        </>
      )}
    </>
  )

  return (
    <div className="app-shell">
      {open && <div className="overlay" onClick={() => setOpen(false)} />}
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">
          <h1>House Tracker</h1>
          <p>Construction expense & fund tracker</p>
        </div>
        <nav>{nav}</nav>
        <div className="sidebar-foot">
          <div className="helper-chip">{profile?.name} · {profile?.role}</div>
          <InstallButton />
          <button className="btn secondary" type="button" onClick={toggleTheme}>
            {theme === 'light' ? 'Dark mode' : 'Light mode'}
          </button>
          <button className="btn secondary" type="button" onClick={signOut}>Sign out</button>
        </div>
      </aside>
      <div className="main">
        <div className="topbar">
          <div className="row">
            <button className="icon-btn mobile-nav" type="button" onClick={() => setOpen(true)} aria-label="Open menu">
              Menu
            </button>
          </div>
        </div>
        <Outlet />
      </div>
    </div>
  )
}
