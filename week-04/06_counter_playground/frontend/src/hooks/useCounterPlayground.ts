import { useCallback, useEffect, useState } from "react";
import { ccc } from "@ckb-ccc/connector-react";
import type {
  ContractInfo,
  CounterCellState,
  CounterTxRecord,
} from "../types/counter";
import {
  deployContractFromWallet,
  fetchContractInfo,
  fetchCounterCellByOutPoint,
  findLiveCounterByArgs,
  formatFriendlyError,
  incrementCounter,
  initializeCounter,
  isTestnetAddress,
  loadPersistedMeta,
  savePersistedMeta,
  verifyDeployedCodeCell,
} from "../services/counterService";

export function useCounterPlayground() {
  const { open, disconnect, wallet, signerInfo, client } = ccc.useCcc();

  const [tipBlock, setTipBlock] = useState<string>("...");
  const [address, setAddress] = useState<string>("");
  const [balance, setBalance] = useState<string>("0");
  const [isTestnet, setIsTestnet] = useState<boolean>(true);

  const [contractInfo, setContractInfo] = useState<ContractInfo | null>(null);
  const [codeCellLive, setCodeCellLive] = useState<boolean>(false);

  const [counterCell, setCounterCell] = useState<CounterCellState | null>(null);
  const [counterArgs, setCounterArgs] = useState<string>("");
  const [history, setHistory] = useState<CounterTxRecord[]>([]);

  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [txStatus, setTxStatus] = useState<string>("Idle");
  const [error, setError] = useState<string>("");

  const persist = useCallback(
    (next: {
      contractInfo?: ContractInfo | null;
      counterArgs?: string;
      counterCell?: CounterCellState | null;
      history?: CounterTxRecord[];
    }) => {
      const current = loadPersistedMeta();
      savePersistedMeta({
        contractInfo:
          next.contractInfo !== undefined
            ? next.contractInfo ?? undefined
            : current.contractInfo,
        counterArgs:
          next.counterArgs !== undefined ? next.counterArgs : current.counterArgs,
        lastOutPoint:
          next.counterCell !== undefined
            ? next.counterCell?.outPoint
            : current.lastOutPoint,
        history: next.history !== undefined ? next.history : current.history,
      });
    },
    []
  );

  // Load tip block & contract info + recover live on-chain Counter Cell on mount
  const refreshOnChainState = useCallback(
    async (explicitInfo?: ContractInfo | null, explicitArgs?: string) => {
      setError("");
      try {
        const tip = await client.getTip();
        setTipBlock(tip.toString());

        const info = explicitInfo ?? (await fetchContractInfo());
        setContractInfo(info);

        if (info.deploymentStatus === "committed" && info.outPoint) {
          const codeCheck = await verifyDeployedCodeCell(client, info);
          setCodeCellLive(codeCheck.isLive);
        } else {
          setCodeCellLive(false);
        }

        const persisted = loadPersistedMeta();
        if (persisted.history && history.length === 0) {
          setHistory(persisted.history);
        }

        const argsToQuery = explicitArgs || counterArgs || persisted.counterArgs || "";
        if (argsToQuery) {
          setCounterArgs(argsToQuery);
        }

        if (info.deploymentStatus === "committed") {
          let liveCell: CounterCellState | null = null;
          if (argsToQuery) {
            liveCell = await findLiveCounterByArgs(client, info, argsToQuery);
          }
          if (!liveCell && persisted.lastOutPoint) {
            liveCell = await fetchCounterCellByOutPoint(client, persisted.lastOutPoint);
          }
          setCounterCell(liveCell);
          if (liveCell) {
            setCounterArgs(liveCell.args);
            persist({ counterArgs: liveCell.args, counterCell: liveCell });
          }
        }
      } catch (err) {
        setError(formatFriendlyError(err));
      }
    },
    [client, counterArgs, history.length, persist]
  );

  useEffect(() => {
    void refreshOnChainState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  // Load wallet info when signer changes
  const refreshWallet = useCallback(async () => {
    if (!signerInfo) {
      setAddress("");
      setBalance("0");
      setIsTestnet(true);
      return;
    }
    try {
      const addr = await signerInfo.signer.getRecommendedAddress();
      const bal = await signerInfo.signer.getBalance();
      setAddress(addr);
      setBalance(ccc.fixedPointToString(bal));
      setIsTestnet(isTestnetAddress(addr));
    } catch (err) {
      setError(formatFriendlyError(err));
    }
  }, [signerInfo]);

  useEffect(() => {
    void refreshWallet();
  }, [refreshWallet]);

  const handleDeployContract = useCallback(async () => {
    if (pendingAction || !signerInfo || !contractInfo) return;
    if (!isTestnet) {
      setError("Wrong network: please switch your wallet to CKB Testnet.");
      return;
    }

    setError("");
    setPendingAction("deploy");
    try {
      const { contractInfo: deployed, txRecord } = await deployContractFromWallet(
        signerInfo.signer,
        client,
        contractInfo,
        setTxStatus
      );
      const nextHistory = [txRecord, ...history];
      setContractInfo(deployed);
      setCodeCellLive(true);
      setHistory(nextHistory);
      setTxStatus("Committed (Contract Deployed)");
      persist({ contractInfo: deployed, history: nextHistory });
      await refreshWallet();
    } catch (err) {
      setError(formatFriendlyError(err));
      setTxStatus("Rejected / Failed");
    } finally {
      setPendingAction(null);
    }
  }, [client, contractInfo, history, isTestnet, pendingAction, persist, refreshWallet, signerInfo]);

  const handleInitializeCounter = useCallback(async () => {
    if (pendingAction || !signerInfo || !contractInfo) return;
    if (!isTestnet) {
      setError("Wrong network: please switch your wallet to CKB Testnet.");
      return;
    }

    setError("");
    setPendingAction("initialize");
    try {
      const { cell, txRecord } = await initializeCounter(
        signerInfo.signer,
        client,
        contractInfo,
        setTxStatus
      );
      const nextHistory = [txRecord, ...history];
      setCounterCell(cell);
      setCounterArgs(cell.args);
      setHistory(nextHistory);
      setTxStatus("Committed (Counter Initialized = 0)");
      persist({ counterArgs: cell.args, counterCell: cell, history: nextHistory });
      await refreshWallet();
    } catch (err) {
      setError(formatFriendlyError(err));
      setTxStatus("Rejected / Failed");
    } finally {
      setPendingAction(null);
    }
  }, [client, contractInfo, history, isTestnet, pendingAction, persist, refreshWallet, signerInfo]);

  const handleIncrementCounter = useCallback(async () => {
    if (pendingAction || !signerInfo || !contractInfo || !counterCell) return;
    if (!isTestnet) {
      setError("Wrong network: please switch your wallet to CKB Testnet.");
      return;
    }

    setError("");
    setPendingAction("increment");
    try {
      const { cell, txRecord } = await incrementCounter(
        signerInfo.signer,
        client,
        contractInfo,
        counterCell,
        setTxStatus
      );
      const nextHistory = [txRecord, ...history];
      setCounterCell(cell);
      setHistory(nextHistory);
      setTxStatus(`Committed (Counter = ${cell.value.toString()})`);
      persist({ counterArgs: cell.args, counterCell: cell, history: nextHistory });
      await refreshWallet();
    } catch (err) {
      setError(formatFriendlyError(err));
      setTxStatus("Rejected / Failed");
    } finally {
      setPendingAction(null);
    }
  }, [
    client,
    contractInfo,
    counterCell,
    history,
    isTestnet,
    pendingAction,
    persist,
    refreshWallet,
    signerInfo,
  ]);

  const handleRefresh = useCallback(async () => {
    if (pendingAction) return;
    setPendingAction("refresh");
    setTxStatus("Syncing with CKB Testnet RPC...");
    try {
      await refreshOnChainState(contractInfo, counterArgs);
      await refreshWallet();
      setTxStatus("Synced with Testnet RPC");
    } finally {
      setPendingAction(null);
    }
  }, [contractInfo, counterArgs, pendingAction, refreshOnChainState, refreshWallet]);

  return {
    open,
    disconnect,
    walletName: wallet?.name ?? null,
    isConnected: Boolean(signerInfo),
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
  };
}
