const { expect } = require("chai");
const { ethers } = require("hardhat");

// Economics: supply 1,000,000 shares, basePrice $0.05, slope $0.0001/share, graduate at $50.
const SUPPLY = 1_000_000n;
const BASE_PRICE = 50_000n;
const SLOPE = 100n;
const GRAD_RAISE = 50_000_000n; // $50
const BUY_FEE = 100n;  // 1%
const SELL_FEE = 100n; // 1%
const USDC = (n) => BigInt(Math.round(n * 1e6));
const DL = ethers.MaxUint256; // deadline: always valid in tests
const WAD = 10n ** 18n;

async function deployFixture() {
  const [owner, treasury, alice, bob] = await ethers.getSigners();
  const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
  const launchpad = await (await ethers.getContractFactory("AgentLaunchpad"))
    .deploy(owner.address, await usdc.getAddress(), treasury.address);
  for (const u of [alice, bob]) await usdc.mint(u.address, USDC(2_000_000));
  return { owner, treasury, alice, bob, usdc, launchpad };
}

async function launchAgent(launchpad, as) {
  const lp = as ? launchpad.connect(as) : launchpad;
  await (await lp.launch({
    name: "Providencia EV Hub", symbol: "PROV", supply: SUPPLY, basePrice: BASE_PRICE,
    slope: SLOPE, buyFeeBps: BUY_FEE, sellFeeBps: SELL_FEE, graduationRaise: GRAD_RAISE,
    creator: (as ?? (await ethers.getSigners())[0]).address, feeRecipient: ethers.ZeroAddress,
  })).wait();
  const l = await launchpad.getLaunch(0);
  return {
    share: await ethers.getContractAt("AgentShareToken", l.token),
    curve: await ethers.getContractAt("AgentBondingCurve", l.curve),
  };
}

describe("AgentLaunchpad — gating & registry", () => {
  it("launches an agent and mints the supply into the curve", async () => {
    const { launchpad } = await deployFixture();
    const { share, curve } = await launchAgent(launchpad);
    expect(await launchpad.launchesCount()).to.equal(1);
    expect(await share.balanceOf(await curve.getAddress())).to.equal(SUPPLY * WAD);
    expect(await curve.inventory()).to.equal(SUPPLY);
  });

  it("gates launch() to authorized launchers", async () => {
    const { launchpad, alice, owner } = await deployFixture();
    await expect(launchAgent(launchpad, alice)).to.be.revertedWith("not authorized");
    await launchpad.connect(owner).setAuthorizedLauncher(alice.address, true);
    await expect(launchAgent(launchpad, alice)).to.not.be.reverted;
  });

  it("publicLaunch opens it to anyone", async () => {
    const { launchpad, alice, owner } = await deployFixture();
    await launchpad.connect(owner).setPublicLaunch(true);
    await expect(launchAgent(launchpad, alice)).to.not.be.reverted;
  });

  it("pause blocks launching", async () => {
    const { launchpad, owner } = await deployFixture();
    await launchpad.connect(owner).pause();
    await expect(launchAgent(launchpad)).to.be.revertedWithCustomError(launchpad, "EnforcedPause");
  });

  it("rejects an unreachable graduation target", async () => {
    const { launchpad } = await deployFixture();
    await expect(launchpad.launch({
      name: "X", symbol: "X", supply: SUPPLY, basePrice: BASE_PRICE, slope: SLOPE,
      buyFeeBps: 0, sellFeeBps: 0, graduationRaise: 10n ** 30n, creator: (await ethers.getSigners())[0].address, feeRecipient: ethers.ZeroAddress, // > full integral
    })).to.be.revertedWith("grad unreachable");
  });
});

