import test from 'node:test'
import assert from 'node:assert/strict'
import { forgetSignIn, pendingSignIn, rememberSignIn } from '../app/utils/pending-sign-in.ts'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key)
  }
}

test('a requested sign-in survives a reload until its email expires', () => {
  const storage = memoryStorage()
  assert.equal(pendingSignIn(storage, 0), null)
  rememberSignIn(storage, 'test@example.org', 1000)
  assert.deepEqual(pendingSignIn(storage, 21_000), { email: 'test@example.org', resendIn: 40 })
  assert.deepEqual(pendingSignIn(storage, 120_000), { email: 'test@example.org', resendIn: 0 })
  assert.equal(pendingSignIn(storage, 1000 + 10 * 60_000), null)
  assert.equal(pendingSignIn(storage, 21_000), null, 'an expired request is erased')
  rememberSignIn(storage, 'test@example.org', 1000)
  forgetSignIn(storage)
  assert.equal(pendingSignIn(storage, 1000), null)
})

test('unreadable or blocked storage falls back to the email form', () => {
  const storage = memoryStorage()
  for (const value of ['{', 'null', '{}', '{"email":1,"sentAt":1}']) {
    storage.setItem('switchlog-sign-in', value)
    assert.equal(pendingSignIn(storage, 1), null)
  }
  const blocked = () => {
    throw new Error('blocked')
  }
  const denied = { getItem: blocked, setItem: blocked, removeItem: blocked }
  rememberSignIn(denied, 'test@example.org', 1)
  forgetSignIn(denied)
  assert.equal(pendingSignIn(denied, 1), null)
})
