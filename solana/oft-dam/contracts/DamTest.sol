// SPDX-License-Identifier: MIT
pragma solidity ^0.8.22;

import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// SOLO TESTNET. $DAM de prueba (18 dp, supply fijo) para ensayar el pathway Base Sepolia <-> Solana devnet.
contract DamTest is ERC20 {
    constructor(address to, uint256 supply) ERC20("DAM (test)", "DAM") {
        _mint(to, supply);
    }
}
