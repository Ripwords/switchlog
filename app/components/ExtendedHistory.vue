<script setup lang="ts">
import type { ExtendedStatus } from '../../shared/library'
import { monthOffset } from '../../shared/calendar'

const props = defineProps<{ connection?: ExtendedStatus; earliest: string }>()
const emit = defineEmits<{ changed: [date: string | null] }>()
const headers = { 'x-switchlog': '1' }
const busy = ref(false)
const consent = ref(false)
const callback = ref('')
const url = ref('')
const choices = ref<string[]>([])
const index = ref(-1)
const message = ref('')
const step = ref<'idle' | 'start' | 'authorize' | 'device' | 'profile'>('idle')
const target = ref('')
const { remaining, startCooldown } = useCooldown()
watch([target, () => props.connection?.state], () => {
  message.value = ''
})
const selectedDevice = ref('')
const summary = computed(() => {
  switch (props.connection?.state) {
    case 'ready':
      return props.connection.months + (props.connection.months === 1 ? ' month checked' : ' months checked')
    case 'pending':
    case 'syncing':
      return 'Syncing reports…'
    case 'failed':
      return 'Sync delayed'
    case 'reconnect':
      return 'Reconnect'
    default:
      return 'Optional'
  }
})
function begin() {
  step.value = 'start'
  consent.value = false
  message.value = ''
}
async function next(action: string = step.value) {
  if (busy.value) return
  if (
    action === 'disconnect' &&
    !window.confirm('Disconnect Extended History and erase only days synced by this connection?')
  )
    return
  message.value = ''
  busy.value = true
  const input = { step: action, consent: consent.value, callback: callback.value, index: index.value }
  callback.value = ''
  try {
    const result = await $fetch('/api/extended/setup', { method: 'POST', body: input, headers })
    if (result.step === 'authorize') url.value = result.url
    else if (result.step === 'device' || result.step === 'profile') {
      if (result.step === 'profile') selectedDevice.value = choices.value[index.value] || ''
      choices.value = result.choices
      index.value = -1
    } else {
      if (result.step === 'empty')
        message.value =
          result.reason === 'devices'
            ? 'No paired console found. Link your console in Nintendo Switch Parental Controls first.'
            : 'No player profiles were found in recent reports.'
      if (result.step === 'connected' || action === 'disconnect') emit('changed', null)
      step.value = 'idle'
      return
    }
    step.value = result.step
  } catch {
    message.value =
      'Couldn’t complete setup. Start again and use the same console and profile when reconnecting.'
    step.value = 'idle'
  } finally {
    busy.value = false
  }
}
async function checkMonth() {
  if (busy.value || remaining.value || !target.value) return
  busy.value = true
  message.value = ''
  try {
    const result = await $fetch('/api/extended/sync', {
      method: 'POST',
      headers,
      body: { month: target.value }
    })
    if (result.state === 'limited' && 'retryAfter' in result) {
      startCooldown(result.retryAfter)
    } else if (result.state === 'busy') {
      message.value = 'A sync was already running. Please check this month again.'
      emit('changed', null)
    } else if (result.state === 'reconnect' || result.state === 'disconnected') {
      message.value = 'Connect Extended History again to check this month.'
      emit('changed', null)
    } else if (result.state !== 'ready') {
      message.value = 'Nintendo couldn’t provide this report. Try again later.'
      emit('changed', null)
    } else if (!result.found)
      message.value = 'Nintendo returned no game records for this player in that month.'
    else {
      message.value = result.saved ? 'Calendar updated.' : 'Those dates are already in your calendar.'
      emit('changed', target.value + '-01')
    }
  } catch {
    message.value = 'Couldn’t check that month. Try again later.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <details class="extended" @toggle="target ||= monthOffset(earliest, -1)">
    <summary>
      Extended History <span>{{ summary }}</span>
    </summary>
    <template v-if="step === 'idle'">
      <template v-if="!connection || connection.state === 'reconnect'">
        <p>
          Pair your console with Nintendo Switch Parental Controls to fill gaps in your calendar. You can
          leave the playtime limit set to No Limit.
        </p>
        <button class="control" :disabled="busy" @click="begin">
          {{ connection ? 'Reconnect' : 'Connect Parental Controls' }}
        </button>
      </template>
      <template v-else-if="connection.state === 'ready'">
        <p>
          Switchlog checks new reports automatically. You can also request an earlier month directly from
          Nintendo.
        </p>
        <form @submit.prevent="checkMonth">
          <label>
            Report month
            <span class="month-field">
              <input
                v-model="target"
                type="month"
                min="2017-03"
                :max="new Date().toISOString().slice(0, 7)"
                required
                :disabled="busy"
              />
            </span>
          </label>
          <button class="control" :disabled="busy || remaining > 0">
            {{ busy ? 'Checking…' : remaining ? 'Try again in ' + remaining + 's' : 'Check month' }}
          </button>
          <p v-if="remaining" role="status">You’ve reached the limit for consecutive month checks.</p>
        </form>
      </template>
      <p v-else-if="connection.state === 'failed'">
        Nintendo reports are temporarily unavailable. Switchlog will retry after 15 minutes.
      </p>
      <p v-else>Reading available months in batches. Sync can resume on your next visit.</p>
      <button v-if="connection" class="secondary-action" :disabled="busy" @click="next('disconnect')">
        Disconnect Extended History
      </button>
    </template>
    <form v-else @submit.prevent="next()">
      <template v-if="step === 'start'">
        <p>
          This unofficial connection uses a separate Nintendo login. Console access can include household data
          and broader device permissions. Switchlog only reads console names, profiles and play reports.
        </p>
        <label class="permission"
          ><input type="checkbox" required v-model="consent" />I’m authorized to access these reports and
          agree to store an encrypted session for automatic updates to my selected profile.</label
        >
        <button class="control" :disabled="busy || !consent">Start connection</button>
      </template>
      <template v-else-if="step === 'authorize'">
        <a :href="url" target="_blank" rel="noopener noreferrer">Sign in on Nintendo’s site ↗</a>
        <p>
          Copy the link from “Select this person” and paste it below within 10 minutes. Keep the link private.
        </p>
        <label
          >One-time return link<input
            type="password"
            v-model.trim="callback"
            autocomplete="off"
            maxlength="4096"
            required
        /></label>
        <button class="control" :disabled="busy">Find my consoles</button>
      </template>
      <template v-else>
        <p v-if="step === 'profile'">
          {{ selectedDevice }} · Choose your own profile. Only that player’s game times will be saved.
        </p>
        <label
          >{{ step === 'device' ? 'Paired console' : 'Player profile' }}
          <select v-model="index" :disabled="busy">
            <option disabled :value="-1">Select one</option>
            <option v-for="(choice, i) in choices" :key="i" :value="i">{{ choice }}</option>
          </select>
        </label>
        <button class="control" :disabled="busy || index < 0">
          {{ step === 'device' ? 'Find players' : 'Connect and sync' }}
        </button>
      </template>
      <button type="button" class="secondary-action" :disabled="busy" @click="next('cancel')">Cancel</button>
    </form>
    <p v-if="message" role="status">{{ message }}</p>
  </details>
</template>

<style scoped>
.extended {
  margin-top: 16px;
  border-top: 1px solid var(--stroke);
  padding-top: 14px;
  font-size: 13px;
  overflow-wrap: anywhere;
}
summary {
  font-weight: 620;
  cursor: pointer;
}
summary span {
  float: right;
  color: var(--dim);
  font-weight: 500;
  font-size: 12px;
}
p {
  margin: 12px 0;
  color: var(--dim);
}
form {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  margin-top: 12px;
}
form p {
  margin: 0;
}
a,
.secondary-action {
  font-weight: 550;
  color: var(--link);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.secondary-action {
  margin-top: 10px;
  font-size: 12px;
}
label {
  font-weight: 550;
}
.permission {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-weight: 400;
}
.permission input {
  margin-top: 3px;
}
select,
input[type='password'],
.month-field {
  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  display: block;
  border: 1px solid var(--stroke);
  border-radius: 8px;
  padding: 9px;
  margin-top: 5px;
  font-size: 14px;
}
/* Keep the border and padding independent of the native iOS month picker. */
.month-field {
  display: flex;
  padding-block: 0;
  min-height: 41px;
}
.month-field input {
  flex: 1;
  width: 0;
  min-width: 0;
  padding: 0;
  border: 0;
  appearance: none;
  font: inherit;
}
.control {
  width: 100%;
  font-size: 13px;
}
@media (max-width: 640px), (pointer: coarse) {
  summary,
  .secondary-action {
    min-height: 44px;
    padding-block: 11px;
  }
  select,
  input[type='password'],
  .month-field {
    min-height: 44px;
    font-size: 16px;
  }
}
</style>
