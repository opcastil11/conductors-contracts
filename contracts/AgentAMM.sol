// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/math/SafeCast.sol";

/**
 * @title AgentAMM
 * @notice Constant-product AMM (x*y=k) for one agent's shares against the quote token (DAM,
 *         18 dp). Post-graduation continuous market for Product A.
 *
 * Fees: the curve's own buy/sell fee carries on after graduation, to the same recipient (the
 * agent's {AgentFeeSplitter}). It is always charged in the quote token and leaves the pool in the
 * same transaction: a buy pays it out of `quoteIn`, a sell out of the quote it would receive. It
 * is the whole trading cost: nothing is retained for liquidity providers, so k only grows by
 * rounding.
 *
 * Security-hardened vs the initial draft (audit fixes):
 *  - **Explicit reserves** (not balanceOf): swaps/liquidity update `shareReserve`/`quoteReserve`
 *    by tracked deltas, so donating tokens to this contract can no longer move the price or
 *    enable a first-depositor inflation attack.
 *  - **Optimal addLiquidity**: only the matched pair is pulled (Uniswap-V2 style); no silent
 *    donation of the over-supplied side.
 *  - **Deadlines** on every state-changing op to bound MEV/held-tx execution.
 *  - MIN_LIQUIDITY permanently locked on first mint.
 *
 * The quote token MUST be a standard, non-fee-on-transfer, non-rebasing ERC20 (DAM). The
 * launchpad owner vets it; fee-on-transfer tokens would desync tracked reserves from balances.
 */