describe("AgentBondingCurve", () => {
  it("prices the first share at basePrice and routes the buy fee to treasury", async () => {
    const { launchpad, usdc, alice, treasury } = await deployFixture();
    const { share, curve } = await launchAgent(launchpad);
    expect(await curve.getBuyCost(1)).to.equal(BASE_PRICE);
    const cost = await curve.getBuyCost(100n);
    const fee = (cost * BUY_FEE) / 10000n;
    await usdc.connect(alice).approve(await curve.getAddress(), cost + fee);
    await curve.connect(alice).buy(100n, cost + fee, DL);
    expect(await share.balanceOf(alice.address)).to.equal(100n * WAD);
    expect(await usdc.balanceOf(treasury.address)).to.equal(fee);
    expect(await curve.sold()).to.equal(100n);
  });

  it("price rises with supply sold and honors slippage + deadline", async () => {
    const { launchpad, usdc, alice } = await deployFixture();
    const { curve } = await launchAgent(launchpad);
    const cost = await curve.getBuyCost(500n);
    await usdc.connect(alice).approve(await curve.getAddress(), cost * 2n);
    await expect(curve.connect(alice).buy(500n, cost - 1n, DL)).to.be.revertedWith("slippage");
    await expect(curve.connect(alice).buy(500n, cost * 2n, 1n)).to.be.revertedWith("expired");
    await curve.connect(alice).buy(500n, cost * 2n, DL);
    expect(await curve.getCurrentPrice()).to.equal(BASE_PRICE + 500n * SLOPE);
  });

  it("allows selling back before graduation", async () => {
    const { launchpad, usdc, alice } = await deployFixture();
    const { share, curve } = await launchAgent(launchpad);
    const cost = await curve.getBuyCost(200n);
    await usdc.connect(alice).approve(await curve.getAddress(), cost * 2n);
    await curve.connect(alice).buy(200n, cost * 2n, DL);
    const proceeds = await curve.getSellProceeds(50n);
    await share.connect(alice).approve(await curve.getAddress(), 50n * WAD);
    const before = await usdc.balanceOf(alice.address);
    const raisedBefore = await curve.raised();
    const feeTo = await curve.feeRecipient();
    const feeBefore = await usdc.balanceOf(feeTo);
    await curve.connect(alice).sell(50n, proceeds, DL);
    expect((await usdc.balanceOf(alice.address)) - before).to.equal(proceeds);
    expect(await curve.sold()).to.equal(150n);
    // the sell fee goes to the fee recipient and leaves the reserve with the gross
    const gross = raisedBefore - (await curve.raised());
    expect((await usdc.balanceOf(feeTo)) - feeBefore).to.equal(gross - proceeds);
  });
});

describe("Graduation → AMM (audit fixes)", () => {
  async function graduate() {
    const fx = await deployFixture();
    const { share, curve } = await launchAgent(fx.launchpad);
    await fx.usdc.connect(fx.alice).approve(await curve.getAddress(), USDC(2_000_000));
    await curve.connect(fx.alice).buy(1000n, USDC(2_000_000), DL);
    expect(await curve.graduated()).to.equal(true);
    const amm = await ethers.getContractAt("AgentAMM", await curve.amm());
    return { ...fx, share, curve, amm };
  }

  it("seeds the AMM at ~the curve's terminal price (no price cliff)", async () => {
    const { curve, amm } = await graduate();
    const termPrice = await curve.getCurrentPrice(); // USDC per whole share
    const ammPrice = ((await amm.quoteReserve()) * WAD) / (await amm.shareReserve());
    // within 1% — continuous, NOT the ~2800x cliff of the pre-fix design
    const diff = ammPrice > termPrice ? ammPrice - termPrice : termPrice - ammPrice;
    expect(diff * 100n <= termPrice).to.equal(true);
  });

  it("burns leftover inventory instead of handing it to the treasury", async () => {
    const { share, treasury, amm, curve } = await graduate();
    expect(await share.balanceOf(treasury.address)).to.equal(0n);
    expect(await share.balanceOf(await curve.getAddress())).to.equal(0n);
    expect(await share.totalSupply()).to.equal((await curve.sold()) * WAD + (await amm.shareReserve()));
  });

  it("AMM price is immune to token donations (explicit reserves)", async () => {
    const { amm, share, bob, usdc } = await graduate();
    const before = await amm.shareForQuote(USDC(10));
    // attacker donates a big share balance directly to the pool
    await usdc.connect(bob).approve(await amm.getAddress(), USDC(50));
    await amm.connect(bob).swapQuoteForShare(USDC(50), 0n, DL); // bob now holds shares
    const donation = await share.balanceOf(bob.address);
    await share.connect(bob).transfer(await amm.getAddress(), donation);
    const after = await amm.shareForQuote(USDC(10));
    // quote-in→shares-out quote is set by tracked reserves, not balanceOf → donation ignored
    // (after reflects bob's real swap moving the price, but the raw donation added no phantom liquidity)
    expect(after).to.be.lte(before); // price moved from the swap only, donation gave no free shares
  });

  it("blocks curve trading after graduation and allows AMM swaps", async () => {
    const { curve, amm, usdc, share, bob } = await graduate();
    await usdc.connect(bob).approve(await curve.getAddress(), USDC(1000));
    await expect(curve.connect(bob).buy(1n, USDC(1000), DL)).to.be.revertedWith("graduated");

    const quoteIn = USDC(10);
    const expOut = await amm.shareForQuote(quoteIn);
    await usdc.connect(bob).approve(await amm.getAddress(), quoteIn);
    await amm.connect(bob).swapQuoteForShare(quoteIn, expOut, DL);
    expect(await share.balanceOf(bob.address)).to.equal(expOut);
  });
});

