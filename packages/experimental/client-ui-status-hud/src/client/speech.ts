/**
 * Pluggable speech-output seam used by the status HUD broadcast controller.
 * The default implementation uses the browser Web Speech API (`speechSynthesis`)
 * so zero API keys are required; future adapters can route the same text to
 * DSH `text-to-speech` or a smart-glasses audio channel.
 */

/** Minimal speech synthesis adapter consumed by the broadcast controller. */
export interface SpeechBroadcastAdapter {
  /** Whether speech output is currently usable in this environment. */
  isSupported(): boolean
  /**
   * Speak a short status sentence, replacing any previous utterance in progress.
   * @param text - plain spoken sentence.
   * @param localeId - active UI locale id (for example `zh` or `en`).
   */
  speak(text: string, localeId: string): void
  /** Cancel any in-flight utterance immediately. */
  stop(): void
  /**
   * Subscribe to speaking-state transitions.
   * @param listener - invoked with `true` while speaking and `false` once idle.
   * @returns unsubscribe callback.
   */
  subscribeSpeaking(listener: (speaking: boolean) => void): () => void
}

const LOCALE_TO_BCP47: Readonly<Record<string, string>> = {
  zh: 'zh-CN',
  en: 'en-US',
  ja: 'ja-JP',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  ru: 'ru-RU',
  pt: 'pt-BR',
}

function toSpeechLang(localeId: string): string {
  const base = localeId.toLowerCase().split('-')[0] ?? 'en'
  return LOCALE_TO_BCP47[base] ?? localeId
}

/**
 * Create a browser Web Speech API adapter with graceful fallback when
 * `speechSynthesis` or `SpeechSynthesisUtterance` is unavailable.
 * @returns a {@link SpeechBroadcastAdapter} backed by `globalThis.speechSynthesis`.
 */
export function createWebSpeechAdapter(): SpeechBroadcastAdapter {
  const listeners = new Set<(speaking: boolean) => void>()
  let speaking = false
  let activeToken = 0

  const setSpeaking = (next: boolean): void => {
    if (speaking === next) return
    speaking = next
    for (const listener of listeners) listener(next)
  }

  const getSynth = (): SpeechSynthesis | undefined => {
    if (typeof globalThis.speechSynthesis === 'undefined') return undefined
    if (typeof globalThis.SpeechSynthesisUtterance === 'undefined') return undefined
    return globalThis.speechSynthesis
  }

  return {
    isSupported: () => getSynth() !== undefined,
    speak: (text, localeId) => {
      const synth = getSynth()
      const trimmed = text.trim()
      if (synth === undefined || trimmed.length === 0) return
      activeToken += 1
      const token = activeToken
      synth.cancel()
      const utterance = new SpeechSynthesisUtterance(trimmed)
      utterance.lang = toSpeechLang(localeId)
      utterance.rate = 1.05
      utterance.onstart = () => {
        if (token === activeToken) setSpeaking(true)
      }
      utterance.onend = () => {
        if (token === activeToken) setSpeaking(false)
      }
      utterance.onerror = () => {
        if (token === activeToken) setSpeaking(false)
      }
      setSpeaking(true)
      synth.speak(utterance)
    },
    stop: () => {
      activeToken += 1
      getSynth()?.cancel()
      setSpeaking(false)
    },
    subscribeSpeaking: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
