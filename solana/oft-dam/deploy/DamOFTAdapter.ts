import assert from 'assert'

import { type DeployFunction } from 'hardhat-deploy/types'

// SOLO TESTNET (base-sepolia). DamBridge.sol es copia exacta de ../../contracts/bridge/DamBridge.sol.
// El peer va en cero (placeholder): el real (OFT store de Solana) lo pone `lz:oapp:wire` al final.
const SOLANA_DEVNET_EID = 40168

const deploy: DeployFunction = async (hre) => {
    assert(hre.network.name === 'base-sepolia', 'solo base-sepolia')
    const { deploy } = hre.deployments
    const { deployer } = await hre.getNamedAccounts()
    const endpoint = await hre.deployments.get('EndpointV2')

    const dam = await deploy('DamTest', {
        from: deployer,
        args: [deployer, hre.ethers.utils.parseUnits('1000000', 18)],
        log: true,
    })
    await deploy('DamOFTAdapter', {
        from: deployer,
        args: [dam.address, endpoint.address, deployer, SOLANA_DEVNET_EID, hre.ethers.constants.AddressZero],
        log: true,
    })
}

deploy.tags = ['DamOFTAdapter']

export default deploy