contract AgentAMM is ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable shareToken;
    IERC20 public immutable quoteToken;

    uint256 public shareReserve;
    uint256 public quoteReserve;
    uint256 public totalLiquidity;
    mapping(address => uint256) public liquidityBalance;

    uint256 public immutable buyFeeBps;
    uint256 public immutable sellFeeBps;
    address public immutable feeRecipient;

    uint256 private constant MIN_LIQUIDITY = 1000; // locked forever on first mint

    event LiquidityAdded(address indexed provider, uint256 shareAmount, uint256 quoteAmount, uint256 liquidity);
    event LiquidityRemoved(address indexed provider, uint256 shareAmount, uint256 quoteAmount, uint256 liquidity);
    event Swap(address indexed user, address tokenIn, uint256 amountIn, uint256 amountOut);
    /// @notice Trading fee of one swap, in the quote token. `Swap` amounts are what the user paid
    ///         and received, i.e. fee included on a buy and already deducted on a sell.
    event FeePaid(address indexed user, uint256 fee);

    // Time-weighted A per LP unit (1e18-scaled), accumulated with the state BEFORE each change, so
    // that a swap in this block contributes nothing until time passes. Read by the A→B crossing,
    // whose rate depends on how much A the curve's position holds. A per LP unit only moves with
    // swaps: adding or removing liquidity scales both sides.
    uint256 public aPerLpCumulative;
    uint64 public lastAccrual;

    // Ring of accumulator observations, at most one per OBS_SPACING, so the accumulator's value at
    // any second of the last ~2 hours can be reconstructed (exactly, except within OBS_SPACING
    // after an observation). Written by trades themselves — no keeper, no dependence on converts.
    struct Observation { uint64 t; uint192 cum; uint256 spotBefore; }
    uint256 public constant OBS_N = 128;
    uint64 public constant OBS_SPACING = 60;
    Observation[128] public observations;
    uint256 public obsIndex;
    uint256 public obsCount;

    modifier ensure(uint256 deadline) {
        require(block.timestamp <= deadline, "expired");
        _;
    }

    modifier snapshot() {
        uint256 spot = aPerLpSpot();
        uint256 dt = block.timestamp - lastAccrual;
        if (dt > 0) {
            aPerLpCumulative += spot * dt;
            lastAccrual = uint64(block.timestamp);
        }
        if (obsCount == 0 || block.timestamp - observations[obsIndex].t >= OBS_SPACING) {
            uint256 i = obsCount == 0 ? 0 : (obsIndex + 1) % OBS_N;
            observations[i] = Observation(uint64(block.timestamp), SafeCast.toUint192(aPerLpCumulative), spot);
            obsIndex = i;
            if (obsCount < OBS_N) obsCount++;
        }
        _;
    }

    constructor(
        address _shareToken,
        address _quoteToken,
        uint256 _buyFeeBps,
        uint256 _sellFeeBps,
        address _feeRecipient
    ) {
        require(_shareToken != address(0) && _quoteToken != address(0), "zero addr");
        require(_shareToken != _quoteToken, "same token");
        require(_feeRecipient != address(0) && _feeRecipient != address(this), "bad recipient");
        require(_buyFeeBps <= 1000 && _sellFeeBps <= 1000, "fee too high"); // same cap as the curve
        shareToken = IERC20(_shareToken);
        quoteToken = IERC20(_quoteToken);
        buyFeeBps = _buyFeeBps;
        sellFeeBps = _sellFeeBps;
        feeRecipient = _feeRecipient;
    }

    // ─── Liquidity ────────────────────────────────────────────────────────────

    /**
     * @notice Add liquidity. Approve both tokens. `*Desired` are maximums; the contract pulls
     *         only the matched pair. `*Min` guard the ratio against front-running.
     */
    function addLiquidity(
        uint256 shareDesired,
        uint256 quoteDesired,
        uint256 shareMin,
        uint256 quoteMin,
        uint256 deadline
    ) external ensure(deadline) nonReentrant snapshot returns (uint256 liquidity, uint256 shareUsed, uint256 quoteUsed) {
        require(shareDesired > 0 && quoteDesired > 0, "amounts>0");

        if (totalLiquidity == 0) {
            (shareUsed, quoteUsed) = (shareDesired, quoteDesired);
            liquidity = _sqrt(shareUsed * quoteUsed);
            require(liquidity > MIN_LIQUIDITY, "insufficient initial");
            liquidity -= MIN_LIQUIDITY;
            totalLiquidity += MIN_LIQUIDITY; // permanent lock
        } else {
            uint256 quoteOptimal = (shareDesired * quoteReserve) / shareReserve;
            if (quoteOptimal <= quoteDesired) {
                require(quoteOptimal >= quoteMin, "quote slippage");
                (shareUsed, quoteUsed) = (shareDesired, quoteOptimal);
            } else {
                uint256 shareOptimal = (quoteDesired * shareReserve) / quoteReserve;
                require(shareOptimal <= shareDesired && shareOptimal >= shareMin, "share slippage");
                (shareUsed, quoteUsed) = (shareOptimal, quoteDesired);
            }
            uint256 lShare = (shareUsed * totalLiquidity) / shareReserve;
            uint256 lQuote = (quoteUsed * totalLiquidity) / quoteReserve;
            liquidity = lShare < lQuote ? lShare : lQuote;
        }
        require(liquidity > 0, "no liquidity minted");

        shareToken.safeTransferFrom(msg.sender, address(this), shareUsed);
        quoteToken.safeTransferFrom(msg.sender, address(this), quoteUsed);

        shareReserve += shareUsed;
        quoteReserve += quoteUsed;
        liquidityBalance[msg.sender] += liquidity;
        totalLiquidity += liquidity;

        emit LiquidityAdded(msg.sender, shareUsed, quoteUsed, liquidity);
    }

    /// @notice Remove liquidity proportionally.
    function removeLiquidity(uint256 liquidity, uint256 shareMin, uint256 quoteMin, uint256 deadline)
        external
        ensure(deadline)
        nonReentrant
        snapshot
        returns (uint256 shareAmount, uint256 quoteAmount)
    {
        require(liquidity > 0 && liquidityBalance[msg.sender] >= liquidity, "bad liquidity");

        shareAmount = (liquidity * shareReserve) / totalLiquidity;
        quoteAmount = (liquidity * quoteReserve) / totalLiquidity;
        require(shareAmount >= shareMin && quoteAmount >= quoteMin, "slippage");
        require(shareAmount > 0 && quoteAmount > 0, "insufficient reserves");

        liquidityBalance[msg.sender] -= liquidity;
        totalLiquidity -= liquidity;
        shareReserve -= shareAmount;
        quoteReserve -= quoteAmount;

        shareToken.safeTransfer(msg.sender, shareAmount);
        quoteToken.safeTransfer(msg.sender, quoteAmount);

        emit LiquidityRemoved(msg.sender, shareAmount, quoteAmount, liquidity);
    }

    // ─── Swaps ────────────────────────────────────────────────────────────────

    function swapShareForQuote(uint256 shareIn, uint256 minQuoteOut, uint256 deadline)
        external
        ensure(deadline)
        nonReentrant
        snapshot
        returns (uint256 quoteOut)
    {
        require(shareIn > 0, "in>0");
        uint256 fee;
        (quoteOut, fee) = _sellQuote(shareIn);
        require(quoteOut >= minQuoteOut && quoteOut > 0, "slippage");

        shareToken.safeTransferFrom(msg.sender, address(this), shareIn);
        shareReserve += shareIn;
        quoteReserve -= quoteOut + fee;
        quoteToken.safeTransfer(msg.sender, quoteOut);
        _payFee(fee);

        emit Swap(msg.sender, address(shareToken), shareIn, quoteOut);
    }

    function swapQuoteForShare(uint256 quoteIn, uint256 minShareOut, uint256 deadline)
        external
        ensure(deadline)
        nonReentrant
        snapshot
        returns (uint256 shareOut)
    {
        require(quoteIn > 0, "in>0");
        uint256 fee;
        (shareOut, fee) = _buyQuote(quoteIn);
        require(shareOut >= minShareOut && shareOut > 0, "slippage");

        quoteToken.safeTransferFrom(msg.sender, address(this), quoteIn);
        quoteReserve += quoteIn - fee;
        shareReserve -= shareOut;
        shareToken.safeTransfer(msg.sender, shareOut);
        _payFee(fee);

        emit Swap(msg.sender, address(quoteToken), quoteIn, shareOut);
    }

    // ─── Views ────────────────────────────────────────────────────────────────

    /// @notice A per LP unit right now (1e18-scaled).
    function aPerLpSpot() public view returns (uint256) {
        return totalLiquidity == 0 ? 0 : (shareReserve * 1e18) / totalLiquidity;
    }

    /// @notice The time-weighted accumulator brought up to this second.
    function aPerLpCumulativeNow() public view returns (uint256) {
        return aPerLpCumulative + aPerLpSpot() * (block.timestamp - lastAccrual);
    }

    /// @notice The accumulator's value at past time `t` (reverts if older than the ring holds).
    function cumulativeAt(uint256 t) public view returns (uint256 cum) {
        (cum, ) = _cumulativeAt(t);
    }

    /// @dev The accumulator at the latest instant ≤ t whose value is known exactly, and that instant.
    function _cumulativeAt(uint256 t) internal view returns (uint256, uint256) {
        require(t <= block.timestamp, "future");
        // No trade since t: the spot held over (t, now].
        if (lastAccrual <= t) return (aPerLpCumulativeNow() - aPerLpSpot() * (block.timestamp - t), t);
        require(obsCount > 0, "no history");
        Observation memory last = observations[obsIndex];
        // Trades after t but no newer observation ⇒ t is within OBS_SPACING after `last`.
        if (last.t <= t) return (last.cum, last.t);
        uint256 oldest = obsCount < OBS_N ? 0 : (obsIndex + 1) % OBS_N;
        require(observations[oldest].t <= t, "twap warming");
        // Largest logical j with observation.t ≤ t (the last one is known to be > t).
        uint256 lo = 0;
        uint256 hi = obsCount - 1;
        while (lo + 1 < hi) {
            uint256 mid = (lo + hi) / 2;
            if (observations[(oldest + mid) % OBS_N].t <= t) lo = mid; else hi = mid;
        }
        Observation memory a = observations[(oldest + lo) % OBS_N];
        Observation memory b = observations[(oldest + lo + 1) % OBS_N];
        // Between a.t + OBS_SPACING and b.t nothing traded (it would have been observed), so the
        // spot over that stretch is b.spotBefore. Inside the spacing, `a` is the closest exact value.
        if (t >= a.t + OBS_SPACING) return (b.cum - b.spotBefore * (b.t - t), t);
        return (a.cum, a.t);
    }

    /// @notice Time-weighted A per LP unit over the last `window` seconds.
    function twapAPerLp(uint256 window) external view returns (uint256) {
        require(window > 0, "window");
        // Divide by the time actually covered: when the window's start falls just after an
        // observation, the average runs from that observation (≤ OBS_SPACING longer), unbiased.
        (uint256 cum, uint256 from) = _cumulativeAt(block.timestamp - window);
        return (aPerLpCumulativeNow() - cum) / (block.timestamp - from);
    }

    /// @notice Quote received for selling `shareIn`, fee already deducted.
    function quoteForShare(uint256 shareIn) external view returns (uint256 quoteOut) {
        (quoteOut, ) = _sellQuote(shareIn);
    }

    /// @notice Shares received for spending `quoteIn`, fee included in `quoteIn`.
    function shareForQuote(uint256 quoteIn) external view returns (uint256 shareOut) {
        (shareOut, ) = _buyQuote(quoteIn);
    }

    // ─── Internal ─────────────────────────────────────────────────────────────

    function _buyQuote(uint256 quoteIn) internal view returns (uint256 shareOut, uint256 fee) {
        fee = (quoteIn * buyFeeBps) / 10_000;
        shareOut = _getAmountOut(quoteIn - fee, quoteReserve, shareReserve);
    }

    function _sellQuote(uint256 shareIn) internal view returns (uint256 quoteOut, uint256 fee) {
        uint256 gross = _getAmountOut(shareIn, shareReserve, quoteReserve);
        fee = (gross * sellFeeBps) / 10_000;
        quoteOut = gross - fee;
    }

    function _payFee(uint256 fee) internal {
        if (fee == 0) return;
        quoteToken.safeTransfer(feeRecipient, fee);
        emit FeePaid(msg.sender, fee);
    }

    /// @dev Fee-free x*y=k, rounded down so that k never decreases.
    function _getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) internal pure returns (uint256) {
        require(reserveIn > 0 && reserveOut > 0, "no liquidity");
        return (amountIn * reserveOut) / (reserveIn + amountIn);
    }

    function _sqrt(uint256 x) internal pure returns (uint256 y) {
        if (x == 0) return 0;
        uint256 z = (x + 1) / 2;
        y = x;
        while (z < y) {
            y = z;
            z = (x / z + z) / 2;
        }
    }
}
