import { useCallback, useEffect, useRef, useState } from 'react'

interface Recognition {
  lang: string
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
const Recognizer = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition

export function useVoice(append: (value: string) => void) {
  const recognition = useRef<Recognition | null>(null)
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [notice, setNotice] = useState('')
  const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window

  const stop = useCallback((reset = true) => {
    if (recognition.current) {
      recognition.current.onresult = null
      recognition.current.onend = null
      recognition.current.onerror = null
      recognition.current.abort()
      recognition.current = null
    }
    if (canSpeak) window.speechSynthesis.cancel()
    if (reset) {
      setListening(false)
      setSpeaking(false)
    }
  }, [canSpeak])
  useEffect(() => () => stop(false), [stop])

  function listen() {
    if (!Recognizer) {
      setNotice('This browser does not support voice input. Type your request in the composer.')
      return
    }
    if (recognition.current) {
      recognition.current.stop()
      return
    }
    const input = new Recognizer()
    recognition.current = input
    input.lang = 'en-IN'
    input.onresult = event => {
      const transcript = Array.from(event.results).map(result => result[0]?.transcript ?? '').join(' ').trim()
      if (transcript) {
        append(transcript)
        setNotice('Review the transcription and send it when ready.')
      }
    }
    input.onerror = event => {
      setNotice(['not-allowed', 'service-not-allowed'].includes(event.error)
        ? 'Microphone access was denied. You can type instead.'
        : 'Voice input did not finish. Try again or type your request.')
    }
    input.onend = () => {
      recognition.current = null
      setListening(false)
    }
    try {
      input.start()
      setListening(true)
      setNotice('Listening. Press Stop microphone to finish.')
    } catch {
      recognition.current = null
      setNotice('The microphone could not start. You can type instead.')
    }
  }

  function speak(text: string) {
    if (!canSpeak) return
    window.speechSynthesis.cancel()
    if (speaking) {
      setSpeaking(false)
      return
    }
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN'
    utterance.onend = () => setSpeaking(false)
    utterance.onerror = () => {
      setSpeaking(false)
      setNotice('This device could not read the reply aloud.')
    }
    setSpeaking(true)
    window.speechSynthesis.speak(utterance)
  }

  return { listening, speaking, notice, canSpeak, listen, speak, stop }
}
