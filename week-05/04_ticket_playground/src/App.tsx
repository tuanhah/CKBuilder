import { useEffect, useState } from "react";
import { ccc } from "@ckb-ccc/connector-react";
import QRCode from "qrcode";
import {
  TESTNET_EXPLORER,
  checkInTicketOnChain,
  deployTicketStateContract,
  formatError,
  inspectTicketOnChain,
  loadContractInfo,
  loadPersisted,
  mintTicketWithState,
  savePersisted,
  transferSporeTicket,
  type InspectedTicket,
  type TicketContractInfo,
  type TxHistoryItem,
} from "./services/ticketPlaygroundService";

export default function App() {
  const { open, disconnect, wallet, signerInfo, client } = ccc.useCcc();

  const [address, setAddress] = useState("");
  const [balance, setBalance] = useState("0");
  const [isTestnet, setIsTestnet] = useState(true);
  const [contractInfo, setContractInfo] = useState<TicketContractInfo | null>(null);

  const [eventId, setEventId] = useState("20260501");
  const [ticketName, setTicketName] = useState("Event Pass #001");
  const [lookupSporeId, setLookupSporeId] = useState("");
  const [lookupStateId, setLookupStateId] = useState("");
  const [transferTo, setTransferTo] = useState("");

  const [ticket, setTicket] = useState<InspectedTicket | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [history, setHistory] = useState<TxHistoryItem[]>([]);

  const [busy, setBusy] = useState(false);
  const [txStatus, setTxStatus] = useState("Idle");
  const [error, setError] = useState("");

  useEffect(() => {
    const saved = loadPersisted();
    if (saved.lastSporeId) setLookupSporeId(saved.lastSporeId);
    if (saved.lastStateTypeId) setLookupStateId(saved.lastStateTypeId);
    if (saved.history) setHistory(saved.history);
    void loadContractInfo().then(setContractInfo).catch((e) => setError(formatError(e)));
  }, []);

  useEffect(() => {
    if (!signerInfo) {
      setAddress("");
      setBalance("0");
      setIsTestnet(true);
      return;
    }
    let active = true;
    (async () => {
      try {
        const addr = await signerInfo.signer.getRecommendedAddress();
        const bal = await signerInfo.signer.getBalance();
        if (!active) return;
        setAddress(addr);
        setBalance(ccc.fixedPointToString(bal));
        setIsTestnet(addr.startsWith("ckt1"));
      } catch (e) {
        if (active) setError(formatError(e));
      }
    })();
    return () => {
      active = false;
    };
  }, [signerInfo]);

  useEffect(() => {
    if (!ticket) {
      setQrDataUrl("");
      return;
    }
    void QRCode.toDataURL(ticket.sporeId, { width: 140, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(""));
  }, [ticket]);

  function addHistory(item: TxHistoryItem) {
    setHistory((prev) => {
      const next = [item, ...prev];
      savePersisted({ history: next });
      return next;
    });
  }

  async function refreshWallet() {
    if (!signerInfo) return;
    const bal = await signerInfo.signer.getBalance();
    setBalance(ccc.fixedPointToString(bal));
  }

  async function onDeploy() {
    if (!signerInfo || !contractInfo || busy) return;
    setError("");
    setBusy(true);
    try {
      const { contractInfo: deployed, txHash } = await deployTicketStateContract(
        signerInfo.signer,
        client,
        contractInfo,
        setTxStatus
      );
      setContractInfo(deployed);
      savePersisted({ contractInfo: deployed });
      addHistory({
        action: "Deploy",
        txHash,
        status: "committed",
        detail: `ticket-state (${deployed.binarySizeBytes} B)`,
        timestamp: new Date().toISOString(),
      });
      setTxStatus("Committed");
      await refreshWallet();
    } catch (e) {
      setError(formatError(e));
      setTxStatus("Failed");
    } finally {
      setBusy(false);
    }
  }

  async function onMint() {
    if (!signerInfo || !contractInfo || busy) return;
    setError("");
    setBusy(true);
    try {
      const { sporeId, stateTypeId, txHash } = await mintTicketWithState(
        signerInfo.signer,
        client,
        contractInfo,
        eventId,
        ticketName,
        setTxStatus
      );
      setLookupSporeId(sporeId);
      setLookupStateId(stateTypeId);
      savePersisted({ lastSporeId: sporeId, lastStateTypeId: stateTypeId });
      addHistory({
        action: "Mint Ticket",
        txHash,
        status: "committed",
        detail: `Spore ${sporeId.slice(0, 12)}... (Valid)`,
        timestamp: new Date().toISOString(),
      });
      setTxStatus("Committed — verifying on-chain...");
      const inspected = await inspectTicketOnChain(client, contractInfo, sporeId, stateTypeId);
      setTicket(inspected);
      setTxStatus("Committed");
      await refreshWallet();
    } catch (e) {
      setError(formatError(e));
      setTxStatus("Failed");
    } finally {
      setBusy(false);
    }
  }

  async function onInspect() {
    if (busy) return;
    setError("");
    setBusy(true);
    setTxStatus("Querying CKB Testnet RPC...");
    try {
      const inspected = await inspectTicketOnChain(
        client,
        contractInfo,
        lookupSporeId,
        lookupStateId
      );
      setTicket(inspected);
      if (inspected.stateTypeId) {
        setLookupStateId(inspected.stateTypeId);
        savePersisted({ lastSporeId: inspected.sporeId, lastStateTypeId: inspected.stateTypeId });
      }
      setTxStatus("Synced");
    } catch (e) {
      setError(formatError(e));
      setTxStatus("Idle");
    } finally {
      setBusy(false);
    }
  }

  async function onTransfer() {
    if (!signerInfo || !ticket || busy) return;
    setError("");
    setBusy(true);
    try {
      const txHash = await transferSporeTicket(
        signerInfo.signer,
        client,
        ticket.sporeId,
        transferTo,
        setTxStatus
      );
      addHistory({
        action: "Transfer",
        txHash,
        status: "committed",
        detail: `To ${transferTo.trim().slice(0, 14)}...`,
        timestamp: new Date().toISOString(),
      });
      setTxStatus("Committed — verifying owner...");
      const refreshed = await inspectTicketOnChain(
        client,
        contractInfo,
        ticket.sporeId,
        ticket.stateTypeId ?? undefined
      );
      setTicket(refreshed);
      setTxStatus("Committed");
      await refreshWallet();
    } catch (e) {
      setError(formatError(e));
      setTxStatus("Failed");
    } finally {
      setBusy(false);
    }
  }

  async function onCheckIn() {
    if (!signerInfo || !contractInfo || !ticket || busy) return;
    setError("");
    setBusy(true);
    try {
      const txHash = await checkInTicketOnChain(
        signerInfo.signer,
        client,
        contractInfo,
        ticket,
        setTxStatus
      );
      addHistory({
        action: "Check In",
        txHash,
        status: "committed",
        detail: "Valid -> Used",
        timestamp: new Date().toISOString(),
      });
      setTxStatus("Committed — verifying state...");
      const refreshed = await inspectTicketOnChain(
        client,
        contractInfo,
        ticket.sporeId,
        ticket.stateTypeId ?? undefined
      );
      setTicket(refreshed);
      setTxStatus("Committed");
      await refreshWallet();
    } catch (e) {
      setError(formatError(e));
      setTxStatus("Rejected");
    } finally {
      setBusy(false);
    }
  }

  const canTransact = Boolean(signerInfo) && isTestnet && !busy;
  const contractDeployed = contractInfo?.deploymentStatus === "committed";

  return (
    <main>
      <h1>Ticket Playground</h1>

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      <section>
        <h2>Wallet</h2>
        <div className="row">
          <span>Network: {isTestnet ? "CKB Testnet" : "Wrong Network (use Testnet)"}</span>
          <span>Status: {txStatus}</span>
        </div>
        {!signerInfo ? (
          <button onClick={open}>Connect Wallet</button>
        ) : (
          <>
            <div className="row">
              <span>Wallet: {wallet?.name ?? "Connected"}</span>
              <span>Balance: {balance} CKB</span>
            </div>
            <div className="row mono">{address || "Loading..."}</div>
            <div className="row">
              <button onClick={disconnect} disabled={busy}>
                Disconnect
              </button>
            </div>
          </>
        )}
      </section>

      <section>
        <h2>Contract</h2>
        <div className="row">
          <span>
            ticket-state: {contractDeployed ? "Deployed (Type ID)" : "Not deployed"}
          </span>
          {!contractDeployed && (
            <button onClick={() => void onDeploy()} disabled={!canTransact}>
              Deploy Contract
            </button>
          )}
        </div>
        {contractDeployed && contractInfo?.codeHash && (
          <div className="mono">code_hash: {contractInfo.codeHash}</div>
        )}
      </section>

      <section>
        <h2>Mint Ticket</h2>
        <div className="row">
          <div style={{ flex: 1 }}>
            <label htmlFor="ticketName">Label</label>
            <input
              id="ticketName"
              value={ticketName}
              onChange={(e) => setTicketName(e.target.value)}
            />
          </div>
          <div style={{ width: 140 }}>
            <label htmlFor="eventId">Event ID</label>
            <input
              id="eventId"
              value={eventId}
              onChange={(e) => setEventId(e.target.value)}
            />
          </div>
        </div>
        <button
          onClick={() => void onMint()}
          disabled={!canTransact || !contractDeployed}
        >
          Mint Ticket
        </button>
      </section>

      <section>
        <h2>Inspect / Check In</h2>
        <div className="row">
          <div style={{ flex: 1 }}>
            <label htmlFor="sporeId">Ticket ID (Spore ID)</label>
            <input
              id="sporeId"
              placeholder="0x..."
              value={lookupSporeId}
              onChange={(e) => setLookupSporeId(e.target.value)}
            />
          </div>
        </div>
        <div className="row">
          <button onClick={() => void onInspect()} disabled={busy || !lookupSporeId.trim()}>
            Inspect Ticket
          </button>
          <button
            onClick={() => void onCheckIn()}
            disabled={!canTransact || !contractDeployed || !ticket}
          >
            Check In
          </button>
        </div>

        {ticket && (
          <div style={{ marginTop: 12 }}>
            <div>
              <strong>Ticket ID:</strong> <span className="mono">{ticket.sporeId}</span>
            </div>
            <div>
              <strong>Owner:</strong> <span className="mono">{ticket.ownerAddress}</span>
              {address && (
                <span>
                  {" "}
                  ({ticket.ownerAddress === address ? "Matches connected wallet" : "Different wallet"})
                </span>
              )}
            </div>
            <div>
              <strong>Status:</strong> {ticket.status}
            </div>
            <div>
              <strong>Content:</strong> <span className="mono">{ticket.contentText}</span>
            </div>
            {qrDataUrl && (
              <div className="qr-box">
                <img src={qrDataUrl} alt="Ticket ID QR" width={120} height={120} />
                <div style={{ fontSize: 12 }}>
                  QR is for lookup only; ownership and status are verified on-chain.
                </div>
              </div>
            )}

            <div className="row" style={{ marginTop: 12 }}>
              <div style={{ flex: 1 }}>
                <label htmlFor="transferTo">Transfer Ticket to (ckt1...)</label>
                <input
                  id="transferTo"
                  placeholder="ckt1..."
                  value={transferTo}
                  onChange={(e) => setTransferTo(e.target.value)}
                />
              </div>
            </div>
            <button
              onClick={() => void onTransfer()}
              disabled={!canTransact || !transferTo.trim()}
            >
              Transfer Ticket
            </button>
          </div>
        )}
      </section>

      <section>
        <h2>Transactions</h2>
        {history.length === 0 ? (
          <div>No transactions yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Action</th>
                <th>Status</th>
                <th>Detail</th>
                <th>Transaction</th>
              </tr>
            </thead>
            <tbody>
              {history.map((item) => (
                <tr key={item.txHash + item.timestamp}>
                  <td>{item.action}</td>
                  <td>{item.status}</td>
                  <td>{item.detail}</td>
                  <td className="mono">
                    <a
                      href={`${TESTNET_EXPLORER}/transaction/${item.txHash}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {item.txHash.slice(0, 12)}...{item.txHash.slice(-8)}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
