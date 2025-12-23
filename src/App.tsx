import { useState, useEffect } from "react";
import { SmartAccountKit, IndexedDBStorage } from "smart-account-kit";
import {
  Networks,
  rpc,
  Asset,
  Keypair,
  TransactionBuilder,
  Operation,
  xdr,
  Address,
  nativeToScVal,
  scValToNative,
} from "@stellar/stellar-sdk";

// =============================================================================
// CONFIGURATION
// =============================================================================

const CONFIG = {
  rpcUrl: import.meta.env.VITE_RPC_URL || "https://soroban-testnet.stellar.org",
  networkPassphrase: import.meta.env.VITE_NETWORK_PASSPHRASE || Networks.TESTNET,
  accountWasmHash: import.meta.env.VITE_ACCOUNT_WASM_HASH,
  webauthnVerifier: import.meta.env.VITE_WEBAUTHN_VERIFIER,
  nativeToken: import.meta.env.VITE_NATIVE_TOKEN,
  defindexApiUrl: import.meta.env.VITE_DEFINDEX_API_URL,
  defindexApiKey: import.meta.env.VITE_DEFINDEX_API_KEY,
  defindexVault: import.meta.env.VITE_DEFINDEX_VAULT,
  sponsorSecret: import.meta.env.VITE_SPONSOR_SECRET,
};

// Sponsor keypair for fee payment
const sponsorKeypair = CONFIG.sponsorSecret?.startsWith("S")
  ? Keypair.fromSecret(CONFIG.sponsorSecret)
  : null;

// =============================================================================
// TYPES
// =============================================================================

type LogEntry = {
  message: string;
  type: "info" | "success" | "error";
  time: string;
};

// =============================================================================
// APP COMPONENT
// =============================================================================

