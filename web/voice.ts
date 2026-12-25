import { useCallback, useEffect, useRef, useState } from 'react'

interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
const speechWindow = window as Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}
type Status = 'idle' | 'listening' | 'processing'
const join = (first: string, next: string) => [first, next].filter(Boolean).join(' ')

export function useVoice(onTranscript: (value: string) => void) {
  const recognition = useRef<Recognition | null>(null)
  const restart = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const keepListening = useRef(false)
  const update = useRef(onTranscript)
  update.current = onTranscript
  const [status, setStatus] = useState<Status>('idle')
  const [speaking, setSpeaking] = useState(false)
  const [notice, setNotice] = useState('')
  const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window

  const stop = useCallback((reset = true) => {
    keepListening.current = false
    clearTimeout(restart.current)
    if (recognition.current) {
      const input = recognition.current
      input.onresult = input.onend = input.onerror = null
      recognition.current = null
      input.abort()
    }
    if (canSpeak) window.speechSynthesis.cancel()
    if (reset) { setStatus('idle'); setSpeaking(false); setNotice('') }
  }, [canSpeak])
  useEffect(() => () => stop(false), [stop])

  function listen() {
    const Recognizer = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
    if (!Recognizer) {
      setNotice('Voice input isn’t supported in this browser. You can type your request.')
      return
    }
    if (keepListening.current) {
      keepListening.current = false
      clearTimeout(restart.current)
      if (recognition.current) {
        setStatus('processing')
        setNotice('Finishing the transcription…')
        recognition.current.stop()
      } else {
        setStatus('idle')
        setNotice('Microphone stopped. Review your draft before sending.')
      }
      return
    }
    if (recognition.current) return
    keepListening.current = true
    let committed = ''
    let idleRestarts = 0
    const start = () => {
      if (!keepListening.current) return
      const input = new Recognizer()
      recognition.current = input
      input.lang = 'en-IN'
      input.continuous = true
      input.interimResults = true
      let transcript = ''
      let failed = false
      input.onresult = event => {
        if (recognition.current !== input) return
        // Each event contains the current session's cumulative results.
        transcript = Array.from(event.results).map(result => result[0]?.transcript ?? '').join(' ').trim()
        update.current(join(committed, transcript))
      }
      input.onerror = ({ error }) => {
        if (recognition.current !== input || error === 'no-speech' || error === 'aborted') return
        failed = true
        keepListening.current = false
        setStatus('idle')
        setNotice(['not-allowed', 'service-not-allowed'].includes(error)
          ? 'Microphone access was denied. Check browser permissions or type your request.'
          : 'Voice input stopped. You can review the draft, retry, or type.')
      }
      input.onend = () => {
        if (recognition.current !== input) return
        recognition.current = null
        committed = join(committed, transcript)
        idleRestarts = transcript ? 0 : idleRestarts + 1
        if (keepListening.current && idleRestarts <= 2) {
          restart.current = setTimeout(start, 180)
          return
        }
        keepListening.current = false
        setStatus('idle')
        if (!failed) setNotice(committed ? 'Microphone stopped. Review your draft before sending.' : 'No speech was captured. Try again or type your request.')
      }
      try {
        input.start()
        setStatus('listening')
        setNotice('Listening. Press Stop microphone when you’re finished.')
      } catch {
        recognition.current = null
        keepListening.current = false
        setStatus('idle')
        setNotice('The microphone could not start. You can type instead.')
      }
    }
    start()
  }

  function speak(text: string) {
    if (!canSpeak) return
    window.speechSynthesis.cancel()
    if (speaking) { setSpeaking(false); return }
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN'
    utterance.onend = () => setSpeaking(false)
    utterance.onerror = () => { setSpeaking(false); setNotice('This device could not read the reply aloud.') }
    setSpeaking(true)
    window.speechSynthesis.speak(utterance)
  }

  return { status, speaking, notice, canSpeak, listen, speak, stop }
}
