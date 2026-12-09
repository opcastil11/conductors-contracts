// Simula (no envía) el DeployWithMaxDataLen del loader upgradeable contra un buffer ya escrito.
// Sirve para saber si el cluster acepta el .so (p. ej. la versión SBPF) antes de gastar el deploy.
// Uso: node scripts/simulate-deploy.cjs <program-keypair.json> <buffer-pubkey> <max_data_len> [rpc]
// El pagador es ~/.config/solana/id.json (o SOLANA_KEYPAIR). Solo lee los keypairs; nada se envía.
const w3 = require('@solana/web3.js')
const fs = require('fs')
const kp = (f) => w3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(f))))
;(async () => {
    const [progFile, bufArg, maxLen, rpc = 'https://api.devnet.solana.com'] = process.argv.slice(2)
    const c = new w3.Connection(rpc, 'confirmed')
    const payer = kp(process.env.SOLANA_KEYPAIR || process.env.HOME + '/.config/solana/id.json')
    const prog = kp(progFile)
    const buf = new w3.PublicKey(bufArg)
    const L = new w3.PublicKey('BPFLoaderUpgradeab1e11111111111111111111111')
    const [pd] = w3.PublicKey.findProgramAddressSync([prog.publicKey.toBuffer()], L)
    const lam = await c.getMinimumBalanceForRentExemption(36)
    const data = Buffer.alloc(12)
    data.writeUInt32LE(2, 0) // DeployWithMaxDataLen
    data.writeBigUInt64LE(BigInt(maxLen), 4)
    const tx = new w3.Transaction().add(
        w3.ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
        w3.SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: prog.publicKey, lamports: lam, space: 36, programId: L }),
        new w3.TransactionInstruction({
            programId: L,
            data,
            keys: [
                { pubkey: payer.publicKey, isSigner: true, isWritable: true },
                { pubkey: pd, isSigner: false, isWritable: true },
                { pubkey: prog.publicKey, isSigner: false, isWritable: true },
                { pubkey: buf, isSigner: false, isWritable: true },
                { pubkey: w3.SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
                { pubkey: w3.SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
                { pubkey: w3.SystemProgram.programId, isSigner: false, isWritable: false },
                { pubkey: payer.publicKey, isSigner: true, isWritable: false },
            ],
        })
    )
    tx.feePayer = payer.publicKey
    tx.recentBlockhash = (await c.getLatestBlockhash()).blockhash
    tx.sign(payer, prog)
    const r = await c.simulateTransaction(tx)
    console.log(JSON.stringify(r.value.err), '\n' + (r.value.logs || []).join('\n'))
})()
