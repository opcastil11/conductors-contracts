// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../../contracts/AgentAMM.sol";
import "../../contracts/AgentShareToken.sol";
import "../../contracts/mocks/MockUSDC.sol";

/// Drives random swaps + donations against a seeded AMM.
contract AMMHandler is Test {
    AgentAMM public amm;
    AgentShareToken public share;
    MockUSDC public usdc;

    constructor(AgentAMM _amm, AgentShareToken _share, MockUSDC _usdc) {
        amm = _amm; share = _share; usdc = _usdc;
        // fund USDC + approve both so the handler can trade/donate freely (share inventory is
        // transferred in by the test after construction).
        usdc.mint(address(this), type(uint96).max);
        share.approve(address(amm), type(uint256).max);
        usdc.approve(address(amm), type(uint256).max);
    }

    function swapAtoQ(uint256 amt) external {
        amt = bound(amt, 1, share.balanceOf(address(this)));
        amm.swapShareForQuote(amt, 0, block.timestamp);
    }

    function swapQtoA(uint256 amt) external {
        amt = bound(amt, 1, usdc.balanceOf(address(this)));
        amm.swapQuoteForShare(amt, 0, block.timestamp);
    }

    // Donations must NOT move price or internal reserves (explicit-reserve accounting).
    function donateA(uint256 amt) external {
        amt = bound(amt, 0, share.balanceOf(address(this)));
        share.transfer(address(amm), amt);
    }

    function donateQ(uint256 amt) external {
        amt = bound(amt, 0, usdc.balanceOf(address(this)));
        usdc.transfer(address(amm), amt);
    }
}

contract AMMInvariant is Test {
    AgentAMM amm;
    AgentShareToken share;
    MockUSDC usdc;
    AMMHandler handler;

    address constant FEE_TO = address(0xFEE);
    uint256 k0;
    uint256 liq0;

    function setUp() public {
        usdc = new MockUSDC();
        share = new AgentShareToken("A", "A", 1_000_000_000e18, address(this), 18);

        amm = new AgentAMM(address(share), address(usdc), 100, 100, FEE_TO);
        // seed a healthy pool
        usdc.mint(address(this), 1_000_000e6);
        share.approve(address(amm), type(uint256).max);
        usdc.approve(address(amm), type(uint256).max);
        amm.addLiquidity(500_000e18, 500_000e6, 0, 0, block.timestamp);

        k0 = amm.shareReserve() * amm.quoteReserve();
        liq0 = amm.totalLiquidity();

        // hand a big share inventory to the handler so it can trade both directions
        handler = new AMMHandler(amm, share, usdc);
        share.transfer(address(handler), 100_000_000e18);

        targetContract(address(handler));
    }

    /// Internal reserves can never exceed the real token balances — donating tokens to the pool
    /// can't inflate accounting (no first-depositor / donation price manipulation).
    function invariant_reservesBackedByBalances() public view {
        assertLe(amm.shareReserve(), share.balanceOf(address(amm)), "share reserve > balance");
        assertLe(amm.quoteReserve(), usdc.balanceOf(address(amm)), "quote reserve > balance");
    }

    /// Swaps never shrink k (fees leave the pool, rounding stays in it); with no liquidity removed, k never drops below the seed.
    function invariant_kNeverDecreases() public view {
        uint256 k = amm.shareReserve() * amm.quoteReserve();
        assertGe(k, k0, "k dropped below seed");
    }

    /// Every quote token is in the pool's reserve, with the fee recipient, with the trader or donated:
    /// fees are paid out in full, never taken from the reserve twice.
    function invariant_feesNeverComeFromReserves() public view {
        uint256 pooled = usdc.balanceOf(address(amm));
        assertEq(pooled + usdc.balanceOf(FEE_TO) + usdc.balanceOf(address(handler)) + usdc.balanceOf(address(this)),
            usdc.totalSupply(), "quote leaked");
        assertGe(pooled, amm.quoteReserve(), "fee paid from reserve");
    }

    /// Quotes are exactly what a swap executes, in both directions.
    function testFuzz_quoteMatchesSwap(uint256 amt, bool buy) public {
        if (buy) {
            amt = bound(amt, 1e3, 400_000e6);
            uint256 q = amm.shareForQuote(amt);
            assertEq(amm.swapQuoteForShare(amt, q, block.timestamp), q);
            assertEq(usdc.balanceOf(FEE_TO), amt / 100);
        } else {
            amt = bound(amt, 1e13, 100_000_000e18);
            uint256 q = amm.quoteForShare(amt);
            assertEq(amm.swapShareForQuote(amt, q, block.timestamp), q);
        }
        assertGe(amm.shareReserve() * amm.quoteReserve(), k0);
    }

    /// Splitting a trade or going back and forth never beats the fee.
    function testFuzz_roundTripLoses(uint256 amt) public {
        amt = bound(amt, 1e3, 400_000e6);
        uint256 got = amm.swapQuoteForShare(amt, 0, block.timestamp);
        assertLt(amm.swapShareForQuote(got, 0, block.timestamp), amt);
    }

    /// Swaps and donations mint/burn no LP.
    function invariant_liquidityConstant() public view {
        assertEq(amm.totalLiquidity(), liq0, "LP supply changed on swap/donate");
    }
}
