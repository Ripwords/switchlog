import test from 'node:test'
import assert from 'node:assert/strict'
import { account, parseHistory, pull, historyUrl, SignInRequired } from '../server/utils/nintendo.ts'
import { authorized } from '../server/utils/authorization.ts'
import { exchange, loginRequest } from '../server/utils/login.ts'
const row = {
  titleId: '001',
  titleName: 'Dusk',
  platform: 'Nintendo Switch',
  totalPlayedMinutes: 105,
  imageUrl: 'https://example.org/dusk.jpg',
  totalPlayedDays: 5,
  firstPlayedAt: '2025-02-14',
  lastPlayedAt: '2026-02-17'
}
const payload = {
  playHistories: [
    row,
    { ...row, platform: 'Nintendo Switch 2', imageUrl: 'javascript:alert(1)' },
    { ...row, platform: 'Wii U', titleId: '002' }
  ],
  recentPlayHistories: [
    {
      playedDate: '2026-02-17',
      dailyPlayHistories: [
        { titleId: '001', totalPlayedMinutes: 24 },
        { titleId: '002', totalPlayedMinutes: 7 }
      ]
    }
  ]
}
test('Nintendo activity retains system, first and last dates, minutes, days and safe artwork', () => {
  const data = parseHistory(payload)
  assert.equal(data.games.length, 2)
  assert.equal(data.games[0]?.image, row.imageUrl)
  assert.equal(data.games[1]?.image, null)
  assert.equal(data.games[0]?.days, 5)
  assert.equal(data.games[0]?.minutes, 105)
  assert.equal(data.games[0]?.first, '2025-02-14T00:00:00.000Z')
  assert.equal(data.games[0]?.played, '2026-02-17T00:00:00.000Z')
  assert.deepEqual(data.daily['2026-02-17'], [{ title: 'Dusk', minutes: 24, date: '2026-02-17' }])
  const invalid = { ...payload.recentPlayHistories[0], playedDate: '2026-02-29' }
  assert.deepEqual(parseHistory({ ...payload, recentPlayHistories: [invalid] }).daily, {})
  assert.throws(() => parseHistory({ playHistories: [] }))
  assert.throws(() => parseHistory({ playHistories: [{ ...row, totalPlayedMinutes: -1 }] }))
})
test('direct calls use the account token on the Nintendo API only', async () => {
  const calls: string[] = []
  const fake: typeof fetch = async (url, init) => {
    calls.push(String(url))
    assert.equal(init?.redirect, 'error')
    if (String(url).endsWith('/api/token')) return Response.json({ access_token: 'short-lived' })
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer short-lived')
    if (String(url).endsWith('/users/me'))
      return Response.json({ id: '123', nickname: 'test', email: 'unused' })
    assert.equal(url, historyUrl)
    return Response.json(payload)
  }
  const history = await pull('dummy', fake)
  assert.equal(history.games.length, 2)
  assert.deepEqual(await account('dummy', fake), { id: '123', profile: { name: 'test', avatar: null } })
  assert.ok(calls.every((u) => new URL(u).hostname.endsWith('.nintendo.com')))
  await assert.rejects(
    pull('dummy', async () => new Response(null, { status: 401 })),
    SignInRequired
  )
})
test('Nintendo callback checks state and scheme before exchange', async () => {
  const login = loginRequest()
  const callback =
    new URL(login.url).searchParams.get('redirect_uri') + '#session_token_code=sample&state=' + login.state
  const fake: typeof fetch = async (_url, init) => {
    assert.equal(new URLSearchParams(String(init?.body)).get('session_token_code_verifier'), login.verifier)
    return Response.json({ session_token: 'sample' })
  }
  await assert.rejects(exchange(callback, loginRequest(), fake))
  await assert.rejects(exchange('https://example.org/' + callback, login, fake))
  assert.equal(await exchange(callback, login, fake), 'sample')
})
test('cron fails closed', () => {
  assert.equal(authorized('Bearer undefined', ''), false)
  assert.equal(authorized('Bearer bad', 'abc'), false)
  assert.equal(authorized('Bearer abc', 'abc'), true)
})

test('uses only Nintendo profile artwork and keeps play history available when the profile is down', async () => {
  const avatar = 'https://cdn-image-example.baas.nintendo.com/1/icon'
  let profile = Response.json({ id: 'abc', nickname: '  Nina ', imageUri: avatar })
  const fake: typeof fetch = async (url) => {
    if (String(url).endsWith('/api/token')) return Response.json({ access_token: 'short-lived' })
    if (String(url).endsWith('/users/me')) return profile
    return Response.json(payload)
  }
  assert.deepEqual((await account('dummy', fake)).profile, { name: 'Nina', avatar })
  profile = Response.json({
    id: 'abc',
    imageUrl: 'https://nintendo.com.example.org/a',
    mii: { imageOrigin: 'bad.invalid', id: '1', etag: '1' }
  })
  assert.equal((await account('dummy', fake)).profile.avatar, null)
  profile = new Response(null, { status: 503 })
  assert.equal((await pull('dummy', fake)).games.length, 2)
})

test('daily Nintendo activity distinguishes platforms and retains missing library titles', () => {
  const day = {
    playedDate: '2026-10-10',
    dailyPlayHistories: [
      { ...row, totalPlayedMinutes: 20 },
      { ...row, platform: 'Nintendo Switch 2', totalPlayedMinutes: 45 },
      { ...row, titleId: '003', titleName: 'Sky', totalPlayedMinutes: 15 },
      { ...row, titleId: '004', platform: 'Wii U' }
    ]
  }
  const history = parseHistory({ ...payload, recentPlayHistories: [day] })
  assert.deepEqual(
    history.daily[day.playedDate]?.map((item) => [item.gameId, item.title, item.minutes]),
    [
      ['Switch/001', 'Dusk', 20],
      ['Switch 2/001', 'Dusk', 45],
      ['Switch/003', 'Sky', 15]
    ]
  )
})
