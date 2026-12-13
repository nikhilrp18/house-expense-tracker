import { useEffect, useState } from 'react'

export function InstallButton() {
  const [promptEvent, setPromptEvent] = useState(null)
  const [installed, setInstalled] = useState(false)
  const [iosHint, setIosHint] = useState(false)

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || window.navigator.standalone
    if (standalone) setInstalled(true)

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
    setIosHint(true)
  }

  return (
    <>
      <button className="btn secondary" type="button" onClick={install}>
        Install app
      </button>
      {iosHint && (
        <span className="helper-chip">
          On iPhone: Share → Add to Home Screen
        </span>
      )}
    </>
  )
}
