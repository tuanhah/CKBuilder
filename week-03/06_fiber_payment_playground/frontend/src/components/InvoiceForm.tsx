import { useState } from 'react'
import { Receipt, Copy, CircleCheck } from 'lucide-react'
import { fiberApi, type NodeName } from '../services/fiber'

export default function InvoiceForm() {
  const [receiver, setReceiver] = useState<NodeName>('bob')
  const [amount, setAmount] = useState(10)
  const [description, setDescription] =
    useState('Fiber Playground Test Payment')

  const [result, setResult] =
    useState<Record<string, unknown> | null>(null)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const invoice = String(result?.invoice_address || result?.invoice || '')

  async function createInvoice() {
    setLoading(true)
    setError('')
    setResult(null)
    setCopied(false)

    try {
      if (!Number.isInteger(amount) || amount <= 0 || amount > 1000) {
        throw new Error('Enter an integer amount from 1 to 1000 CKB')
      }

      const data = await fiberApi.createInvoice(
        receiver, amount, description
      )

      setResult(data)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Invoice creation failed'
      )
    } finally {
      setLoading(false)
    }
  }

  async function copyInvoice() {
    try {
      await navigator.clipboard.writeText(invoice)
      setCopied(true)
    } catch {
      setError('Unable to copy invoice')
    }
  }

  return (
    <section className="panel operation">
      <Receipt size={25}/>
      <h2>Create Invoice</h2>
      <p>Generate a Fiber payment request.</p>

      <div className="payment-form">
        <label>Receiver</label>
        <select
          value={receiver}
          onChange={e => setReceiver(e.target.value as NodeName)}
          disabled={loading}
        >
          <option value="alice">Alice</option>
          <option value="bob">Bob</option>
        </select>

        <label>Amount (CKB)</label>
        <input
          type="number"
          min="1"
          max="1000"
          step="1"
          value={amount}
          disabled={loading}
          onChange={e => setAmount(Number(e.target.value))}
        />

        <label>Description</label>
        <input
          value={description}
          disabled={loading}
          onChange={e => setDescription(e.target.value)}
        />

        <button
          className="primary-button"
          onClick={createInvoice}
          disabled={loading}
        >
          <Receipt size={16}/>
          {loading ? 'Creating...' : 'Create Invoice'}
        </button>
      </div>

      {error && <div className="error">{error}</div>}

      {result && (
        <div className="invoice-result">
          <div className="success-text">
            <CircleCheck size={18}/>
            Invoice Created Successfully
          </div>

          {invoice && (
            <>
              <label>Payment Invoice</label>
              <textarea readOnly value={invoice} rows={4}/>
              <button onClick={copyInvoice}>
                <Copy size={15}/>
                {copied ? 'Copied!' : 'Copy Invoice'}
              </button>
            </>
          )}

          <details>
            <summary>RPC Response</summary>
            <pre>{JSON.stringify(result, null, 2)}</pre>
          </details>
        </div>
      )}
    </section>
  )
}
