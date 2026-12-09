# $DAM en Solana: OFT de LayerZero (Base ⇄ Solana)

Puente lock-and-mint del $DAM entre Base y Solana con LayerZero V2, ensayado de punta a punta en
testnet (Base Sepolia ⇄ Solana devnet) el 2026-12-09. Mainnet está **preparado y sin ejecutar**:
lo firma Oscar (sección final).

- **Base:** `DamOFTAdapter` (`contracts/bridge/DamBridge.sol`) bloquea DAM. En mainnet ya existe
  (`0xcA13…29E2`, el mismo que va a Robinhood); Solana es un peer más de ese adapter.
- **Solana:** el programa OFT de LayerZero (ejemplo `oft-solana` de `create-lz-oapp`), desplegado
  por nosotros, con un **mint SPL nuevo de 9 decimales** cuya mint authority es el **OFT store**.
  sharedDecimals = 6, así que el monto viaja con 6 decimales y Base (18) ⇄ Solana (9) se convierten solos.
  Mintea solo lo que se bloquea en Base: supply en Solana = DAM bloqueado en el adapter.
- **DVN:** LayerZero Labs en las dos puntas. Executor: el de LayerZero.
- **Peers al final**, después de librerías, DVN, executor y enforced options (`tasks/common/wire.ts`
  reordena las txs de `lz:oapp:wire`).

Proyecto: `solana/oft-dam/` (Hardhat + Anchor). Los keypairs (`target/deploy/*.json`,
`*-keypair.json`) están en `.gitignore` y nunca van al repo.

## Direcciones de testnet

| Qué | Dirección |
|---|---|
| Programa OFT (Solana devnet) | `4LcaGxpe3VJk2WdMX65DHd1dh4sasGEEi8NNuGkkVqDv` |
| ProgramData | `3gCM6yDvKXP2srdCfqx7HzmhJtWkeJ4XbRvasb1dXxKt` |
| OFT store (= mint authority) | `HBEPzehatmg3LUcSBdbgSVEWPZx9aVNBsFitMtzWaGpG` |
| Mint «DAM (test)», 9 dp | `xtScfeU1EWstjmfNbtF1hgoSCboQGN1cq45X2himgVy` |
| Escrow | `B4aopummQfPriMhqavNjv6SSvYEoTBN61fnLw5X79t3L` |
| PeerConfig (→ 40245) | `2HvxUoDptWgM2kFmhQpGw1YhDu7gfKx9CCHdy7xRj8ZQ` |
| DAM de prueba (Base Sepolia, 18 dp, 1.000.000) | `0x67b0B6Dfb8B84067282B5B7Da8b5a76616158FcA` |
| DamOFTAdapter (Base Sepolia) | `0xc422Af34CC43165888A98aF15049174e6d10b1D2` |

Autoridades en testnet: upgrade authority del programa, admin del store, delegate y update authority
de la metadata = wallet N3 de devnet `4wWXFYtmono7r4JivreNbbQQzrXKjy4CkzeeyWg1Aghe`. Owner y delegate
del adapter = deployer N3 de Base Sepolia `0xEf1D1b2c4B98252Dcb052d13ad456b47F96aa04e`. Freeze
authority del mint: ninguna.

EIDs: Base Sepolia 40245, Solana devnet 40168 · Base 30184, Solana 30168.

## Ida y vuelta (2026-12-09)

