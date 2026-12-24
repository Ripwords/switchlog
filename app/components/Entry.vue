<script setup lang="ts">
import { authClient } from '../utils/client'
import { forgetSignIn, pendingSignIn, rememberSignIn, resendDelay } from '../utils/pending-sign-in'
const props = defineProps<{ guest: boolean; reconnect: boolean }>()
const email = ref('')
const sent = ref(false)
const busy = ref(false)
const message = ref(
  useRequestURL().searchParams.get('link') === 'invalid'
    ? 'This sign-in link has expired or was already used. Request a new one.'
    : ''
)
const { remaining: cooldown, startCooldown } = useCooldown()
const code = ref('')
onMounted(() => {
  const pending = props.guest && pendingSignIn(localStorage)
  if (!pending) return
  email.value = pending.email
  sent.value = true
  startCooldown(pending.resendIn)
})

const url = ref('')
const callback = ref('')
const consent = ref(false)
const headers = { 'x-switchlog': '1' }

async function requestEmail() {
  if (busy.value || (sent.value && cooldown.value > 0)) return
  busy.value = true
  message.value = ''
  try {
    const address = email.value.trim().toLowerCase()
    const { error } = await authClient().signIn.magicLink({
      email: address,
      callbackURL: '/',
      errorCallbackURL: '/?link=invalid'
    })
    if (error) {
      message.value =
        error.status === 429
          ? 'Too many requests. Please wait a minute before trying again.'
          : 'Couldn’t send a sign-in email. Please check your email address and try again.'
      return
    }
    code.value = ''
    sent.value = true
    // Drop ?link=invalid so a reload doesn't show the old link's error beside the new code.
    window.history.replaceState(window.history.state, '', '/')
    rememberSignIn(localStorage, address)
    startCooldown(resendDelay)
  } catch {
    message.value = 'Sign-in unavailable. Please try again.'
  } finally {
    busy.value = false
  }
}

async function verifyCode() {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    const { error } = await authClient().signIn.emailOtp({
      email: email.value.trim().toLowerCase(),
      otp: code.value.replace(/\D/g, '')
    })
    if (error) {
      message.value =
        error.status === 429
          ? 'Too many attempts. Please wait a minute before trying again.'
          : error.status === 403
            ? 'Too many incorrect codes. Request a new email.'
            : error.status === 400
              ? 'That code is incorrect or has expired. Use the latest email or request a new one.'
              : 'Sign-in unavailable. Please try again.'
      return
    }
    // Drop ?link=invalid so its message doesn't follow the player into the app.
    window.location.replace('/')
  } catch {
    message.value = 'Sign-in unavailable. Please try again.'
  } finally {
    busy.value = false
  }
}

async function linkNintendo() {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    if (!url.value) {
      const link = await $fetch('/api/nintendo/start', { method: 'POST', headers })
      url.value = link.url
      return
    } else {
      const value = callback.value
      callback.value = ''
      await $fetch('/api/nintendo/finish', {
        method: 'POST',
        headers,
        body: { callback: value, consent: consent.value }
      })
    }
    window.location.reload()
  } catch {
    message.value =
      'Couldn’t link this account. Use a fresh link and make sure it isn’t connected to another player.'
    url.value = ''
  } finally {
    busy.value = false
  }
}
function submit() {
  if (!props.guest) return linkNintendo()
  return sent.value ? verifyCode() : requestEmail()
}
function changeEmail() {
  forgetSignIn(localStorage)
  sent.value = false
  code.value = ''
  message.value = ''
}
</script>

<template>
  <section class="entry">
    <div class="intro">
      <h1>Your Switch<br />play journal.</h1>
      <p>See your most played games, total hours and daily activity in one private library.</p>
    </div>
    <form @submit.prevent="submit">
      <template v-if="guest">
        <template v-if="sent">
          <UIcon name="i-lucide-mail-check" class="size-9 text-primary" />
          <h2>Check your inbox</h2>
          <p role="status" class="recipient">
            We sent a link and a 6-digit code to <strong>{{ email }}</strong>. Enter the code here, or open
            the link in this browser. Both expire in 10 minutes.
          </p>
          <label
            >Sign-in code
            <input
              v-model="code"
              inputmode="numeric"
              autocomplete="one-time-code"
              pattern="\s*(\d\s*){6}"
              title="Enter the 6-digit code from your email"
              placeholder="123456"
              required
            />
          </label>
          <button class="primary" :disabled="busy">{{ busy ? 'Please wait…' : 'Sign in' }}</button>
          <button type="button" class="alternate" :disabled="busy || cooldown > 0" @click="requestEmail">
            {{ cooldown ? 'Resend in ' + cooldown + 's' : 'Resend email' }}
          </button>
          <button type="button" class="alternate" :disabled="busy" @click="changeEmail">
            Use another email
          </button>
        </template>
        <template v-else>
          <h2>Sign in to Switchlog</h2>
          <p>
            Enter your email to get a one-time sign-in link and code. If you’re new, using either creates your
            account.
          </p>
          <label
            >Email address
            <input
              v-model.trim="email"
              type="email"
              autocomplete="email"
              placeholder="you@example.com"
              :disabled="busy"
              required
            />
          </label>
          <button class="primary" :disabled="busy">
            {{ busy ? 'Sending…' : 'Email me a sign-in link' }}
          </button>
        </template>
      </template>
      <template v-else>
        <h2>{{ reconnect ? 'Reconnect Nintendo' : 'Link your Nintendo Account' }}</h2>
        <p>
          Switchlog is independent. It uses an unofficial Nintendo Store connection to read play history.
          Nintendo may show My Nintendo as the app requesting access.
        </p>
        <label class="consent"
          ><input v-model="consent" type="checkbox" required />I agree to store my Nintendo session encrypted
          on this server for automatic updates and save my Nintendo nickname, icon and play history. I can
          disconnect and erase this data at any time.</label
        >
        <template v-if="url">
          <a class="control" :href="url" target="_blank" rel="noopener noreferrer"
            >Sign in at Nintendo <UIcon name="i-lucide-arrow-up-right"
          /></a>
          <p>
            On Nintendo’s site, right-click or long-press “Select this person” and copy the link. Return here
            within 10 minutes. Keep the link private.
          </p>
          <label
            >One-time return link<input
              v-model="callback"
              autocomplete="off"
              type="password"
              required
              maxlength="4096"
              placeholder="npf…://auth#…"
          /></label>
        </template>
        <button class="primary" :disabled="busy || !consent">
          {{ url ? 'Link and sync games' : 'Start connection' }}
        </button>
      </template>
      <p v-if="message" role="alert">{{ message }}</p>
    </form>
  </section>
</template>
