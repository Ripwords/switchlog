<script setup lang="ts">
import { authClient } from '../utils/client'
const props = defineProps<{ guest: boolean; reconnect: boolean }>()
const email = ref('')
const sent = ref(false)
const busy = ref(false)
const message = ref(
  useRequestURL().searchParams.get('link') === 'invalid'
    ? 'This sign-in link has expired or was already used. Request a new one.'
    : ''
)
const cooldown = ref(0)
let timer: ReturnType<typeof setInterval> | undefined
onUnmounted(() => clearInterval(timer))

function waitToResend() {
  clearInterval(timer)
  cooldown.value = 60
  timer = setInterval(() => {
    if (--cooldown.value <= 0) clearInterval(timer)
  }, 1000)
}

const url = ref('')
const callback = ref('')
const consent = ref(false)
const headers = { 'x-switchlog': '1' }

async function submit() {
  if (busy.value || (props.guest && cooldown.value > 0 && sent.value)) return
  busy.value = true
  message.value = ''
  try {
    if (props.guest) {
      const result = await authClient().signIn.magicLink({
        email: email.value.trim().toLowerCase(),
        callbackURL: '/',
        errorCallbackURL: '/?link=invalid'
      })
      if (result.error) {
        message.value =
          result.error.status === 429
            ? 'Too many requests. Please wait a minute before trying again.'
            : 'Couldn’t send a sign-in link. Please check your email address and try again.'
        return
      }
      sent.value = true
      waitToResend()
      return
    } else if (!url.value) {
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
    message.value = props.guest
      ? 'Sign-in unavailable. Please try again.'
      : 'Couldn’t link this account. Use a fresh link and make sure it isn’t connected to another player.'
    url.value = ''
  } finally {
    busy.value = false
  }
}
function changeEmail() {
  sent.value = false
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
            We sent a one-time link to <strong>{{ email }}</strong
            >. It expires in 10 minutes.
          </p>
          <button class="primary" :disabled="busy || cooldown > 0">
            {{ busy ? 'Sending…' : cooldown ? 'Resend in ' + cooldown + 's' : 'Resend link' }}
          </button>
          <button type="button" class="alternate" :disabled="busy" @click="changeEmail">
            Use another email
          </button>
        </template>
        <template v-else>
          <h2>Sign in to Switchlog</h2>
          <p>
            Enter your email for a one-time sign-in link. If you’re new, opening the link creates your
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
