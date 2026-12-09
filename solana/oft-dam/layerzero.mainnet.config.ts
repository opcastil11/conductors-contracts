// MAINNET (lo firma Oscar). Base ⇄ Solana para el $DAM real. Nada de esto se ejecutó.
// - Base: el DamOFTAdapter que ya existe (owner y delegate = Safe 0x308E…d28F). Sus txs NO las
//   manda wire: van en el batch del Safe de docs/OFT-SOLANA.md.
// - Solana: el OFT store que cree `lz:oft:solana:create --eid 30168` (deployments/solana-mainnet/OFT.json).
// Uso: WIRE_ONLY_EID=30168 npx hardhat lz:oapp:wire --oapp-config layerzero.mainnet.config.ts
import { EndpointId } from '@layerzerolabs/lz-definitions'
import { ExecutorOptionType } from '@layerzerolabs/lz-v2-utilities'
import { generateConnectionsConfig } from '@layerzerolabs/metadata-tools'
import { OAppEnforcedOption, OmniPointHardhat } from '@layerzerolabs/toolbox-hardhat'

import { getOftStoreAddress } from './tasks/solana'

// Squads v4: el VAULT (índice 0) del multisig, nunca la cuenta del multisig. Completar antes de usar.
const SQUADS_VAULT = process.env.SQUADS_VAULT ?? ''

const baseContract: OmniPointHardhat = {
    eid: EndpointId.BASE_V2_MAINNET,
    address: '0xcA13152982520552912fa3D5b86aB145AcB229E2', // DamOFTAdapter mainnet
}

const solanaContract: OmniPointHardhat = {
    eid: EndpointId.SOLANA_V2_MAINNET,
    address: getOftStoreAddress(EndpointId.SOLANA_V2_MAINNET),
}

const EVM_ENFORCED_OPTIONS: OAppEnforcedOption[] = [
    { msgType: 1, optionType: ExecutorOptionType.LZ_RECEIVE, gas: 80000, value: 0 },
]
const SOLANA_ENFORCED_OPTIONS: OAppEnforcedOption[] = [
    { msgType: 1, optionType: ExecutorOptionType.LZ_RECEIVE, gas: 200000, value: 2039280 },
]

export default async function () {
    const connections = await generateConnectionsConfig([
        [
            baseContract,
            solanaContract,
            [['LayerZero Labs'], []],
            [10, 32], // Base→Solana 10 (como Base→Robinhood), Solana→Base 32
            [SOLANA_ENFORCED_OPTIONS, EVM_ENFORCED_OPTIONS],
        ],
    ])
    return {
        contracts: [
            { contract: baseContract },
            {
                contract: solanaContract,
                // Lo aplica `lz:ownable:transfer-ownership` (paso final), no antes.
                config: SQUADS_VAULT ? { owner: SQUADS_VAULT, delegate: SQUADS_VAULT } : undefined,
            },
        ],
        connections,
    }
}
