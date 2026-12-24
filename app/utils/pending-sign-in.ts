const key = 'switchlog-sign-in'
const lifetime = 10 * 60_000
export const resendDelay = 60

type SignInStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

// iOS can reload the Home Screen app while someone reads the code in Mail.
// Storage can be blocked, in which case sign-in still works without surviving a reload.
export function rememberSignIn(storage: SignInStorage, email: string, now = Date.now()) {
  try {
    storage.setItem(key, JSON.stringify({ email, sentAt: now }))
  } catch {}
}

export function forgetSignIn(storage: SignInStorage) {
  try {
    storage.removeItem(key)
  } catch {}
}

export function pendingSignIn(storage: SignInStorage, now = Date.now()) {
  try {
    const saved = JSON.parse(storage.getItem(key) ?? 'null')
    if (typeof saved?.email === 'string' && typeof saved.sentAt === 'number') {
      const age = now - saved.sentAt
      if (age >= 0 && age < lifetime)
        return {
          email: saved.email as string,
          resendIn: Math.max(0, resendDelay - Math.floor(age / 1000))
        }
    }
  } catch {}
  forgetSignIn(storage)
  return null
}
