import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { waitForOrderConfirmation } from '../orderConfirmation'

const getOrder = vi.hoisted(() => vi.fn())
vi.mock('@/api/api', () => ({ api: { payment: { getOrder } } }))

describe('waitForOrderConfirmation', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    getOrder.mockReset()
  })
  afterEach(() => vi.useRealTimers())

  it('keeps polling through PROCESSING and transient errors until the payment completes', async () => {
    getOrder.mockResolvedValueOnce({ status: 'PROCESSING' })
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockResolvedValue({ status: 'COMPLETED' })
    const outcome = waitForOrderConfirmation('o1')
    await vi.advanceTimersByTimeAsync(6000)
    await expect(outcome).resolves.toEqual({ status: 'COMPLETED' })
    expect(getOrder).toHaveBeenCalledTimes(3)
  })

  it.each(['FAILED', 'EXPIRED'])('rejects at once when the order ends as %s', async status => {
    getOrder.mockResolvedValue({ status })
    const outcome = expect(waitForOrderConfirmation('o1')).rejects.toThrow('PAYMENT_NOT_CONFIRMED')
    await vi.advanceTimersByTimeAsync(2000)
    await outcome
    expect(getOrder).toHaveBeenCalledTimes(1)
  })

  it('does not ask again once the buyer closed the window, so the backend can still warn them', async () => {
    getOrder.mockResolvedValue({ status: 'PROCESSING' })
    let watching = true
    const outcome = expect(waitForOrderConfirmation('o1', () => watching)).rejects.toThrow('PAYMENT_CONFIRMATION_TIMEOUT')
    await vi.advanceTimersByTimeAsync(4000)
    watching = false
    getOrder.mockResolvedValue({ status: 'COMPLETED' })
    await vi.advanceTimersByTimeAsync(90_000)
    await outcome
    expect(getOrder).toHaveBeenCalledTimes(2)
  })

  it('gives up without a verdict after about a minute and a half', async () => {
    getOrder.mockResolvedValue({ status: 'PROCESSING' })
    const outcome = expect(waitForOrderConfirmation('o1')).rejects.toThrow('PAYMENT_CONFIRMATION_TIMEOUT')
    await vi.advanceTimersByTimeAsync(90_000)
    await outcome
  })
})