function App() {
  // --- State ---
  const [kit, setKit] = useState<SmartAccountKit | null>(null);
  const [contractId, setContractId] = useState<string>("");
  const [credentialId, setCredentialId] = useState<string>("");
  const [balance, setBalance] = useState<string>("0");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState<string>("");

  // --- Form State ---
  const [userName, setUserName] = useState<string>("Test User");
  const [depositAmount, setDepositAmount] = useState<string>("10000000"); // 1 XLM in stroops

  // --- Helpers ---
  const log = (message: string, type: LogEntry["type"] = "info") => {
    const time = new Date().toLocaleTimeString();
    console.log(`[${type}] ${message}`);
    setLogs((prev) => [{ message, type, time }, ...prev.slice(0, 99)]);
  };

  // =============================================================================
  // INITIALIZATION
  // =============================================================================

  useEffect(() => {
    initializeKit();
  }, []);

  async function initializeKit() {
    try {
      log("Initializing Smart Account Kit...");

      const newKit = new SmartAccountKit({
        rpcUrl: CONFIG.rpcUrl,
        networkPassphrase: CONFIG.networkPassphrase,
        accountWasmHash: CONFIG.accountWasmHash,
        webauthnVerifierAddress: CONFIG.webauthnVerifier,
        storage: new IndexedDBStorage(),
        rpName: "DeFindex Smart Wallet POC",
      });

      setKit(newKit);
      log("Kit initialized successfully", "success");

      // Try to auto-connect from stored session
      const session = await newKit.connectWallet();
      if (session) {
        log(`Session restored: ${session.contractId.slice(0, 20)}...`, "success");
        setContractId(session.contractId);
        setCredentialId(session.credentialId);
        await fetchBalance(session.contractId);
      }
    } catch (error) {
      log(`Failed to initialize kit: ${error}`, "error");
    }
  }

  // =============================================================================
  // WALLET OPERATIONS
  // =============================================================================

  async function createWallet() {
    if (!kit) return;

    setLoading("Creating wallet...");
    log(`Creating wallet for "${userName}"...`);

    try {
      const result = await kit.createWallet("DeFindex POC", userName, {
        autoSubmit: true,
      });

      log(`Passkey created: ${result.credentialId.slice(0, 30)}...`, "success");
      log(`Contract address: ${result.contractId}`, "success");

      if (result.submitResult?.success) {
        log(`Wallet deployed! TX: ${result.submitResult.hash.slice(0, 20)}...`, "success");
        setContractId(result.contractId);
        setCredentialId(result.credentialId);
        await fetchBalance(result.contractId);
      } else {
        log(`Deployment failed: ${result.submitResult?.error}`, "error");
      }
    } catch (error) {
      log(`Failed to create wallet: ${error}`, "error");
    } finally {
      setLoading("");
    }
  }

  async function connectWallet() {
    if (!kit) return;

    setLoading("Connecting...");
    log("Prompting for passkey selection...");

    try {
      // Authenticate and get credential
      const { credentialId: credId } = await kit.authenticatePasskey();
      log(`Authenticated: ${credId.slice(0, 30)}...`, "success");

      // Connect with the credential
      const result = await kit.connectWallet({ credentialId: credId });

      if (result) {
        log(`Connected to: ${result.contractId}`, "success");
        setContractId(result.contractId);
        setCredentialId(result.credentialId);
        await fetchBalance(result.contractId);
      }
    } catch (error) {
      log(`Failed to connect: ${error}`, "error");
    } finally {
      setLoading("");
    }
  }

  async function disconnect() {
    if (!kit) return;

    await kit.disconnect();
    setContractId("");
    setCredentialId("");
    setBalance("0");
    log("Disconnected", "info");
  }

  // =============================================================================
  // BALANCE & FUNDING
  // =============================================================================

  async function fetchBalance(walletAddress?: string) {
    const address = walletAddress || contractId;
    if (!address) return;

    if (!sponsorKeypair) {
      log("No sponsor keypair configured. Fund manually.", "error");
      return;
    }

    try {
      const server = new rpc.Server(CONFIG.rpcUrl);
      const sponsorAccount = await server.getAccount(sponsorKeypair.publicKey());

      const balanceOp = Operation.invokeContractFunction({
        contract: Asset.native().contractId(CONFIG.networkPassphrase),
        function: "balance",
        args: [
          new Address(contractId).toScVal(),
        ],
      });

      const tx = new TransactionBuilder(sponsorAccount, {
        fee: "2000",
        networkPassphrase: CONFIG.networkPassphrase,
      })
        .addOperation(balanceOp)
        .setTimeout(300)
        .build();

      // Simulate
      const simulated = await server.simulateTransaction(tx);

      if (simulated) {
        const xlm = (Number(scValToNative((simulated as any).result.retval)) / 10_000_000).toFixed(2);
        setBalance(xlm);
        log(`Balance: ${xlm} XLM`, "info");
      } else {
        setBalance("0");
      }
    } catch (error) {
      log(`Failed to fetch balance: ${error}`, "error");
    }
  }

  async function fundWallet() {
    if (!contractId) return;

    setLoading("Funding via Friendbot...");
    log("Requesting funds from Friendbot...");

    try {
      // Friendbot funds G-addresses, not C-addresses directly
      // We need to fund a temporary account and transfer
      // For simplicity, we'll fund the sponsor and then transfer

      if (!sponsorKeypair) {
        log("No sponsor keypair configured. Fund manually.", "error");
        return;
      }

      // Fund sponsor via Friendbot
      const friendbotUrl = `https://friendbot.stellar.org?addr=${sponsorKeypair.publicKey()}`;
      const response = await fetch(friendbotUrl);

      if (!response.ok) {
        // Sponsor might already be funded
        log("Sponsor might already be funded, attempting transfer...", "info");
      } else {
        log("Sponsor funded via Friendbot", "success");
      }

      // Now transfer from sponsor to smart wallet
      const server = new rpc.Server(CONFIG.rpcUrl);
      const sponsorAccount = await server.getAccount(sponsorKeypair.publicKey());

      // Build SAC transfer to smart wallet
      const nativeAsset = Asset.native();
      const sacAddress = nativeAsset.contractId(CONFIG.networkPassphrase);

      // Simple approach: Use a Soroban transfer
      log("Transferring 100 XLM to smart wallet...", "info");

      // For SAC transfer, we need to invoke the token contract
      // This is a simplified version - in production use proper SAC invocation
      const transferAmount = BigInt(100 * 10_000_000); // 100 XLM

      // Build the transfer operation
      const transferOp = Operation.invokeContractFunction({
        contract: sacAddress,
        function: "transfer",
        args: [
          new Address(sponsorKeypair.publicKey()).toScVal(),
          new Address(contractId).toScVal(),
          nativeToScVal(transferAmount, {type: "i128"})
        ],
      });

      const tx = new TransactionBuilder(sponsorAccount, {
        fee: "2000",
        networkPassphrase: CONFIG.networkPassphrase,
      })
        .addOperation(transferOp)
        .setTimeout(300)
        .build();

      // Simulate
      const simulated = await server.simulateTransaction(tx);
      if (!("result" in simulated)) {
        log(`Simulation failed: ${JSON.stringify(simulated)}`, "error");
        return;
      }

      // Assemble and sign
      const assembled = rpc.assembleTransaction(tx, simulated).build();
      assembled.sign(sponsorKeypair);

      // Submit
      const result = await server.sendTransaction(assembled);
      log(`Transfer submitted: ${result.hash}`, "info");

      // Poll for result
      let status = await server.getTransaction(result.hash);
      while (status.status === "NOT_FOUND") {
        await new Promise((r) => setTimeout(r, 1000));
        status = await server.getTransaction(result.hash);
      }

      if (status.status === "SUCCESS") {
        log("Transfer successful!", "success");
        await fetchBalance();
      } else {
        log(`Transfer failed: ${status.status}`, "error");
      }
    } catch (error) {
      log(`Funding failed: ${error}`, "error");
    } finally {
      setLoading("");
    }
  }

  // =============================================================================
  // DEFINDEX DEPOSIT
  // =============================================================================

  async function depositToVault() {
    if (!kit || !contractId) {
      log("Wallet not connected", "error");
      return;
    }

    if (!sponsorKeypair) {
      log("Sponsor keypair required for smart wallet transactions", "error");
      return;
    }

    setLoading("Preparing deposit...");
    const amount = parseInt(depositAmount);
    log(`Starting deposit of ${amount} stroops (${amount / 10_000_000} XLM) to vault...`);

    try {
      // Step 1: Call DeFindex API with smart wallet as caller
      log("Calling DeFindex API...");

      const apiResponse = await fetch(
        `${CONFIG.defindexApiUrl}/vault/${CONFIG.defindexVault}/deposit?network=testnet`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${CONFIG.defindexApiKey}`,
          },
          body: JSON.stringify({
            amounts: [amount],
            caller: contractId,
            invest: true,
            slippageBps: 100,
          }),
        }
      );

      if (!apiResponse.ok) {
        const errorText = await apiResponse.text();
        throw new Error(`API error ${apiResponse.status}: ${errorText}`);
      }

      const response = await apiResponse.json();

      log(`API Response: isSmartWallet=${response.isSmartWallet}`, "info");
      log(`operationXDR: ${response.operationXDR?.slice(0, 50)}...`, "info");
      log(`xdr: ${response.xdr ? "present" : "null (expected for smart wallet)"}`, "info");

      // Step 2: Build transaction from operationXDR
      log("Building transaction from operationXDR...");
      if(!response.operationXDR) {
        throw Error("operationXDR not present")
      }
      const operation = xdr.Operation.fromXDR(response.operationXDR, "base64");

      // Step 3: Create transaction with sponsor as source
      const server = new rpc.Server(CONFIG.rpcUrl);
      const sponsorAccount = await server.getAccount(sponsorKeypair.publicKey());

      const tx = new TransactionBuilder(sponsorAccount, {
        fee: "10000000", // High fee for safety
        networkPassphrase: CONFIG.networkPassphrase,
      })
        .addOperation(operation)
        .setTimeout(300)
        .build();

      // Step 4: Simulate to get auth entries
      log("Simulating transaction...");
      const simulated = await server.simulateTransaction(tx);

      if (!("result" in simulated)) {
        throw new Error(`Simulation failed: ${JSON.stringify(simulated)}`);
      }

      log("Simulation successful, signing auth entries...", "success");

      // Step 5: Sign auth entries with smart wallet (WebAuthn)
      // Get auth entries from simulation result
      const simulatedResult = simulated as rpc.Api.SimulateTransactionSuccessResponse;
      const authEntries = simulatedResult.result?.auth;

      if (!authEntries || authEntries.length === 0) {
        throw new Error("No auth entries found in simulation");
      }

      log(`Found ${authEntries.length} auth entries to sign`);

      // Sign each auth entry using kit.signAuthEntry()
      const signedAuthEntries: xdr.SorobanAuthorizationEntry[] = [];

      for (let i = 0; i < authEntries.length; i++) {
        const entry = authEntries[i];
        log(`Signing auth entry ${i + 1}/${authEntries.length}...`);

        // Check if this auth entry belongs to our smart wallet
        const credentials = entry.credentials();
        if (credentials.switch().name === "sorobanCredentialsAddress") {
          const address = credentials.address().address();
          const addressStr = Address.fromScAddress(address).toString();

          if (addressStr === contractId) {
            // This is our smart wallet's auth entry - sign it with passkey
            log(`Auth entry ${i + 1} is for smart wallet, prompting passkey...`);
            const signedEntry = await kit.signAuthEntry(entry);
            signedAuthEntries.push(signedEntry);
          } else {
            // Not our smart wallet, keep as-is
            signedAuthEntries.push(entry);
          }
        } else {
          // Source account credential, keep as-is
          signedAuthEntries.push(entry);
        }
      }

      log("All auth entries signed!", "success");

      // Step 6: Rebuild transaction with signed auth entries
      log("Rebuilding transaction with signed auth...");

      // Get the invoke host function operation from the original transaction
      const invokeOp = tx.operations[0] as Operation.InvokeHostFunction;

      // Create new operation with signed auth
      const newOp = Operation.invokeHostFunction({
        func: invokeOp.func,
        auth: signedAuthEntries,
      });

      // Fetch FRESH account for re-simulation (sequence number must be current!)
      const freshSponsorAccount = await server.getAccount(sponsorKeypair.publicKey());

      // Build transaction for re-simulation (WebAuthn signatures are larger!)
      const txForResim = new TransactionBuilder(freshSponsorAccount, {
        fee: "10000000",
        networkPassphrase: CONFIG.networkPassphrase,
      })
        .addOperation(newOp)
        .setTimeout(300)
        .build();

      // Step 7: Re-simulate with signed auth to get accurate resource costs
      log("Re-simulating with signed auth entries...");
      const resimulated = await server.simulateTransaction(txForResim);

      if (!("result" in resimulated)) {
        throw new Error(`Re-simulation failed: ${JSON.stringify(resimulated)}`);
      }

      log("Re-simulation successful!", "success");

      // Step 8: Assemble final transaction with correct resources
      const finalTx = rpc.assembleTransaction(txForResim, resimulated).build();

      // Step 9: Sign envelope with sponsor
      log("Signing envelope with sponsor...");
      finalTx.sign(sponsorKeypair);

      log(`Final tx: ${finalTx.toXDR()}`)
      // Step 10: Submit
      log("Submitting transaction...");
      const submitResult = await server.sendTransaction(finalTx);
      log(`Transaction submitted: ${submitResult.hash}`, "info");

      // Step 9: Poll for result
      log("Waiting for confirmation...");
      let status = await server.getTransaction(submitResult.hash);
      let attempts = 0;

      while (status.status === "NOT_FOUND" && attempts < 30) {
        await new Promise((r) => setTimeout(r, 1000));
        status = await server.getTransaction(submitResult.hash);
        log(`status: ${status}`)
        attempts++;
      }

      if (status.status === "SUCCESS") {
        log("Deposit successful!", "success");
        log(`Transaction hash: ${submitResult.hash}`, "success");
        await fetchBalance();
      } else {
        log(`Transaction failed: ${status.status}`, "error");
      }
    } catch (error) {
      log(`Deposit failed: ${error}`, "error");
    } finally {
      setLoading("");
    }
  }

  // =============================================================================
  // RENDER
  // =============================================================================

  const isConnected = !!contractId;

  return (
    <div className="container">
      <h1>Smart Wallet + DeFindex POC</h1>

      {/* Status Card */}
      <div className="card">
        <div className={`status ${isConnected ? "connected" : ""}`}>
          Status: {isConnected ? "Connected" : "Not connected"}
        </div>
        {isConnected && (
          <>
            <div className="balance">{balance} XLM</div>
            <div className="address">Contract: {contractId}</div>
            <div className="address">Credential: {credentialId.slice(0, 40)}...</div>
          </>
        )}
        {loading && <div className="loading">{loading}</div>}
      </div>

      {/* Wallet Actions */}
      <div className="card">
        <h2>Wallet</h2>

        {!isConnected ? (
          <>
            <div className="input-group">
              <label>
                Name:
                <input
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="Your name"
                />
              </label>
            </div>
            <div className="button-group">
              <button onClick={createWallet} disabled={!kit || !!loading}>
                Create Wallet
              </button>
              <button onClick={connectWallet} disabled={!kit || !!loading} className="secondary">
                Connect Existing
              </button>
            </div>
          </>
        ) : (
          <div className="button-group">
            <button onClick={() => fetchBalance()} disabled={!!loading}>
              Refresh Balance
            </button>
            <button onClick={fundWallet} disabled={!!loading || !sponsorKeypair}>
              Fund (100 XLM)
            </button>
            <button onClick={disconnect} disabled={!!loading} className="danger">
              Disconnect
            </button>
          </div>
        )}
      </div>

      {/* DeFindex Deposit */}
      {isConnected && (
        <div className="card">
          <h2>Deposit to DeFindex Vault</h2>
          <div className="address">Vault: {CONFIG.defindexVault}</div>

          <div className="input-group">
            <label>
              Amount (stroops):
              <input
                type="number"
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                placeholder="10000000"
              />
            </label>
            <span style={{ color: "#888", fontSize: "12px" }}>
              = {(parseInt(depositAmount || "0") / 10_000_000).toFixed(2)} XLM
            </span>
          </div>

          <div className="button-group">
            <button onClick={depositToVault} disabled={!!loading || !sponsorKeypair}>
              Deposit to Vault
            </button>
          </div>

          {!sponsorKeypair && (
            <div style={{ color: "#f87171", fontSize: "12px", marginTop: "8px" }}>
              Configure VITE_SPONSOR_SECRET in .env to enable deposits
            </div>
          )}
        </div>
      )}

      {/* Configuration Info */}
      <div className="card">
        <h2>Configuration</h2>
        <div className="address">RPC: {CONFIG.rpcUrl}</div>
        <div className="address">API: {CONFIG.defindexApiUrl}</div>
        <div className="address">Sponsor: {sponsorKeypair?.publicKey() || "Not configured"}</div>
      </div>

      {/* Logs */}
      <div className="card">
        <h2>Activity Log</h2>
        <div className="logs">
          {logs.length === 0 ? (
            <div className="log-entry info">No activity yet</div>
          ) : (
            logs.map((entry, i) => (
              <div key={i} className={`log-entry ${entry.type}`}>
                <span className="log-time">{entry.time}</span>
                {entry.message}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
