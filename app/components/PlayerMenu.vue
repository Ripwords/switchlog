<script setup lang="ts">
import { authClient } from '../utils/client'
const emit = defineEmits<{ calendar: [] }>()
function calendar() {
  open.value = false
  emit('calendar')
}
defineProps<{ name: string; linked: boolean; avatar?: string | null }>()
const colorMode = useColorMode()
const failedImage = ref('')
const open = ref(false)
const removing = ref(false)
const codeSent = ref(false)
const code = ref('')
const busy = ref(false)
const message = ref('')

async function action(kind: 'logout' | 'disconnect' | 'delete') {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    if (kind === 'logout' && (await authClient().signOut()).error) throw Error()
    if (kind === 'disconnect') {
      if (!window.confirm('Erase this Nintendo connection, game library and daily history from Switchlog?'))
        return
      await $fetch('/api/nintendo/disconnect', { method: 'POST', headers: { 'x-switchlog': '1' } })
    }
    if (kind === 'delete') {
      const result = await authClient().deleteUser(codeSent.value ? { token: code.value.trim() } : {})
      if (result.error) throw Error()
      if (!codeSent.value) {
        codeSent.value = true
        return
      }
    }
    window.location.reload()
  } catch {
    message.value =
      kind === 'delete' && codeSent.value
        ? 'Check the code or request a new one.'
        : 'Couldn’t complete this change. Please try again.'
  } finally {
    busy.value = false
  }
}
function settings() {
  open.value = true
  removing.value = false
  codeSent.value = false
  code.value = ''
  message.value = ''
}
</script>

<template>
  <button class="profile" aria-label="Account settings" @click="settings">
    <span class="avatar" aria-hidden="true">
      <img
        v-if="avatar && failedImage !== avatar"
        :src="avatar"
        alt=""
        referrerpolicy="no-referrer"
        @error="failedImage = avatar"
      />
      <template v-else>{{ Array.from(name)[0]?.toUpperCase() }}</template> </span
    ><span>{{ name }}</span
    ><UIcon name="i-lucide-chevron-down" />
  </button>
  <USlideover v-model:open="open" title="Account settings" :description="name">
    <template #body>
      <div class="account">
        <label>
          Appearance
          <select v-model="colorMode.preference" class="control">
            <option value="system">Use device setting</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <button class="control" :disabled="busy" @click="action('logout')">Sign out</button>
        <button v-if="linked" class="control" :disabled="busy" @click="calendar">
          Calendar and Extended History
        </button>
        <button v-if="linked" class="control" :disabled="busy" @click="action('disconnect')">
          Disconnect Nintendo and erase play data
        </button>
        <button v-if="!removing" class="alternate" @click="removing = true">Delete Switchlog account</button>
        <form v-else @submit.prevent="action('delete')">
          <p>Confirming deletion permanently removes your account and stored activity.</p>
          <template v-if="codeSent">
            <p>We emailed you a confirmation code. It expires in 10 minutes.</p>
            <label
              >Deletion code<input
                v-model.trim="code"
                autocomplete="one-time-code"
                autocapitalize="off"
                spellcheck="false"
                required
            /></label>
          </template>
          <button class="primary" :disabled="busy">
            {{ codeSent ? 'Permanently delete account' : 'Email deletion code' }}
          </button>
          <button type="button" class="alternate" :disabled="busy" @click="settings">Cancel</button>
        </form>
        <p v-if="message" role="alert">{{ message }}</p>
      </div>
    </template>
  </USlideover>
</template>
