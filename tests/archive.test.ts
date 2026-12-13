import assert from 'node:assert/strict'
import test from 'node:test'
import { readArchive, importDays } from '../shared/archive.ts'

const row = { date: '2025-02-28', applicationId: '0100000000000001', title: 'Lake', minutes: 35 }
const payload = { format: 'switchlog-calendar-v1', records: [row] }
test('exports discard unrecognized fields before transmission', () => {
  const clean = readArchive({
    ...payload,
    playerId: 'private',
    records: [{ ...row, pin: 'private', player: 'name' }]
  })
  assert.deepEqual(clean.file, payload)
  assert.deepEqual(importDays(payload), { '2025-02-28': [row] })
})
test('invalid dates, duplicate games, unreasonable durations and raw reports are rejected', () => {
  for (const change of [
    { date: '2025-02-29' },
    { date: '2099-01-10' },
    { applicationId: 'bad' },
    { minutes: 0 },
    { minutes: 3.1 },
    { minutes: 1441 }
  ])
    assert.throws(() => readArchive({ ...payload, records: [{ ...row, ...change }] }))
  assert.throws(() => readArchive({ ...payload, records: [row, row] }))
  assert.throws(() => readArchive({ summary: { players: [] } }))
})
