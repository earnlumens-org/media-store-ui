import { api } from '@/api/api'

const POLL_INTERVAL_MS = 2000
const MAX_ATTEMPTS = 45 // ~90 s — covers the backend's worst-case on-chain polling

/**
 * Polls the buyer's order after an async submit until the backend reaches a
 * final verdict. COMPLETED resolves; FAILED/EXPIRED rejects. Transient errors
 * are tolerated — the backend's reconciliation watchdog is the ultimate source
 * of truth, so a timeout here is not a final "no".
 *
 * For payments that may be repeated (tips, publishing), pass `isBuyerWatching`:
 * the backend takes a poll that finds the payment completed as having told the
 * buyer, so it must stop when they close the window. Then the backend warns
 * them before charging them again.
 */
export async function waitForOrderConfirmation (orderId: string, isBuyerWatching = () => true) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS))
    if (!isBuyerWatching()) {
      break
    }
    try {
      const order = await api.payment.getOrder(orderId)
      if (order.status === 'COMPLETED') {
        return order
      }
      if (order.status === 'FAILED' || order.status === 'EXPIRED') {
        throw new Error('PAYMENT_NOT_CONFIRMED')
      }
      // PROCESSING — keep polling
    } catch (error_) {
      if (error_ instanceof Error && error_.message === 'PAYMENT_NOT_CONFIRMED') {
        throw error_
      }
      // Transient network/API error — keep polling
    }
  }
  throw new Error('PAYMENT_CONFIRMATION_TIMEOUT')
}
