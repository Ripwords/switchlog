<script setup lang="ts">
import { authClient } from '../utils/client'
defineProps<{ name: string; linked: boolean }>()
const open = ref(false)
const removing = ref(false)
const password = ref('')
const failed = ref(false)
async function action(kind: 'logout' | 'disconnect' | 'delete') {
  failed.value = false
  try {
    if (kind === 'logout' && (await authClient().signOut()).error) throw Error()
    if (kind === 'disconnect') {
      if (!window.confirm('Erase this Nintendo connection, game library and daily history from Switchlog?'))
        return
      await $fetch('/api/nintendo/disconnect', { method: 'POST', headers: { 'x-switchlog': '1' } })
    }
    if (kind === 'delete' && (await authClient().deleteUser({ password: password.value })).error)
      throw Error()
    window.location.reload()
  } catch {
    failed.value = true
  } finally {
    password.value = ''
  }
}
function settings() {
  open.value = true
  removing.value = false
  failed.value = false
}
</script>

<template>
  <button
    class="profile"
    aria-label="Account settings"
    @click="settings"
  >
    <span class="avatar" aria-hidden="true" /><span>{{ name }}</span
    ><UIcon name="i-lucide-chevron-down" />
  </button>
  <USlideover v-model:open="open" title="Account settings" :description="name">
    <template #body>
      <div class="account">
        <button class="control" @click="action('logout')">Sign out</button>
        <button v-if="linked" class="control" @click="action('disconnect')">
          Disconnect Nintendo and erase play data
        </button>
        <button v-if="!removing" class="alternate" @click="removing = true">Delete Switchlog account</button>
        <form v-else @submit.prevent="action('delete')">
          <p>This permanently deletes your account and stored activity.</p>
          <label
            >Switchlog password<input
              v-model="password"
              type="password"
              required
              autocomplete="current-password"
          /></label>
          <button class="primary">Permanently delete account</button>
        </form>
        <p v-if="failed" role="alert">Couldn’t complete this change. Check your credentials and try again.</p>
      </div>
    </template>
  </USlideover>
</template>
