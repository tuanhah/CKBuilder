import { useEffect, useState } from 'react'
import {
  Zap, Activity, Server, RefreshCw,
  ArrowLeftRight,
  CircleCheck, CircleAlert
} from 'lucide-react'
import {
  fiberApi,
  formatCKB,
  type FiberNode,
  type FiberChannel
} from './services/fiber'
import InvoiceForm from './components/InvoiceForm'
import PaymentForm from './components/PaymentForm'
import './App.css'

function NodeCard({
  name, port, node, channels
}: {
  name: string
  port: number
  node?: FiberNode
  channels: FiberChannel[]
}) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <div className="node-icon"><Server size={22}/></div>
        <div>
          <h2>{name}</h2>
          <span className="muted">RPC Port {port}</span>
        </div>
        <span className={node ? 'online' : 'offline'}>
          {node ? 'Connected' : 'Offline'}
        </span>
      </div>

      <div className="balance">
        <span>Outbound Liquidity</span>
        <h1>
          {channels.length
            ? formatCKB(channels[0].local_balance)
            : '0'} <small>CKB</small>
        </h1>
      </div>

      <div className="details">
        <div>
          <span>Version</span>
          <strong>{node?.version || '--'}</strong>
        </div>
        <div>
          <span>Peers</span>
          <strong>{Number(node?.peers_count || 0)}</strong>
        </div>
        <div>
          <span>Channels</span>
          <strong>{Number(node?.channel_count || 0)}</strong>
        </div>
      </div>

      <div className="public-key">
        <span>Public Key</span>
        <code>{node?.pubkey || 'Not connected'}</code>
      </div>
    </section>
  )
}

function App() {
  const [nodes, setNodes] = useState<{
    alice: FiberNode
    bob: FiberNode
  } | null>(null)

  const [aliceChannels, setAliceChannels] =
    useState<FiberChannel[]>([])

  const [bobChannels, setBobChannels] =
    useState<FiberChannel[]>([])

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [updated, setUpdated] = useState('')

  async function refresh() {
    setLoading(true)
    setError('')

    try {
      const [nodeData, alice, bob] = await Promise.all([
        fiberApi.nodes(),
        fiberApi.channels('alice'),
        fiberApi.channels('bob')
      ])

      setNodes(nodeData)
      setAliceChannels(alice.channels || [])
      setBobChannels(bob.channels || [])
      setUpdated(new Date().toLocaleTimeString())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection failed')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
  }, [])

  const channelCount = aliceChannels.length

  return (
    <div className="app">
      <header>
        <div className="brand">
          <div className="logo"><Zap size={25}/></div>
          <div>
            <strong>Fiber Playground</strong>
            <span>CKBuilder / Week 03</span>
          </div>
        </div>
        <span className="network">CKB Testnet</span>
      </header>

      <main>
        <div className="page-heading">
          <div>
            <div className="eyebrow">FIBER NETWORK</div>
            <h1>Payment Dashboard</h1>
            <p>Explore off-chain payments on Nervos CKB.</p>
          </div>
          <button onClick={refresh} disabled={loading}>
            <RefreshCw size={16}/>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        {error && (
          <div className="error">
            <CircleAlert size={18}/> {error}
          </div>
        )}

        <div className="stats">
          <div className="stat">
            <Server size={20}/>
            <span>Connected Nodes</span>
            <strong>{nodes ? '2 / 2' : '0 / 2'}</strong>
          </div>
          <div className="stat">
            <ArrowLeftRight size={20}/>
            <span>Payment Channels</span>
            <strong>{channelCount}</strong>
          </div>
          <div className="stat">
            <Activity size={20}/>
            <span>Network</span>
            <strong>Testnet</strong>
          </div>
        </div>

        <h3>Fiber Nodes</h3>

        <div className="node-grid">
          <NodeCard name="Alice" port={8227}
            node={nodes?.alice} channels={aliceChannels}/>
          <NodeCard name="Bob" port={8237}
            node={nodes?.bob} channels={bobChannels}/>
        </div>

        <h3>Payment Operations</h3>

        <div className="node-grid">
          <InvoiceForm />

          <PaymentForm onPaymentComplete={() => void refresh()} />
        </div>

        <footer>
          <span>
            <CircleCheck size={15}/>
            {nodes && !error ? 'Fiber RPC connected' : 'Checking connection'}
          </span>
          <span>Last updated: {updated || '--'}</span>
        </footer>
      </main>
    </div>
  )
}

export default App


