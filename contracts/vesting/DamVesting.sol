// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {VestingWallet} from "@openzeppelin/contracts/finance/VestingWallet.sol";
import {VestingWalletCliff} from "@openzeppelin/contracts/finance/VestingWalletCliff.sol";

/// @notice Lock of one $DAM allocation category (OpenZeppelin VestingWalletCliff, unmodified).
/// Linear release from `start` over `duration`, nothing before `start + cliff`. No admin, no
/// upgrade, no way to speed it up: the owner (beneficiary) can only change who receives, and
/// anyone can call release(token) to push what has vested to the beneficiary.
contract DamVesting is VestingWalletCliff {
    string public category;

    constructor(string memory category_, address beneficiary, uint64 start, uint64 duration, uint64 cliff)
        VestingWallet(beneficiary, start, duration)
        VestingWalletCliff(cliff)
    {
        category = category_;
    }

    /// @dev Disabled: with no owner, release() would send to address(0) and revert forever,
    /// freezing everything that has vested.
    function renounceOwnership() public pure override {
        revert("DamVesting: renounce disabled");
    }
}
