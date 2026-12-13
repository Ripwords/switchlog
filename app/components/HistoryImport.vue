<script setup lang="ts">
import { archiveLimit, readArchive } from '../../shared/archive'
const emit = defineEmits<{ changed: [date: string | null] }>()
const preview = shallowRef<ReturnType<typeof readArchive>>()
const message = ref('')
const busy = ref(false)
async function select(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  preview.value = undefined
  busy.value = true
  message.value = ''
  try {
    if (file.size > archiveLimit) throw Error()
    preview.value = readArchive(JSON.parse(await file.text()))
  } catch {
    message.value = 'Choose a valid Switchlog history export up to 1 MB.'
  } finally {
    busy.value = false
  }
}
async function save(remove = false) {
  if (busy.value || (!remove && !preview.value)) return
  if (
    remove &&
    !window.confirm('Remove all imported days? Nintendo Store records will stay in your calendar.')
  )
    return
  busy.value = true
  message.value = ''
  try {
    const headers = { 'x-switchlog': '1' }
    if (remove) {
      await $fetch('/api/calendar/import', { method: 'DELETE', headers })
      message.value = 'Imported days removed.'
      emit('changed', null)
    } else {
      const result = await $fetch('/api/calendar/import', {
        method: 'POST',
        headers,
        body: preview.value!.file
      })
      message.value = result.added
        ? 'Added ' + result.added + (result.added === 1 ? ' day.' : ' days.')
        : 'No missing dates to add.'
      if (result.added) emit('changed', result.first)
    }
    preview.value = undefined
  } catch {
    message.value = 'Could not update your history. Try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <details class="archive">
    <summary>Import older play days</summary>
    <p>
      Already paired your console with Nintendo Switch Parental Controls?
      <a href="/switchlog_history.py" download>Download the local helper</a> and run
      <code>uv run switchlog_history.py</code> in its folder.
    </p>
    <p>
      Choose your own profile, then select the resulting <code>switchlog-history.json</code> file. Only dates,
      game IDs, titles and minutes are sent when you confirm.
    </p>
    <input
      type="file"
      accept=".json"
      aria-label="Choose Switchlog history export"
      :disabled="busy"
      @change="select"
    />
    <template v-if="preview">
      <p>
        {{ preview.days }} recorded days from {{ preview.first }} to {{ preview.last }}. Existing dates will
        be skipped.
      </p>
      <button class="control" :disabled="busy" @click="save()">Add missing days</button>
    </template>
    <p v-if="message" role="status">{{ message }}</p>
    <button type="button" class="remove" :disabled="busy" @click="save(true)">Remove imported days</button>
  </details>
</template>

<style scoped>
.archive {
  margin-top: 16px;
  border-top: 1px solid var(--stroke);
  padding-top: 14px;
  font-size: 13px;
  overflow-wrap: anywhere;
}
summary {
  font-weight: 600;
  cursor: pointer;
}
p {
  margin: 10px 0;
  color: var(--dim);
}
a,
.remove {
  color: var(--ui-primary);
  text-decoration: underline;
}
input {
  width: 100%;
  font-size: 12px;
}
input::file-selector-button {
  padding: 6px 10px;
  background: #f3f3f6;
  cursor: pointer;
  border-radius: 6px;
  margin-right: 6px;
}
.remove {
  margin-top: 14px;
  font-size: 12px;
}
</style>
