# Smart Wallet + DeFindex POC

A proof-of-concept demonstrating how to integrate [DeFindex](https://defindex.io) vaults with Stellar Smart Wallets using WebAuthn passkey authentication.

> **Warning: Not for Production Use**
>
> This POC exposes the DeFindex API key directly in the client-side code. For production deployments, you **must** use a proxy server to securely handle API authentication. Never expose API keys in frontend applications.

## Overview

This project showcases the integration between:

- **[Smart Account Kit](https://github.com/kalepail/smart-account-kit)** - A TypeScript SDK by [@kalepail](https://github.com/kalepail) for deploying and managing [OpenZeppelin Smart Account contracts](https://docs.openzeppelin.com/contracts/5.x/api/account) on Stellar/Soroban with WebAuthn passkey authentication
- **DeFindex Protocol** - A vault/investment system on Stellar for automated yield strategies

### What Are Smart Wallets?

Smart Wallets (Smart Accounts) are Soroban smart contracts that function as programmable wallets. Unlike traditional Stellar accounts controlled by a single secret key, Smart Accounts implement the OpenZeppelin architecture with:

- **Passkey Authentication**: Secured by biometrics (Face ID, Touch ID) or hardware keys instead of seed phrases
- **Context Rules**: Authorization rules specifying which signers can perform which operations
- **Policy Enforcement**: Programmable constraints like multisig thresholds and spending limits

Each Smart Account is deployed at a unique `C...` address (contract address) and cannot sign transactions directly - they must be invoked within a transaction signed by a sponsor account.

## How It Works

### The OperationXDR Flow

When using smart wallets with DeFindex, the standard transaction flow changes significantly. The DeFindex API detects smart wallet addresses (C-addresses) and returns an `operationXDR` instead of a pre-built transaction.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         Smart Wallet + DeFindex Flow                        │
└─────────────────────────────────────────────────────────────────────────────┘

1. API Call
   │
   ├─► Call DeFindex API with smart wallet address as caller
   │   POST /vault/{VAULT_ID}/deposit
   │   { amounts: [...], caller: "C...address", invest: true }
   │
   └─► Receive response:
       • operationXDR (base64-encoded Soroban operation)
       • xdr: null (no pre-built transaction for smart wallets)
       • isSmartWallet: true

2. Build Transaction
   │
   └─► Create TransactionBuilder with SPONSOR (G-address) as source
       and add the operation from operationXDR

3. Simulate Transaction
   │
   └─► Get authorization entries (SorobanAuthorizationEntry[])
       These define what needs to be signed by whom

4. Sign Auth Entries with Smart Wallet
   │
   ├─► Filter auth entries for smart wallet address
   ├─► Call kit.signAuthEntry(entry) → triggers WebAuthn passkey prompt
   └─► User authenticates with biometrics/hardware key

5. Re-simulate with Signed Auth
   │
   └─► WebAuthn signatures are larger, so re-simulation is needed
       for accurate resource costs

6. Assemble Final Transaction
   │
   └─► Use rpc.assembleTransaction() with proper fees and resources

7. Sign Envelope with Sponsor
   │
   └─► Sign transaction envelope with sponsor keypair
       (pays transaction fees)

8. Submit to Network
   │
   └─► Send to Stellar/Soroban RPC and poll for result
```

### Key Insight

The dual-signature pattern is critical:
- **Smart wallet authorization** happens in auth entries (step 4) via passkey
- **Envelope signature** happens with sponsor (step 7) via traditional keypair
- Both are required for a valid transaction

### Code Example

```typescript
// 1. Call DeFindex API with smart wallet address
const response = await fetch(`${API}/vault/${VAULT}/deposit?network=testnet`, {
  method: "POST",
  headers: { "x-api-key": API_KEY },
  body: JSON.stringify({
    amounts: [amount],
    caller: contractId, // C-address (smart wallet)
    invest: true,
    slippageBps: 100,
  }),
});

const data = await response.json();
// data.operationXDR contains the deposit operation
// data.xdr is null for smart wallets
// data.isSmartWallet is true

// 2. Build transaction from operationXDR
const operation = xdr.Operation.fromXDR(data.operationXDR, "base64");
const tx = new TransactionBuilder(sponsorAccount, { fee, networkPassphrase })
  .addOperation(Operation.fromXDRObject(operation))
  .setTimeout(300)
  .build();

// 3. Simulate to get auth entries
const simResult = await rpc.simulateTransaction(tx);
const authEntries = simResult.result.auth;

// 4. Sign auth entries with passkey (triggers biometric prompt)
const signedAuthEntries = [];
for (const entry of authEntries) {
  if (isSmartWalletAuth(entry, contractId)) {
    signedAuthEntries.push(await kit.signAuthEntry(entry));
  } else {
    signedAuthEntries.push(entry);
  }
}

// 5-6. Rebuild, re-simulate, and assemble with signed auth
const rebuiltTx = rebuildWithSignedAuth(tx, signedAuthEntries);
const finalSimResult = await rpc.simulateTransaction(rebuiltTx);
const assembledTx = rpc.assembleTransaction(rebuiltTx, finalSimResult);

// 7. Sign envelope with sponsor
assembledTx.sign(sponsorKeypair);

// 8. Submit
await rpc.sendTransaction(assembledTx);
```

## Prerequisites

1. **DeFindex API running locally** on port 3000
2. **Testnet sponsor keypair** - Generate and fund via Friendbot
3. **Browser with WebAuthn support** (Chrome, Safari, Firefox)

## Setup

```bash
# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Edit .env and add your sponsor secret key
```

### Environment Variables

```bash
VITE_RPC_URL=https://soroban-testnet.stellar.org
VITE_NETWORK_PASSPHRASE=Test SDF Network ; September 2015
VITE_ACCOUNT_WASM_HASH=...          # Smart account contract code hash
VITE_WEBAUTHN_VERIFIER=...          # WebAuthn verifier contract address
VITE_NATIVE_TOKEN=...               # Native asset contract address
VITE_DEFINDEX_API_URL=http://localhost:3000
VITE_DEFINDEX_API_KEY=your_api_key  # WARNING: Exposed in client!
VITE_DEFINDEX_VAULT=...             # Target vault contract address
VITE_SPONSOR_SECRET=S...            # Testnet sponsor secret key
```

### Generate a Sponsor Keypair

```bash
# Using Node.js:
node -e "const k = require('@stellar/stellar-sdk').Keypair.random(); console.log('Public:', k.publicKey()); console.log('Secret:', k.secret());"

# Fund via Friendbot:
curl "https://friendbot.stellar.org?addr=YOUR_PUBLIC_KEY"
```

## Run

```bash
# Start DeFindex API (in another terminal)
cd /path/to/defindex-api
yarn start:dev

# Start this POC
npm run dev
```

Open http://localhost:5173

## Usage Flow

1. **Create Wallet** - Creates a passkey via WebAuthn and deploys a smart account contract
2. **Fund Wallet** - Transfers 100 XLM from sponsor to smart wallet
3. **Deposit to Vault** - Signs with passkey and submits deposit transaction to DeFindex

## Project Structure

```
src/
├── App.tsx       # Main component with all logic
├── main.tsx      # Entry point with Buffer polyfill
├── styles.css    # Dark theme UI styling
└── vite-env.d.ts # TypeScript environment types
```

## Technology Stack

- **React 19** + **TypeScript** + **Vite**
- **[@stellar/stellar-sdk](https://github.com/stellar/js-stellar-sdk)** - Stellar blockchain operations
- **[smart-account-kit](https://github.com/kalepail/smart-account-kit)** - Smart wallet management with WebAuthn
- **[@defindex/sdk](https://github.com/paltalabs/defindex)** - DeFindex vault interactions

## Production Considerations

### API Key Security

This POC exposes the DeFindex API key in client-side code via `VITE_DEFINDEX_API_KEY`. For production:

```
┌─────────────┐      ┌─────────────────┐      ┌──────────────┐
│   Browser   │ ───► │  Proxy Server   │ ───► │ DeFindex API │
│  (No keys)  │      │ (Holds API key) │      │              │
└─────────────┘      └─────────────────┘      └──────────────┘
```

1. Create a backend proxy server that holds the API key securely
2. Frontend calls your proxy, which forwards requests to DeFindex
3. Never expose API keys in frontend applications

### Sponsor Key Management

The sponsor keypair (`VITE_SPONSOR_SECRET`) pays transaction fees. In production:
- Use a secure key management system
- Consider a backend service to sponsor transactions
- Implement rate limiting to prevent abuse

## Credits

- **[Smart Account Kit](https://github.com/kalepail/smart-account-kit)** by [@kalepail](https://github.com/kalepail) - OpenZeppelin Smart Account implementation for Stellar/Soroban
- **[DeFindex](https://defindex.io)** by [Paltalabs](https://paltalabs.io) - DeFi vault infrastructure for Stellar

## Notes

- This is a POC - not production ready
- All logic is in one file for simplicity
- Logs are displayed in the UI for debugging
- Requires browser with WebAuthn support
