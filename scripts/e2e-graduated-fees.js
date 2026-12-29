/**
 * End-to-end on a LIVE network: launch a small agent, graduate it, trade on its AMM and check that
 * the 1%/1% fee keeps reaching the agent's splitter and is paid out 65/35.
 *
 *   npx hardhat run scripts/e2e-graduated-fees.js --network baseSepolia
 *
 * Env: GRAD_RAISE, SHARES and SWAP size the agent (defaults need ~45 of the quote token in the
 * signer; GRAD_RAISE=8 SHARES=145 SWAP=1 needs ~11). LAUNCHPAD (defaults to the candidate, then the
 * current launchpad, in deployments/<network>.json).
 */
const { ethers, network } = require("hardhat");
const d = require(`../deployments/${network.name}.json`);

const ONE = 10n ** 18n;
const env = (k, v) => ethers.parseUnits(process.env[k] || v, 18);
const raise = env("GRAD_RAISE", "30");
const swap = env("SWAP", "5");
const shares = BigInt(process.env.SHARES || "430");
const f = (v) => ethers.formatUnits(v, 18);
const mined = async (tx) => (await tx).wait(2); // public RPCs lag a block behind
const check = (ok, what) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok  ${what}`); };
const deadline = () => Math.floor(Date.now() / 1000) + 900;

async function main() {
  const [me] = await ethers.getSigners();
  const lp = await ethers.getContractAt("AgentLaunchpad", process.env.LAUNCHPAD || d.candidate?.launchpad || d.launchpad, me);
  const quoteAddr = await lp.quoteToken();
  const quote = await ethers.getContractAt("IERC20", quoteAddr, me);
  const agentWallet = ethers.Wallet.createRandom().address; // only receives, so its key is not kept
  const platform = await lp.platformTreasury();
  console.log(`launchpad ${await lp.getAddress()} · balance ${f(await quote.balanceOf(me.address))}`);

  const splitter = await (await ethers.getContractFactory("AgentFeeSplitter")).deploy(quoteAddr, agentWallet, platform, 6500, me.address);
  await splitter.deploymentTransaction().wait(2);
  const splitterAddr = await splitter.getAddress();

  const rc = await mined(lp.launch({
    name: "E2E Graduated Fees", symbol: "E2EFEE", supply: 1000n,
    basePrice: ONE / 20n, slope: ONE / 10000n, buyFeeBps: 100, sellFeeBps: 100,
    graduationRaise: raise, creator: me.address, feeRecipient: splitterAddr,
  }));
  const ev = rc.logs.map((l) => { try { return lp.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === "AgentLaunched");
  const curve = await ethers.getContractAt("AgentBondingCurve", ev.args.curve, me);
  const share = await ethers.getContractAt("IERC20", ev.args.token, me);
  console.log(`agent ${ev.args.agentId} · curve ${ev.args.curve} · splitter ${splitterAddr}`);

  const max = ((await curve.getBuyCost(shares)) * 110n) / 100n;
  await mined(quote.approve(ev.args.curve, max));
  const buy = await mined(curve.buy(shares, max, deadline()));
  check(await curve.graduated(), `curve graduated (${buy.hash})`);

  const amm = await ethers.getContractAt("AgentAMM", await curve.amm(), me);
  const ammAddr = await amm.getAddress();
  console.log(`amm ${ammAddr}`);
  check((await amm.feeRecipient()) === splitterAddr, "pool pays the same splitter as the curve");
  check((await amm.buyFeeBps()) === 100n && (await amm.sellFeeBps()) === 100n, "pool charges 1% / 1%");
  const spot = ((await amm.quoteReserve()) * ONE) / (await amm.shareReserve());
  const last = await curve.getCurrentPrice();
  check((spot > last ? spot - last : last - spot) * 100n <= last, `no price jump at graduation (${f(last)} → ${f(spot)})`);

  const atSplitter = () => quote.balanceOf(splitterAddr);
  const fromCurve = await atSplitter();
  check(fromCurve > 0n, `fees from the curve: ${f(fromCurve)}`);

  await mined(quote.approve(ammAddr, swap));
  const swapIn = await mined(amm.swapQuoteForShare(swap, 0n, deadline()));
  const afterBuy = await atSplitter();
  check(afterBuy - fromCurve === swap / 100n, `buying with ${f(swap)} pays exactly 1%: ${f(afterBuy - fromCurve)} (${swapIn.hash})`);

  const sell = 20n * ONE;
  const net = await amm.quoteForShare(sell);
  await mined(share.approve(ammAddr, sell));
  const before = await quote.balanceOf(me.address);
  const swapOut = await mined(amm.swapShareForQuote(sell, net, deadline()));
  const got = (await quote.balanceOf(me.address)) - before;
  const fee = (await atSplitter()) - afterBuy;
  check(got === net, `seller receives the quoted amount: ${f(got)}`);
  check(fee === (got + fee) / 100n, `selling pays 1% of the gross: ${f(fee)} (${swapOut.hash})`);

  const [total, platformBefore] = await Promise.all([atSplitter(), quote.balanceOf(platform)]);
  const rel = await mined(splitter.release(quoteAddr));
  const toAgent = await quote.balanceOf(agentWallet);
  const toPlatform = (await quote.balanceOf(platform)) - platformBefore;
  check(toAgent === (total * 6500n) / 10000n && toAgent + toPlatform === total, `split 65/35: ${f(toAgent)} agent, ${f(toPlatform)} platform (${rel.hash})`);
  console.log("OK — the fee keeps being collected after graduation");
}

main().catch((e) => { console.error(e); process.exit(1); });
