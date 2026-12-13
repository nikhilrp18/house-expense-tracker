import { useEffect, useState } from 'react'

function isStandaloneMode() {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(display-mode: standalone)').matches
    || Boolean(window.navigator.standalone)
}

export function InstallButton() {
  const [promptEvent, setPromptEvent] = useState(null)
  const [installed, setInstalled] = useState(isStandaloneMode)
  const [iosHint, setIosHint] = useState(false)

  useEffect(() => {
    function onPrompt(e) {
      e.preventDefault()
      setPromptEvent(e)
    }
    function onInstalled() {
      setInstalled(true)
      setPromptEvent(null)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (installed) return null

  async function install() {
    if (promptEvent) {
      promptEvent.prompt()
      await promptEvent.userChoice
      setPromptEvent(null)
      return
    }
    setIosHint((prev) => !prev)
  }

  return (
    <>
      <button className="btn secondary" type="button" onClick={install}>
        Install app
      </button>
      {iosHint && (
        <span className="helper-chip">
          On mobile/desktop: use Browser Menu → Add to Home Screen / Install app
        </span>
      )}
    </>
  )
}
