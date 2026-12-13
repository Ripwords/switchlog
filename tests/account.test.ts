import assert from 'node:assert/strict'
import test from 'node:test'
import { verifiedTeam } from '../scripts/account.ts'
const correct = { username: 'Ripwords', email: 'teohjjteoh@gmail.com' }
const team = { id: 'team_example', slug: 'ripwords-projects', membership: { role: 'OWNER' } }
test('publication verifies both identities, email and only one owned personal team', () => {
  assert.equal(verifiedTeam(correct, [team], 'Ripwords'), team)
  assert.throws(() => verifiedTeam({ ...correct, username: 'thetechyhub' }, [team], 'Ripwords'))
  assert.throws(() => verifiedTeam({ ...correct, email: 'someone@example.org' }, [team], 'Ripwords'))
  assert.throws(() => verifiedTeam(correct, [team], 'other'))
  assert.throws(() => verifiedTeam(correct, [team, team], 'Ripwords'))
  assert.throws(() => verifiedTeam(correct, [{ ...team, slug: 'thetechyhubs-projects' }], 'Ripwords'))
  assert.throws(() => verifiedTeam(correct, [{ ...team, membership: { role: 'MEMBER' } }], 'Ripwords'))
})
