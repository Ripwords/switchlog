<script setup lang="ts">
import { authClient } from '../utils/client'
const props = defineProps<{ guest: boolean; reconnect: boolean }>()
const register = ref(false)
const name = ref('')
const email = ref('')
const password = ref('')
const busy = ref(false)
const message = ref('')
const url = ref('')
const callback = ref('')
const consent = ref(false)
const headers = { 'x-switchlog': '1' }

async function submit() {
  busy.value = true
  message.value = ''
  try {
    if (props.guest) {
      const values = { email: email.value.trim(), password: password.value }
      const result = register.value
        ? await authClient().signUp.email({ ...values, name: name.value.trim() })
        : await authClient().signIn.email(values)
      if (result.error) {
        message.value = register.value
          ? 'Couldn’t create your account. Check the details or try signing in.'
          : 'Couldn’t sign in. Check your email and password.'
        return
      }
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
function changeMode() {
  register.value = !register.value
  message.value = ''
  password.value = ''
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
        <h2>{{ register ? 'Create an account' : 'Sign in to Switchlog' }}</h2>
        <label v-if="register"
          >Display name<input v-model.trim="name" autocomplete="nickname" required maxlength="40"
        /></label>
        <label>Email<input v-model="email" type="email" autocomplete="email" required /></label>
        <label
          >Switchlog password<input
            v-model="password"
            type="password"
            :autocomplete="register ? 'new-password' : 'current-password'"
            minlength="10"
            required
            :placeholder="register ? 'At least 10 characters' : ''"
        /></label>
        <button class="primary" :disabled="busy">{{ register ? 'Create account' : 'Sign in' }}</button>
        <button
          type="button"
          class="alternate"
          @click="changeMode"
        >
          {{ register ? 'Already registered? Sign in' : 'New here? Create account' }}
        </button>
      </template>
      <template v-else>
        <h2>{{ reconnect ? 'Reconnect Nintendo' : 'Link your Nintendo Account' }}</h2>
        <p>
          Switchlog is independent. It uses an unofficial Nintendo Store connection to read play history.
          Nintendo may show My Nintendo as the app requesting access.
        </p>
        <label class="consent"
          ><input v-model="consent" type="checkbox" required />I agree to store my Nintendo session encrypted
          on this server for automatic updates. I can disconnect and erase my play data at any time.</label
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
