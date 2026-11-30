import { useState } from 'react'
import { Wallet, CircleCheck, RefreshCw } from 'lucide-react'
import { fiberApi, type NodeName } from '../services/fiber'

export default function PaymentForm({
  onPaymentComplete
}: {
  onPaymentComplete: () => void
}) {
  const [sender, setSender] = useState<NodeName>('alice')
  const [invoice, setInvoice] = useState('')
  const [result, setResult] =
    useState<Record<string, unknown> | null>(null)

  const [loading, setLoading] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')

  const paymentHash = String(result?.payment_hash || '')
  const status = String(result?.status || '')

  async function sendPayment() {
    setLoading(true)
    setError('')
    setResult(null)

    try {
      if (!invoice.trim().startsWith('fibt')) {
        throw new Error('Please enter a valid Fiber Testnet invoice')
      }

      const data = await fiberApi.sendPayment(
        sender,
        invoice.trim()
      )

      setResult(data)

      if (String(data.status).toLowerCase() === 'success') {
        onPaymentComplete()
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Payment failed'
      )
    } finally {
      setLoading(false)
    }
  }

  async function checkPayment() {
    if (!paymentHash) return

    setChecking(true)
    setError('')

    try {
      const data = await fiberApi.getPayment(sender, paymentHash)

      setResult(data)

      if (String(data.status).toLowerCase() === 'success') {
        onPaymentComplete()
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Status check failed'
      )
    } finally {
      setChecking(false)
    }
  }

  return (
    <section className="panel operation">
      <Wallet size={25}/>
      <h2>Send Payment</h2>
      <p>Pay an invoice through Fiber Network.</p>

      <div className="payment-form">
        <label>Sender</label>

        <select
          value={sender}
          disabled={loading || checking || !!paymentHash}
          onChange={e => setSender(e.target.value as NodeName)}
        >
          <option value="alice">Alice</option>
          <option value="bob">Bob</option>
        </select>

        <label>Payment Invoice</label>

        <textarea
          rows={6}
          value={invoice}
          placeholder="Paste Fiber invoice (fibt...)"
          disabled={loading || checking || !!paymentHash}
          onChange={e => setInvoice(e.target.value)}
        />

        <button
          className="primary-button"
          disabled={loading || checking || !invoice.trim() || !!paymentHash}
          onClick={sendPayment}
        >
          <Wallet size={16}/>
          {loading ? 'Sending Payment...' : 'Send Payment'}
        </button>
      </div>

      {error && <div className="error">{error}</div>}

      {result && (
        <div className="invoice-result">
          <div className="success-text">
            {status.toLowerCase() === 'success' && <CircleCheck size={18}/>}
            Payment Status: {status || 'Unknown'}
          </div>

          <div className="payment-details">
            <label>Payment Hash</label>
            <code>{paymentHash || '--'}</code>

            <label>Sender</label>
            <strong>{sender === 'alice' ? 'Alice' : 'Bob'}</strong>

            <label>Network</label>
            <strong>CKB Testnet</strong>
          </div>

          <button
            disabled={checking || !paymentHash}
            onClick={checkPayment}
          >
            <RefreshCw size={15}/>
            {checking ? 'Checking...' : 'Check Payment Status'}
          </button>

          <details>
            <summary>RPC Response</summary>
            <pre>{JSON.stringify(result, null, 2)}</pre>
          </details>
        </div>
      )}
    </section>
  )
}