| Paso | Origen | Destino |
|---|---|---|
| 10 DAM Base Sepolia → Solana devnet | [basescan](https://sepolia.basescan.org/tx/0x085cd79586e39c9eab3255b2d3c79b81e3dfb947122c9a123951a5b8b58be5e9) | [solscan](https://solscan.io/tx/AjceX6bkxiJpiFzU16YJ5ppZhLcLc2kcUwJCYyA3Fh9uthJ2UvLwWMduiFkhuMiZLZ5Lforn3Cb7LdZmY7x1FPa?cluster=devnet) |
| 4 DAM Solana devnet → Base Sepolia | [solscan](https://solscan.io/tx/2pSU9sjppzy1rpG51XuYkGBAbDXZB6Sdd7tWGLEHp2Ei429f5eDyY5C8XgsLSjeVxWC7r9aAR2s9YWcbe8TQ1aig?cluster=devnet) | [basescan](https://sepolia.basescan.org/tx/0x78e965f0bf3ffffc33acfced5b5121c572ee57eb1ffaa8159a61ddf25bdf41bb) |

LayerZero Scan: [ida](https://testnet.layerzeroscan.com/tx/0x085cd79586e39c9eab3255b2d3c79b81e3dfb947122c9a123951a5b8b58be5e9),
[vuelta](https://testnet.layerzeroscan.com/tx/2pSU9sjppzy1rpG51XuYkGBAbDXZB6Sdd7tWGLEHp2Ei429f5eDyY5C8XgsLSjeVxWC7r9aAR2s9YWcbe8TQ1aig).
Cada mensaje se entregó en unos 2 minutos. Estado final: el adapter tiene 6 DAM bloqueados y el
supply del mint en Solana es 6, así que el invariante se cumple.

Otras txs: deploy del programa
[`4atxM4r2…`](https://solscan.io/tx/4atxM4r23oQcBz1uWWWxn9xocuhNAgx6V8WBxPy1hU2fWG9cy8J1nnuGAkLSUyfNVWQM783J8jS9gn2sHpPN3bAL?cluster=devnet),
createToken [`25XjFk2G…`](https://solscan.io/tx/25XjFk2GkTsGuGvbfnAJHDigyzdvATQVmuaeNuiKMH2PTPnoAk6YtqB1bCPC9yhpRJRsXQFuW8y4MSVuC8nA9Aew?cluster=devnet),
initOft [`4vpZUfup…`](https://solscan.io/tx/4vpZUfup8mhEKApEMHzBVG9Ag5BoJDeWUuDrRsaBmb1jvHH1bjXHaypGELGDmMEuuuYNF7VJTfEbxwQJ3iPNwxxT?cluster=devnet),
setAuthority (mint → store) [`4z8fnyUm…`](https://solscan.io/tx/4z8fnyUmVmkuaii1z6aRhrUpH5fktc9W78NtMEGahnXqPWNLsFq4dVCPmKXEd5aftebaF1ea1rtKfyKz1GVzV5rh?cluster=devnet),
DamTest [`0x6ec0e8c0…`](https://sepolia.basescan.org/tx/0x6ec0e8c0e6cf04fcfc8d2f0c015d1a44bef5811bcc94be50500bccfe159c841b),
DamOFTAdapter [`0x54b76748…`](https://sepolia.basescan.org/tx/0x54b767483241272275a013fc0b7c348c02503082d1b99ba73dd010f57cfe4945),
approve [`0x01ed88a2…`](https://sepolia.basescan.org/tx/0x01ed88a25f2f5ad517dfd85c5093dcaa0ff3316dd658addcb23c4fafcf9a17fb).

## Hallazgo: devnet (y probablemente mainnet) exige SBPF v3

Devnet corre Agave 4.5 y activó **SIMD-0500** en la época 1224. Desde entonces el loader rechaza todo
binario que no sea **SBPF v3**: `Detected sbpf_version required by the executable which are not
enabled` → `invalid account data for instruction`. Se probaron y fueron rechazados v0 (platform-tools
v1.43, v1.48 y v1.52) y v1. El `solana-test-validator` 3.1 local sí los acepta, así que probar en
local no alcanza.

Lo que funciona:

1. **Compilar v3** con platform-tools **v1.58**, que es el primero que trae `core`/`std` para v3:
   `cargo-build-sbf --tools-version v1.58 --arch v3`. Con Rust 1.89.0 ya instalado no hace falta bajar
   el 1.84.1 que pide el ejemplo.
2. **Escribir el buffer con un CLI de Agave ≥ 4.4.** El CLI 3.1.x se niega a escribir un ELF v3:
   valida contra su propia lista de features, que no conoce la de v3, y `--skip-feature-verify` no
   ayuda porque ni siquiera parsea el header. Se usó el `solana` de Agave **4.4.2**, bajado suelto
   (`solana-release/bin/solana` del release de GitHub) sin tocar la instalación global.
3. **Simular antes de desplegar**: escribir el buffer, compararlo byte a byte con el `.so`
   (`program dump` + `cmp`) y simular el `DeployWithMaxDataLen` con `scripts/simulate-deploy.cjs`.
   Recién si la simulación pasa, se despliega. Así no se pierde rent en deploys fallidos: un buffer
   rechazado se cierra con `solana program close` y se recupera el SOL.

`solana cluster-version -um` también reporta 4.5 en mainnet, y hay reportes públicos de builds v3
desplegados en las dos redes. Aun así, **en mainnet se repite la simulación antes del deploy**: no
está verificado acá. Un programa v3 tiene otro perfil de cómputo; las txs de create, init-config,
wire y send pasaron sin problemas.

Otro ajuste: en devnet, `simulateTransaction` devuelve un `unitsConsumed` casi nulo y el límite de CU
que calcula el ejemplo queda corto (`exceeded CUs meter`). `tasks/solana/index.ts` usa ahora como
piso la estimación fija del ejemplo (`TransactionCuEstimates`).

## Comandos (testnet)

Todo desde `solana/oft-dam/`. Dependencias con pnpm 9 (`pnpm install --ignore-scripts`). pnpm ≥ 10
ignora los `overrides` del `package.json`.

```bash
# 0. Keypair del programa (gitignoreado) → program id
solana-keygen new -o target/deploy/oft-keypair.json --no-bip39-passphrase
export OFT_ID=$(solana-keygen pubkey target/deploy/oft-keypair.json)

# 1. Build SBPF v3 (sin docker; Anchor no hace falta para el .so)
cd programs/oft && OFT_ID=$OFT_ID RUSTUP_TOOLCHAIN=1.89.0 \
  cargo-build-sbf --tools-version v1.58 --arch v3 && cd -
#   → target/deploy/oft.so: e_machine 247, e_flags 3 (v3)

# 2. Buffer con CLI de Agave 4.4+, verificación, simulación y deploy
AGAVE=/ruta/a/solana-release/bin/solana          # Agave 4.4.2
solana-keygen new -o target/deploy/buffer-keypair.json --no-bip39-passphrase --force
$AGAVE program write-buffer target/deploy/oft.so --buffer target/deploy/buffer-keypair.json \
  -u devnet --with-compute-unit-price 50000       # TPU; con --use-rpc el RPC público da 429
BUF=$(solana-keygen pubkey target/deploy/buffer-keypair.json)
$AGAVE program dump $BUF /tmp/buf.so -u devnet && cmp /tmp/buf.so target/deploy/oft.so
node scripts/simulate-deploy.cjs target/deploy/oft-keypair.json $BUF $(stat -c%s target/deploy/oft.so)
$AGAVE program deploy --program-id target/deploy/oft-keypair.json --buffer target/deploy/buffer-keypair.json \
  -u devnet --with-compute-unit-price 50000

# 3. OFT store + mint nuevo de 9 dp (mint authority → store; sin freeze; sin premint)
yes | npx hardhat lz:oft:solana:create --eid 40168 --program-id $OFT_ID \
  --only-oft-store true --name "DAM (test)" --symbol DAM --ci
#   → deployments/solana-testnet/OFT.json

# 4. Base Sepolia: DAM de prueba + adapter (peer placeholder = 0; el real lo pone wire al final)
set -a; . /ruta/.env; set +a      # EVM_PRIVATE_KEY solo por entorno; hardhat.config la lee de process.env
npx hardhat deploy --network base-sepolia --tags DamOFTAdapter

# 5. Config de Solana para el EID remoto, y wire (dry-run primero: los peers tienen que salir últimos)
yes | npx hardhat lz:oft:solana:init-config --oapp-config layerzero.config.ts
yes | npx hardhat lz:oapp:wire --oapp-config layerzero.config.ts --dry-run
yes | npx hardhat lz:oapp:wire --oapp-config layerzero.config.ts --ci
yes | npx hardhat lz:oapp:wire --oapp-config layerzero.config.ts --dry-run   # tiene que dar 0 txs
yes | npx hardhat lz:oft:solana:debug --eid 40168 --dst-eids 40245

# 6. Ida y vuelta (el task de send no hace approve: aprobar el adapter antes, desde código con la llave por env)
yes | npx hardhat lz:oft:send --src-eid 40245 --dst-eid 40168 --amount 10 --to <wallet Solana>
yes | npx hardhat lz:oft:send --src-eid 40168 --dst-eid 40245 --amount 4  --to <address EVM>
```

En el primer `wire`, 1 de las 12 txs (las enforced options del lado Solana) no quedó aplicada aunque
el task informó «sent». El segundo dry-run la detectó y al reenviarla quedó bien. Por eso, **siempre
se hace un dry-run después del wire** y se repite hasta que dé 0 txs.

Config del pathway (`layerzero.config.ts`):
- **Confirmaciones:** 15 de Base → Solana y 32 de Solana → Base.
- **Enforced options hacia Solana:** `lzReceive` 200.000 CU + 2.039.280 lamports, que es el rent de
  la ATA del receptor.
- **Enforced options hacia Base:** 80.000 gas.

El constructor del adapter deja enforced options EVM (80k, msgType 1 y 2) para el EID que recibe.
Hacia Solana, wire pisa el msgType 1. El msgType 2 (send-and-call) queda con opciones EVM, que no
sirven en Solana. No se usa, pero que nadie lo use sin antes setearlo bien.

## Mainnet (lo firma Oscar)

Nada de esto se ejecutó. Orden: Solana primero, después el batch del Safe en Base, y los peers al
final de cada lado. Antes de empezar, conviene que la Safe tenga más firmantes (hoy es 1/1).

### Qué autoridades van al vault de Squads v4

Van al **vault** del multisig (PDA del índice 0 del programa `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf`),
**nunca a la cuenta del multisig**:

1. **Upgrade authority del programa OFT.**
2. **Admin (owner) del OFT store.**
3. **Delegate del OApp en el endpoint de Solana** (firma la config de librerías, DVN y executor).
4. **Update authority de la metadata del token** (Metaplex).

La **mint authority se queda en el OFT store**: es la que mintea al recibir y no se transfiere. No hay
freeze authority.

En Base no cambia nada: owner y delegate del adapter ya son la Safe `0x308E143a7829C9C52340b5E68AcBc0879628d28F`.

### 1. Programa (Solana mainnet)

```bash
solana-keygen new -o target/deploy/oft-keypair.json        # program id nuevo de mainnet; guardarlo fuera del repo
export OFT_ID=$(solana-keygen pubkey target/deploy/oft-keypair.json)
cd programs/oft && OFT_ID=$OFT_ID RUSTUP_TOOLCHAIN=1.89.0 cargo-build-sbf --tools-version v1.58 --arch v3 && cd -
$AGAVE program write-buffer target/deploy/oft.so --buffer target/deploy/buffer-keypair.json -um --with-compute-unit-price <µlamports>
$AGAVE program dump <BUF> /tmp/buf.so -um && cmp /tmp/buf.so target/deploy/oft.so
node scripts/simulate-deploy.cjs target/deploy/oft-keypair.json <BUF> $(stat -c%s target/deploy/oft.so) https://api.mainnet-beta.solana.com
#   solo si la simulación da null (sin error):
$AGAVE program deploy --program-id target/deploy/oft-keypair.json --buffer target/deploy/buffer-keypair.json -um --with-compute-unit-price <µlamports>
```

Costo: en devnet la ProgramData quedó en 1,26 SOL (rent reducido). En mainnet hay que presupuestar
hasta ~3,5 SOL si el rent no bajó, más ~0,05 SOL para el store y la config. Usar un RPC propio, no el
público.

### 2. OFT store con mint nuevo de 9 dp

```bash
yes | npx hardhat lz:oft:solana:create --eid 30168 --program-id $OFT_ID \
  --only-oft-store true --name DAM --symbol DAM --uri <metadata.json>
#   → deployments/solana-mainnet/OFT.json. Sin --amount: el supply en Solana nace solo de lo que se bloquea en Base.
yes | npx hardhat lz:oft:solana:init-config --oapp-config layerzero.mainnet.config.ts
```

### 3. Config del lado Solana (lo firma el deployer, todavía admin)

`layerzero.mainnet.config.ts` define el pathway contra el adapter de mainnet:
- confirmaciones: 10 de Base → Solana (igual que Base → Robinhood) y 32 de Solana → Base;
- DVN y enforced options iguales a testnet.

`WIRE_ONLY_EID` deja en wire solo las txs de Solana: las de Base van en el batch del Safe.

```bash
WIRE_ONLY_EID=30168 yes | npx hardhat lz:oapp:wire --oapp-config layerzero.mainnet.config.ts --dry-run
WIRE_ONLY_EID=30168 yes | npx hardhat lz:oapp:wire --oapp-config layerzero.mainnet.config.ts
#   librerías, ULN/executor, enforced options y, al final, el peer del store → adapter 0xcA13…29E2.
#   Repetir el dry-run hasta 0 txs.
```

La red `base-mainnet` de `hardhat.config.ts` no tiene cuentas: solo lee el estado del adapter.

### 4. Batch del Safe en Base (adapter existente `0xcA13152982520552912fa3D5b86aB145AcB229E2`)

Valores:
- endpoint Base `0x1a44076050125825900e736c501f859c50fE728c`;
- send lib `0xB5320B0B3a13cC860893E2Bd79FCd7e13484Dda2`;
- receive lib `0xc70AB6f32772f59fBfc23889Caf4Ba3376C84bAf`;
- executor `0x2CCA08ae69E0C44b18a57Ab2A87644234dAebaE4`;
- DVN LayerZero Labs `0x9e059a54699a285714207b43B055483E78FAac25`;
- EID Solana 30168 (`0x75d8`).

La Safe es el delegate, así que firma las llamadas al endpoint.

| # | to | Llamada |
|---|---|---|
| 1 | endpoint | `setSendLibrary(0xcA13…29E2, 30168, sendLib)` |
| 2 | endpoint | `setReceiveLibrary(0xcA13…29E2, 30168, receiveLib, 0)` |
| 3 | endpoint | `setConfig(0xcA13…29E2, sendLib, [(30168, 1, executor{10000, 0x2CCA…baE4}), (30168, 2, ULN{conf 10, DVN 0x9e05…ac25})])` |
| 4 | endpoint | `setConfig(0xcA13…29E2, receiveLib, [(30168, 2, ULN{conf 32, DVN 0x9e05…ac25})])` |
| 5 | adapter | `setEnforcedOptions([(30168, 1, 0x00030100210100000000000000000000000000030d40000000000000000000000000001f1df0)])` (200.000 CU + 2.039.280 lamports) |
| 6 | adapter | `setPeer(30168, <OFT store de mainnet en bytes32>)`, **el último** |

Calldata de 1 a 5, generada con `cast calldata` (no depende del store):

```
1 0x9535ff30000000000000000000000000ca13152982520552912fa3d5b86ab145acb229e200000000000000000000000000000000000000000000000000000000000075d8000000000000000000000000b5320b0b3a13cc860893e2bd79fcd7e13484dda2
2 0x6a14d715000000000000000000000000ca13152982520552912fa3d5b86ab145acb229e200000000000000000000000000000000000000000000000000000000000075d8000000000000000000000000c70ab6f32772f59fbfc23889caf4ba3376c84baf0000000000000000000000000000000000000000000000000000000000000000
3 0x6dbd9f90000000000000000000000000ca13152982520552912fa3d5b86ab145acb229e2000000000000000000000000b5320b0b3a13cc860893e2bd79fcd7e13484dda2000000000000000000000000000000000000000000000000000000000000006000000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000040000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000075d800000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000060000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000027100000000000000000000000002cca08ae69e0c44b18a57ab2a87644234daebae400000000000000000000000000000000000000000000000000000000000075d80000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000006000000000000000000000000000000000000000000000000000000000000001400000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000a00000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000c0000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000010000000000000000000000009e059a54699a285714207b43b055483e78faac250000000000000000000000000000000000000000000000000000000000000000
4 0x6dbd9f90000000000000000000000000ca13152982520552912fa3d5b86ab145acb229e2000000000000000000000000c70ab6f32772f59fbfc23889caf4ba3376c84baf00000000000000000000000000000000000000000000000000000000000000600000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000075d80000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000006000000000000000000000000000000000000000000000000000000000000001400000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000c0000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000010000000000000000000000009e059a54699a285714207b43b055483e78faac250000000000000000000000000000000000000000000000000000000000000000
5 0xb98bd07000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000075d800000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000060000000000000000000000000000000000000000000000000000000000000002600030100210100000000000000000000000000030d40000000000000000000000000001f1df00000000000000000000000000000000000000000000000000000
```

Para la 6, el store en hex de 32 bytes sale de
`node -e "console.log('0x'+Buffer.from(require('bs58').decode('<store>')).toString('hex'))"`, y la
llamada de `cast calldata "setPeer(uint32,bytes32)" 30168 <hex32>`. Antes de firmar, comparar con
`lz:oapp:wire --oapp-config layerzero.mainnet.config.ts --dry-run`, sin `WIRE_ONLY_EID`: las txs de
`BASE_V2_MAINNET` que lista tienen que coincidir con este batch.

### 5. Prueba chica y entrega de autoridades a Squads

1. Enviar un monto mínimo de ida y vuelta, igual que en testnet, y verificar que lo bloqueado en el
   adapter para Solana sea igual al supply del mint.
2. Pasar las autoridades. `<VAULT>` es el vault (índice 0), no el multisig:

   ```bash
   # admin + delegate del store (toma owner/delegate de layerzero.mainnet.config.ts)
   SQUADS_VAULT=<VAULT> yes | npx hardhat lz:ownable:transfer-ownership --oapp-config layerzero.mainnet.config.ts
   # update authority de la metadata
   yes | npx hardhat lz:oft:solana:set-update-authority --eid 30168 --mint <mint> --new-update-authority <VAULT>
   # upgrade authority del programa
   solana program set-upgrade-authority $OFT_ID --new-upgrade-authority <VAULT> --skip-new-upgrade-authority-signer-check -um
   ```

3. Verificar:
   - `lz:oft:solana:debug --eid 30168` tiene que mostrar «Admin is Squads V4 Vault: true» y
     «Delegate is Squads V4 Vault: true»;
   - `solana program show $OFT_ID -um` tiene que mostrar la authority = `<VAULT>`.

   Desde ahí, cualquier cambio de config en Solana se propone con `--multisig-key <cuenta del multisig>`.
