# Build status — what exists, where, and how it was verified

> **Cutoff: 2026-08-09; §5 rows 1–3 revised 2026-11-24.** This document exists because [`TOKENOMICS-V2.md`](TOKENOMICS-V2.md) is
> a *derivation* — it says what should happen — and until now there was no place that said what
> **does** happen. When the two contradict each other, this one wins: the source of truth for this
> file is addresses on Base Sepolia and responses from `https://conductors.io/api`, not the design.
>
> Writing rule: **nothing goes in here without an address, an endpoint or a script that
> reproduces it.** "It's implemented" without one of those goes in §5 (what's missing), not in §1.

---

## 1. Deployed contracts — Base Sepolia (chainId 84532)

`deployments/baseSepolia.json` (the `deployments/` directory is gitignored: these addresses
only live there, in the production `.env` and in this table).

| Contract | Address | Role |
|---|---|---|
| `DOBX` | `0x7E18D1DE113C7F0D02998f61F2715bA5acE5E3c5` | quote token for all curves (18 dp) |
| `AgentLaunchpad` | `0xA16C303E28F5220196f84fEAa7A1E376f29bd6CA` | `launch()` + `deployController()` |
| `AgentControllerFactory` | `0x8aA347f079B34fD189bD72B5AfeF604F59dDcC3b` | deploys one `AgentController` per agent |
| `KycRegistry` | `0x8c75969aF053a4b4203685b441EDCe9372B077d2` | on-chain mirror of DobProtocol's KYC |
| `platformTreasury` | `0x305DaB055730E0b3AB193051e67ADa3E9BC59142` | DOBX supply + fees + leftover A inventory |

Sources for each contract in `contracts/`: `DOBX.sol`, `AgentLaunchpad.sol`,
`AgentControllerFactory.sol`, `AgentController.sol`, `AgentBondingCurve.sol`, `AgentAMM.sol`,
`AgentShareToken.sol`, `KycRegistry.sol`, `OperatorStake.sol`.

**No longer exist** (deleted in `ab99832`, per §8 of TOKENOMICS-V2): `AgentConverter`,
`AgentBuyback`, `AgentTreasury`, `TokenomicsFactory`. Nothing from the model signed on 2026-07-05
remains in the tree.

## 2. Live agents with the A→B crossing set up

Both came out of real E2E runs, not seeds. They are left in production on purpose: they are
the only live demonstration of the crossing, including the divergence between the *announced* rate
and the *paid* rate. Deleting them is task #7 and is the user's decision.

| Agent | `AgentController` | Retained | Paid rate | Grace |
|---|---|---|---|---|
| `agt_b93f715928fb43baae96` "E2E Cruce" | `0x2AF6794289D75c88a89775aA827DFba0dB57CB33` | 30% | 0.7 B per A | 0 s |
| `agt_fab6265bbe9546409a23` "E2E Ratio" | `0x5C7C185Cc97d1330bdC75D2F4f0c506619e665A6` | 30% | 0.7 B per A | 0 s |

Both: 100,000 USD pool, 36 months, 15% discount, A floor = 0.0824 USD.
Verifiable without credentials: `curl -s https://conductors.io/api/agents`.

## 3. What is verified against a real chain

Three scripts, all against live Base Sepolia — not local Hardhat, not forks. Each one launches its
own small agent so as not to spend treasury funds observing an arithmetic property.

### 3.1 `scripts/e2e-crossing.js` — the crossing
Buys A on the curve, attaches a controller, activates, converts. Verifies that A is **burned**, that
the converter receives B, that it does **not** receive DOBX, and that the reserve that backed that A
goes out to the `capexSink`. The observed rate is `bOut = aIn × convertibleB / aSupplyAtActivation` — which is
the one that must be shown in the UI, not `1 − retainedBps`: they diverge as soon as the issued B is not 1:1
against the A supply.

### 3.2 `scripts/e2e-grace.js` — grace does close the door
The two previous runs used `graceDays 0`, meaning the grace clock had never been exercised
against real block timestamps. The script activates with a short grace period, checks that
`convert()` **reverts** with a message containing "grace", waits out the clock, and checks that
the *same call* to the *same controller* now succeeds. (Since the batched crossing the entry point is
`requestConversion()`, grace is at least 2 days, and B arrives on `claim()` once the batch settles.) Result: 0.7 B per A with 30% retained.

> Detail the script documents in the code: `requestConversion()` checks `activated → grace →
> wholeShares > 0 → kyc`, in that order. The first half is grace-only even if the address is
> not approved; the second half needs the mirror written, or it would revert on KYC and it would **look like**
> the grace period never expired.

### 3.3 `scripts/e2e-graduation.js` — graduation without a price jump
The claim in the `AgentBondingCurve` header is "no graduation price cliff". A curve that
graduates into an AMM at a price different from the terminal one hands the gap to the first
post-graduation trader, so what is asserted is **price continuity**, not that `graduated`
has changed to `true`. Measured: **0.109% drift** between the curve's terminal price and
`quoteReserve / shareReserve` of the seeded AMM. The script fails if it exceeds 1%.

### 3.4 Guards that remained in the scripts
- `settled(() => provider.getCode(addr), c => c !== "0x")` — the public Base Sepolia RPC
  returns `0x` for a freshly mined contract; without this every call fails with `BAD_DATA`.
- The leftover A inventory is reported by subtracting what was bought, because in this deployment
  `platformTreasury` **is** the signer and its balance includes the A the script has just bought.

## 4. What exists in the BFF / web (private Conductors app repo, commit `52b8d2f`)

| Piece | Where | Status |
|---|---|---|
| KYC read from DobProtocol | `services/dob.client.js#getKycStatus`, `routes/auth.routes.js` `GET /kyc/status`, `POST /kyc/sync` | ✅ live (401 without JWT, verified in prod) |
| On-chain KYC mirror | `services/evm-launch.client.js#setKycApproved` → `KycRegistry.setApproved` | ✅ live |
| Capped faucet | cap per request, per 24 h window, and cooldown per wallet | ✅ live (429 verified in prod) |
| 400 on malformed addresses | `lib/evm-address.js` (`evmAddress` / `looksEvm` / `maybeEvmAddress`) | ✅ live — previously these were 500s from inside ethers |
| Vesting of retained B | `GET /agents/:id/vesting`, `POST /agents/:id/vesting/release/prepare`, `components/VestingCard.tsx` | ✅ live |

`releaseRetained()` is **permissionless** and always pays the controller's immutable `creator`,
so the card needs no ownership check: a stranger who signs is giving away gas.

## 5. What is NOT built or tested

This is the honest list. Nothing here has an address or an endpoint.

| # | Missing | Why it matters |
|---|---|---|
| 1 | ~~**The real DobProtocol pool as product B.**~~ **Wired (2026-10-19).** `apumail` (`agt_120c7dc39ce14e5180a8`) has a real `DistributionPoolV2` `0x9638cC742cD08D2E406682d12Ff945675114f045` whose participation token `0x3c52b6FF90ab47F16B075d8396033EcBbE2f0391` is B, held by controller `0x6a0633894c6c46Cff8A16ae0e16155E075Ea09eC`. A conversion against it is still unexercised: its grace runs until ~2027-01-17. | The scripts in §3 still use `MockParticipation`. |
| 2 | ~~**The x402 revenue circuit → pool → distribution.**~~ **Proven (2026-10-19/23).** x402 via `https://conductors.io/api/x/agt_120c7dc39ce14e5180a8/` pays the pool (tx `0x0c1d99b9…`), and distribution round 0 paid it out (tx `0x6456a6a6…`). `GET /agents/:id/revenue` and `/distributions` show both. | Volume is test traffic only. |
| 3 | ~~**End-to-end KYC with a genuinely approved user.**~~ **Dropped (2026-11-24): KYC is not a Conductors requirement.** It belongs to DobProtocol's marketplace. The app's BFF (`CROSSING_KYC` unset) registers a holder in the controller's `KycRegistry` itself (it is the attestor), so controllers deployed with a registry still open; `CROSSING_KYC=required` restores the gate. | — |
| 4 | **Mainnet** — partial (2026-11-28): **$DAM is live on Base** at `0xb4c35A54a571865D25e52dbCbaa956b57123018A` (1,000,000,000, 18 dp, no owner/mint; Sourcify exact match), whole supply in the Safe `0x308E143a7829C9C52340b5E68AcBc0879628d28F` (1/1, signers to be added). Launchpad, factories and liquidity are still Sepolia-only. **Bridge to Robinhood Chain (4663) live (2026-11-28)** over LayerZero, lock-and-mint with one canonical supply (`contracts/bridge/DamBridge.sol`): `DamOFTAdapter` on Base `0xcA13152982520552912fa3D5b86aB145AcB229E2` locks DAM; `DamOFT` on Robinhood `0x722088403dD28556663384C5D6C06cF69E1C0034` mints only what is locked (EIDs 30184 ⇄ 30416, peers and 80k lzReceive gas set in the constructors, endpoint-default DVN). Owner and delegate of both = the Safe, recreated at the same address on Robinhood. Sourcify exact match for all three. Pathway hardened from the endpoint's dead-DVN default to the LayerZero Labs DVN on both ends (Base `0x9e05…ac25`, conf 10 ⇄ Robinhood `0xd01a…5b12`, conf 5), set by the Safe. **Robinhood launchpad redeployed over the bridged DAM (2026-11-28):** `AgentLaunchpad` `0xBDc7cB76734464B17D0cc6134bbFCbDd9335c851` (quote = DamOFT, treasury = Safe), `AgentControllerFactory` `0x9eC1E42D72C1E92bE3dd8D35d399c8d69CE06EBA`, `KycRegistry` `0x42A3BBC3f572a5C685EB1a0f676DBe9c13f9893c`. Wired in one constructor by `contracts/deploy/LaunchpadWiring.sol` (`0x7979…07d4`), so owner, launcher, KYC owner and attestor = the BFF key `0x305D…9142` and the deploying wallet holds no role. Sourcify-verified. Retired: old launchpad `0xB1cb…4a78` and its own 1B DOBX `0x4f4C…7349` (all in `0x305D`, no other holder; Volta, its only agent, had no trades). | No DAM liquidity yet: no price, no DAM/USD. |
| 5 | **Key separation** — partial (2026-11-24): the hot roles have their own keys (attestor `0xdDFE…BA4f`, faucet+gas `0x6D80…584e`, anchor `0xCF25…2659`); `0x305D…9142` is still deployer, owner and treasury. | Owner/treasury should move to a multisig before mainnet — see [`OPERATIONS.md`](OPERATIONS.md) §2. |
| 6 | **Immutability of the `AgentController`** — decide and put it in writing. | §7.3-3 of TOKENOMICS-V2: if it is upgradeable without a timelock, it reopens everything it closes. |
| 7 | **DOBX issuance and distribution** — issuance done on Base (2026-11-28, see #4); distribution still open ( who holds it at launch, how someone who only has USDC gets in). | §7.3-4. |
| 8 | **Numerical calibration of discount ↔ curve** for a real agent. | §7.3-5: without this, §3.4 of TOKENOMICS-V2 is theory. |
| 9 | **Released capex stays in DOBX**, and financing a physical asset forces selling it. | §4.2 — the open item TOKENOMICS-V2 flags as the most urgent, and it is still open. |

## 6. How to reproduce

```bash
cd conductors-contracts                       # .env with PRIVATE_KEY funded on Base Sepolia
npx hardhat run scripts/e2e-crossing.js   --network baseSepolia
npx hardhat run scripts/e2e-grace.js      --network baseSepolia   # GRACE_SECONDS=180 by default
npx hardhat run scripts/e2e-graduation.js --network baseSepolia   # SUPPLY/GRAD_RAISE/SHARES
```

Each script launches its own agent: they do not touch the ones in §2 or the production treasury
beyond the DOBX they spend buying on their own curve.
