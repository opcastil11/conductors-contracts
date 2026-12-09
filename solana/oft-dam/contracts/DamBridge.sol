// SPDX-License-Identifier: MIT
pragma solidity ^0.8.22;

import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { OFT } from "@layerzerolabs/oft-evm/contracts/OFT.sol";
import { OFTAdapter } from "@layerzerolabs/oft-evm/contracts/OFTAdapter.sol";
import { OptionsBuilder } from "@layerzerolabs/oapp-evm/contracts/oapp/libs/OptionsBuilder.sol";
import { EnforcedOptionParam } from "@layerzerolabs/oapp-evm/contracts/oapp/interfaces/IOAppOptionsType3.sol";

/**
 * $DAM across chains over LayerZero, lock-and-mint with ONE canonical supply.
 *
 *   Base (home)   DamOFTAdapter locks the real DAM (contracts/DOBX.sol, fixed 1B, no mint).
 *   Other chain   DamOFT mints exactly what was locked and burns on the way back.
 *
 * So the total across chains never exceeds the 1B minted on Base. Both contracts are born
 * fully wired — the peer and the enforced gas option are set in the constructor — so the
 * owner/delegate can be the treasury Safe from block one and no setup tx is left to sign.
 * The peer address is predicted (CREATE from the deployer's nonce); if a deploy lands at a
 * different nonce, the Safe fixes it with setPeer.
 *
 * DVNs/executor: the endpoint defaults (LayerZero Labs DVN). The Safe, as delegate, can harden it.
 */
library DamBridgeLib {
    using OptionsBuilder for bytes;
    uint16 internal constant SEND = 1;
    uint16 internal constant SEND_AND_CALL = 2;
    uint128 internal constant LZ_RECEIVE_GAS = 80_000;

    function enforced(uint32 eid) internal pure returns (EnforcedOptionParam[] memory p) {
        bytes memory o = OptionsBuilder.newOptions().addExecutorLzReceiveOption(LZ_RECEIVE_GAS, 0);
        p = new EnforcedOptionParam[](2);
        p[0] = EnforcedOptionParam(eid, SEND, o);
        p[1] = EnforcedOptionParam(eid, SEND_AND_CALL, o);
    }

    function b32(address a) internal pure returns (bytes32) {
        return bytes32(uint256(uint160(a)));
    }
}

/// Base side: holds the locked DAM.
contract DamOFTAdapter is OFTAdapter {
    constructor(address dam, address endpoint, address owner_, uint32 peerEid, address peer)
        OFTAdapter(dam, endpoint, owner_)
        Ownable(owner_)
    {
        _setPeer(peerEid, DamBridgeLib.b32(peer));
        _setEnforcedOptions(DamBridgeLib.enforced(peerEid));
    }
}

/// Remote side: the bridged DAM (same name, symbol and 18 decimals; supply = what is locked on Base).
contract DamOFT is OFT {
    constructor(address endpoint, address owner_, uint32 peerEid, address peer)
        OFT("DAM", "DAM", endpoint, owner_)
        Ownable(owner_)
    {
        _setPeer(peerEid, DamBridgeLib.b32(peer));
        _setEnforcedOptions(DamBridgeLib.enforced(peerEid));
    }
}
