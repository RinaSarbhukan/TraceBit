export async function sendMonitorAlert({ type, monitor, incident, config, emailTransport }) {
  if (!monitor.alertEmail) {
    console.warn(`Monitor alert skipped for "${monitor.name}": no alert email is configured.`)
    return { sent: false, reason: 'no_email' }
  }
  if (type === 'down' && incident.downEmailSentAt) return { sent: false, reason: 'already_sent' }
  if (type === 'recovered' && incident.recoveryEmailSentAt) return { sent: false, reason: 'already_sent' }

  const isDown = type === 'down'
  const subject = isDown
    ? `[Tracebit] DOWN: ${monitor.name}`
    : `[Tracebit] RECOVERED: ${monitor.name}`

  const text = isDown
    ? `Monitor "${monitor.name}" (${monitor.method} ${monitor.url}) is DOWN after ${incident.failureCount} consecutive failures.\nLast error: ${incident.lastError || 'Unexpected status'}\nStarted at: ${incident.startedAt}`
    : `Monitor "${monitor.name}" (${monitor.method} ${monitor.url}) has RECOVERED.\nResolved at: ${incident.resolvedAt}`

  const payload = {
    from: config.alertFromEmail || 'Tracebit <onboarding@resend.dev>',
    to: [monitor.alertEmail],
    subject,
    text
  }

  if (emailTransport) {
    await emailTransport(payload)
    return { sent: true, mode: 'mock' }
  }

  if (config.resendApiKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.resendApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      })
      const responseText = await res.text()
      let responseData
      try {
        responseData = JSON.parse(responseText)
      } catch {
        responseData = null
      }
      if (!res.ok) {
        const detail = responseData?.message || responseData?.name || responseText.slice(0, 500)
        console.error('Resend alert failed:', res.status, detail || 'No provider error details returned.')
        return { sent: false, reason: `resend_${res.status}` }
      }
      const messageId = responseData?.id || null
      console.info('Resend accepted monitor alert:', messageId || 'Email ID unavailable.')
      return { sent: true, mode: 'resend', messageId }
    } catch (err) {
      console.error('Resend alert error:', err.message)
      return { sent: false, reason: 'network_error' }
    }
  }

  console.warn('Monitor alert not sent: RESEND_API_KEY is not configured.')
  return { sent: false, reason: 'not_configured' }
}
