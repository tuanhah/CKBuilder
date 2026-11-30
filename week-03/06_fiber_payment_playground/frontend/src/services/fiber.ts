const BASE_URL = 'http://127.0.0.1:3001/api'

export type NodeName = 'alice' | 'bob'

export interface FiberNode {
  version: string
  pubkey: string
  peers_count: string
  channel_count: string
}

export interface FiberChannel {
  channel_id: string
  local_balance: string
  remote_balance: string
  state: unknown
}

async function request<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  })

  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.error || 'Request failed')
  }

  return data
}

export const fiberApi = {
  health: () =>
    request<{ status: string; network: string }>('/health'),

  nodes: () =>
    request<{ alice: FiberNode; bob: FiberNode }>('/fiber/nodes'),

  channels: (node: NodeName) =>
    request<{ channels: FiberChannel[] }>(`/fiber/channels/${node}`),

  createInvoice: (
    node: NodeName,
    amount: number,
    description: string
  ) =>
    request<Record<string, unknown>>(`/fiber/invoice/${node}`, {
      method: 'POST',
      body: JSON.stringify({ amount, description }),
    }),

  sendPayment: (node: NodeName, invoice: string) =>
    request<Record<string, unknown>>(`/fiber/payment/${node}`, {
      method: 'POST',
      body: JSON.stringify({ invoice }),
    }),

  getPayment: (node: NodeName, hash: string) =>
    request<Record<string, unknown>>(`/fiber/payment/${node}/${hash}`),

  getInvoice: (node: NodeName, hash: string) =>
    request<Record<string, unknown>>(`/fiber/invoice/${node}/${hash}`),
}

export function formatCKB(value?: string): string {
  if (!value) return '0'
  return (Number(BigInt(value)) / 100000000).toLocaleString(
    'en-US',
    { maximumFractionDigits: 8 }
  )
}
