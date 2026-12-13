interface Team {
  id: string
  slug: string
  membership?: { role: string }
}
export function verifiedTeam(user: { username?: string; email?: string }, teams: Team[], github: string) {
  if (user.username?.toLowerCase() !== 'ripwords' || user.email?.toLowerCase() !== 'teohjjteoh@gmail.com') {
    throw Error('Sign in to Vercel as Ripwords with the expected email.')
  }
  if (github.toLowerCase() !== 'ripwords') throw Error('Select Ripwords in GitHub CLI.')
  const owned = teams.filter(
    (t) => /^ripwords(?:s?-projects)?$/i.test(t.slug) && t.membership?.role === 'OWNER'
  )
  if (owned.length !== 1 || !owned[0]?.id)
    throw Error('Cannot uniquely verify an owned Ripwords team. No changes made.')
  return owned[0]
}
