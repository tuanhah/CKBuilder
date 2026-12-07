import { useCounterPlayground } from "./hooks/useCounterPlayground";
import { WalletBar } from "./components/WalletBar";
import { ContractPanel } from "./components/ContractPanel";
import { CounterDashboard } from "./components/CounterDashboard";
import { TransactionHistory } from "./components/TransactionHistory";
import "./App.css";

export default function App() {
  const {
    open,
    disconnect,
    walletName,
    isConnected,
    address,
    balance,
    isTestnet,
    tipBlock,
    contractInfo,
    codeCellLive,
    counterCell,
    counterArgs,
    history,
    pendingAction,
    txStatus,
    error,
    handleDeployContract,
    handleInitializeCounter,
    handleIncrementCounter,
    handleRefresh,
  } = useCounterPlayground();

  const canTransact = isConnected && isTestnet;
  const isBusy = pendingAction !== null;

  return (
    <div className="page">
      <header className="top-header">
        <h1>CKB Counter</h1>
        <span className="top-meta">CKB Testnet · Block #{tipBlock}</span>
      </header>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      <WalletBar
        isConnected={isConnected}
        walletName={walletName}
        address={address}
        balance={balance}
        isTestnet={isTestnet}
        onConnect={open}
        onDisconnect={disconnect}
      />

      <CounterDashboard
        contractInfo={contractInfo}
        counterCell={counterCell}
        lastTx={history[0] ?? null}
        txStatus={txStatus}
        canTransact={canTransact}
        isBusy={isBusy}
        pendingAction={pendingAction}
        onInitialize={() => void handleInitializeCounter()}
        onIncrement={() => void handleIncrementCounter()}
        onRefresh={() => void handleRefresh()}
      />

      <ContractPanel
        contractInfo={contractInfo}
        codeCellLive={codeCellLive}
        canTransact={canTransact}
        isBusy={isBusy}
        onDeploy={() => void handleDeployContract()}
      />

      <TransactionHistory
        history={history}
        contractInfo={contractInfo}
        counterArgs={counterArgs}
      />
    </div>
  );
}
