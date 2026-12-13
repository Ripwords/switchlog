import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { verifiedTeam } from './account.ts'
import { mailConfigured } from '../server/utils/mail.ts'
import { configured } from '../server/utils/vault.ts'
import { pooledUrl, windowMinutes } from '../server/utils/store.ts'

function read(cmd: string, ...args: string[]) {
  return execFileSync(cmd, args, {
    encoding: 'utf8',
    timeout: 30_000,
    stdio: ['ignore', 'pipe', 'inherit']
  }).trim()
}

async function main() {
  const { user } = JSON.parse(read('vercel', 'api', '/v2/user', '--raw'))
  const { teams } = JSON.parse(read('vercel', 'api', '/v2/teams?limit=100', '--raw'))
  const team = verifiedTeam(user, teams, read('gh', 'api', 'user', '--jq', '.login'))
  console.log('Verified Ripwords on GitHub and Vercel. Team', team.slug)
  if (process.argv.includes('--check')) return

  const name = 'switchlog'
  const repo = 'Ripwords/' + name
  if (existsSync('.vercel/project.json') || read('git', 'remote') || read('git', 'status', '--porcelain')) {
    throw Error('First publication only. Expected an unlinked repository with clean commits.')
  }
  const url = process.env.DATABASE_URL && pooledUrl(process.env.DATABASE_URL)
  if (!url || !/^[^.]+-pooler\..+\.neon\.tech$/.test(new URL(url).hostname))
    throw Error('A pooled Neon DATABASE_URL is required.')
  if (!configured()) throw Error('Set SWITCHLOG_KEY and BETTER_AUTH_SECRET before publishing.')
  if (!mailConfigured()) throw Error('Set RESEND_API_KEY and RESEND_FROM_EMAIL before publishing.')
  const vc = (...args: string[]) =>
    execFileSync('vercel', [...args, '--scope', team.id], { stdio: 'inherit' })
  vc('project', 'create', name)
  vc('link', '--project', name, '--team', team.id, '--yes')
  const link = JSON.parse(readFileSync('.vercel/project.json', 'utf8'))
  if (link.orgId !== team.id || link.projectName !== name) throw Error('Unexpected project link')
  const vars = {
    DATABASE_URL: url,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL,
    CRON_SECRET: process.env.CRON_SECRET || randomBytes(32).toString('hex'),
    SWITCHLOG_KEY: process.env.SWITCHLOG_KEY,
    SYNC_WINDOW_MINUTES: String(windowMinutes())
  }
  for (const [key, value] of Object.entries(vars)) {
    if (value)
      execFileSync(
        'vercel',
        ['env', 'add', key, '--environment', 'production', '--sensitive', '--scope', team.id, '--yes'],
        {
          input: value,
          stdio: ['pipe', 'inherit', 'inherit']
        }
      )
  }
  execFileSync('gh', ['repo', 'create', repo, '--private', '--source=.', '--remote=origin', '--push'], {
    stdio: 'inherit'
  })
  vc('git', 'connect', 'https://github.com/' + repo)
  vc('deploy', '--prod', '--yes', '--verify')
}
main().catch((error) => {
  console.error(
    error instanceof Error && !('status' in error)
      ? error.message
      : 'Publication stopped. Check CLI account and connectivity.'
  )
  process.exitCode = 1
})