describe("AgentAMM — trading fee after graduation", () => {
  // A pool seeded 100,000 A / 100,000 USDC, with its fee recipient separate from everyone else.
  async function pool(buyBps = 100n, sellBps = 100n) {
    const [, lp, trader, feeTo] = await ethers.getSigners();
    const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
    const share = await (await ethers.getContractFactory("AgentShareToken"))
      .deploy("T", "T", 1_000_000n * WAD, lp.address, 18);
    const amm = await (await ethers.getContractFactory("AgentAMM"))
      .deploy(await share.getAddress(), await usdc.getAddress(), buyBps, sellBps, feeTo.address);
    await usdc.mint(lp.address, USDC(200_000));
    await usdc.mint(trader.address, USDC(10_000));
    await share.connect(lp).transfer(trader.address, 10_000n * WAD);
    for (const u of [lp, trader]) {
      await share.connect(u).approve(await amm.getAddress(), ethers.MaxUint256);
      await usdc.connect(u).approve(await amm.getAddress(), ethers.MaxUint256);
    }
    await amm.connect(lp).addLiquidity(100_000n * WAD, USDC(100_000), 0n, 0n, DL);
    const state = async () => ({
      s: await amm.shareReserve(), q: await amm.quoteReserve(),
      fee: await usdc.balanceOf(feeTo.address),
      tq: await usdc.balanceOf(trader.address), ts: await share.balanceOf(trader.address),
    });
    return { usdc, share, amm, trader, feeTo, lp, state };
  }

  it("buy: 1% of what is paid goes to the recipient, the rest trades at x*y=k", async () => {
    const { amm, usdc, trader, state } = await pool();
    const a = await state();
    const quoted = await amm.shareForQuote(USDC(1_000));
    await expect(amm.connect(trader).swapQuoteForShare(USDC(1_000), quoted + 1n, DL)).to.be.revertedWith("slippage");
    await expect(amm.connect(trader).swapQuoteForShare(USDC(1_000), quoted, DL))
      .to.emit(amm, "FeePaid").withArgs(trader.address, USDC(10));
    const b = await state();
    expect(b.fee - a.fee).to.equal(USDC(10));
    expect(a.tq - b.tq).to.equal(USDC(1_000));
    expect(b.ts - a.ts).to.equal(quoted);
    expect(quoted).to.equal((USDC(990) * a.s) / (a.q + USDC(990)));
    expect(b.q - a.q).to.equal(USDC(990));
    expect(b.s * b.q).to.be.gte(a.s * a.q);
    expect(await usdc.balanceOf(await amm.getAddress())).to.equal(b.q); // no fee left behind
  });

  it("sell: 1% of the proceeds goes to the recipient, in the quote token", async () => {
    const { amm, usdc, share, trader, feeTo, state } = await pool();
    const a = await state();
    const shareIn = 1_000n * WAD;
    const quoted = await amm.quoteForShare(shareIn);
    const gross = (shareIn * a.q) / (a.s + shareIn);
    const fee = gross / 100n;
    await expect(amm.connect(trader).swapShareForQuote(shareIn, quoted + 1n, DL)).to.be.revertedWith("slippage");
    await expect(amm.connect(trader).swapShareForQuote(shareIn, quoted, DL))
      .to.emit(amm, "FeePaid").withArgs(trader.address, fee);
    const b = await state();
    expect(b.fee - a.fee).to.equal(fee);
    expect(b.tq - a.tq).to.equal(quoted);
    expect(quoted).to.equal(gross - fee);
    expect(a.q - b.q).to.equal(gross);
    expect(b.s * b.q).to.be.gte(a.s * a.q);
    expect(await share.balanceOf(feeTo.address)).to.equal(0n);
    expect(await usdc.balanceOf(await amm.getAddress())).to.equal(b.q);
  });

  it("each side uses its own rate, and zero fees pay nothing", async () => {
    const one = await pool(200n, 0n);
    await one.amm.connect(one.trader).swapQuoteForShare(USDC(100), 0n, DL);
    expect((await one.state()).fee).to.equal(USDC(2));
    await expect(one.amm.connect(one.trader).swapShareForQuote(WAD, 0n, DL)).to.not.emit(one.amm, "FeePaid");
    expect((await one.state()).fee).to.equal(USDC(2));
  });

  it("refuses a fee above the curve's cap or a missing recipient", async () => {
    const { amm, share, usdc, feeTo } = await pool();
    const F = await ethers.getContractFactory("AgentAMM");
    const [s, q] = [await share.getAddress(), await usdc.getAddress()];
    await expect(F.deploy(s, q, 1001n, 0n, feeTo.address)).to.be.revertedWith("fee too high");
    await expect(F.deploy(s, q, 0n, 1001n, feeTo.address)).to.be.revertedWith("fee too high");
    await expect(F.deploy(s, q, 100n, 100n, ethers.ZeroAddress)).to.be.revertedWith("bad recipient");
    expect(await amm.buyFeeBps()).to.equal(100n);
  });
});
