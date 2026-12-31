// Woken by a push that carries nothing: ask the site what waits and show it.
const show = (title, body, tag, address) => self.registration.showNotification(title, { body, tag, data: { address }, icon: '/icons/app-192.png' })

async function announce () {
  const response = await fetch('/api/questions', { credentials: 'same-origin' }).catch(() => null)
  const { questions: asked = [], gates = [], calls = [], limits = [] } = response?.ok ? await response.json() : {}
  // What a project manager has is not the owner's yet.
  const questions = asked.filter(q => !q.routed_to)
  const all = [
    ...questions.map(q => [q.mode === 'concierge' ? `The concierge of ${q.computer} needs you` : `Task #${q.task_number} needs you`,
      (q.kind === 'question' ? q.detail.questions[0]?.question : q.detail.command ?? q.detail.files?.join(', ')) ?? '', q.id, q.address]),
    ...calls.map(c => [`A call is on at ${c.computer}`, `${c.apps.join(', ')} uses the microphone. Record it?`, c.id, c.address]),
    ...limits.map(limit => [`Plan limit reached on ${limit.name}`,
      limit.reset_at ? `Resets ${new Date(limit.reset_at).toLocaleString()}` : 'Reset time unknown', limit.id, limit.address]),
    ...gates.map(g => [`Workflow run ${g.run_number} waits for your approval`, g.item, `${g.run_id}.${g.step_id}`, g.address])
  ]
  // A push must show something, even when the item was answered meanwhile.
  if (!all.length) return show('NightShift', 'Open NightShift to see what happened', 'nightshift')
  await Promise.all(all.map(([title, body, tag, address]) => show(title, body.slice(0, 200), tag, address)))
}

self.addEventListener('push', event => event.waitUntil(announce()))

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const address = event.notification.data?.address
  const target = address?.startsWith('#/') ? '/' + address : '/?inbox'
  const targetUrl = new URL(target, self.location.origin).href
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const existing = list.find(client => client.url === targetUrl)
    return existing ? existing.focus() : self.clients.openWindow(target)
  }))
})
