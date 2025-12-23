# Smart Wallet + DeFindex POC

A simple proof-of-concept for depositing into DeFindex vaults using Stellar Smart Wallets (WebAuthn passkeys).

## Prerequisites

1. **DeFindex API running locally** on port 3000
2. **Testnet sponsor keypair** - Generate and fund via Friendbot

## Setup

```bash
# Install dependencies
cd temp/smart-wallet-defindex-example
npm install

# Configure environment
# Edit .env and add your sponsor secret key:
VITE_SPONSOR_SECRET=S...your_testnet_secret...
```

### Generate a Sponsor Keypair

```bash
# Using Stellar Laboratory or Node.js:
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

1. **Create Wallet** - Creates a passkey and deploys a smart account contract
2. **Fund Wallet** - Transfers 100 XLM from sponsor to smart wallet
3. **Deposit to Vault** - Signs with passkey and submits deposit transaction

## How It Works

### Smart Wallet Flow

1. Smart wallets (C-addresses) can't sign transactions directly
2. The DeFindex API detects C-addresses and returns:
   - `operationXDR` - The deposit operation
   - `xdr: null` - No pre-built transaction
   - `isSmartWallet: true` - Flag for integrators
3. This POC builds a transaction with sponsor as source
4. Signs auth entries with WebAuthn (passkey)
5. Signs envelope with sponsor keypair
6. Submits to network

### Key Integration Points

```typescript
// 1. Call API with smart wallet as caller
const response = await fetch(`${API}/vault/${VAULT}/deposit?network=testnet`, {
  method: "POST",
  body: JSON.stringify({
    amounts: [amount],
    caller: contractId, // C-address
    invest: false,
  }),
});

// 2. Build transaction from operationXDR
const operation = xdr.Operation.fromXDR(data.operationXDR, "base64");
const tx = new TransactionBuilder(sponsorAccount, { ... })
  .addOperation(Operation.fromXDRObject(operation))
  .build();

// 3. Simulate and sign with smart wallet
const simulated = await server.simulateTransaction(tx);
const signedTx = await kit.sign(rpc.assembleTransaction(tx, simulated));

// 4. Sign envelope with sponsor
signedTx.sign(sponsorKeypair);

// 5. Submit
await server.sendTransaction(signedTx);
```

## Files

```
src/
├── App.tsx       # Main component with all logic (~400 lines)
├── main.tsx      # Entry point
├── styles.css    # Minimal styling
└── vite-env.d.ts # TypeScript env types
```

## Notes

- This is a POC - not production ready
- Requires Chrome or browser with WebAuthn support
- All logic is in one file for simplicity
- Logs are displayed in the UI for debugging
