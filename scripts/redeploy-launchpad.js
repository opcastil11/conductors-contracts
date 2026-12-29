const { ethers, network } = require("hardhat");
const fs = require("fs");
const path = require("path");

/**
 * Replaces the launchpad of a network that already has one, keeping its quote token, treasury, KYC
 * registry and controller factory (read from the live launchpad). `scripts/deploy.js` is for a
 * network with nothing deployed: it would also create a second registry and controller factory.
 *
 * The new launchpad starts owned by the deployer. Ownership goes to the current launchpad's owner
 * with FINISH=1, once the end-to-end check has passed.
 *
 *   npx hardhat run scripts/redeploy-launchpad.js --network baseSepolia
 *   npx hardhat run scripts/e2e-graduated-fees.js --network baseSepolia
 *   FINISH=1 npx hardhat run scripts/redeploy-launchpad.js --network baseSepolia
 *
 * Env: COMMIT (recorded in deployments/), FINISH.
 */
const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
const read = () => JSON.parse(fs.readFileSync(file, "utf8"));
const write = (o) => fs.writeFileSync(file, JSON.stringify(o, null, 2) + "\n");

async function main() {
  const [me] = await ethers.getSigners();
  const d = read();

  if (process.env.FINISH) {
    if (!d.candidate) throw new Error("no candidate launchpad to finish");
    const { launchpad, curveFactory, commit, deployedAt, owner } = d.candidate;
    const lp = await ethers.getContractAt("AgentLaunchpad", launchpad, me);
    if ((await lp.owner()) !== owner) await (await lp.transferOwnership(owner)).wait(2);
    if ((await lp.owner()) !== owner) throw new Error("ownership not transferred");
    const replaced = [{ commit: d.commit, launchpad: d.launchpad, controllerFactory: d.controllerFactory }, ...(d.replaced || [])];
    delete d.candidate;
    write({ ...d, commit, deployedAt, launchpad, curveFactory, replaced });
    console.log(`launchpad ${launchpad} owned by ${owner}; deployments/${network.name}.json updated`);
    return;
  }

  if (d.candidate) throw new Error(`candidate ${d.candidate.launchpad} already deployed: finish or remove it first`);
  const old = await ethers.getContractAt("AgentLaunchpad", d.launchpad, me);
  const [quote, treasury, kyc, factory, owner] = await Promise.all([
    old.quoteToken(), old.platformTreasury(), old.kycRegistry(), old.controllerFactory(), old.owner(),
  ]);
  console.log({ deployer: me.address, quote, treasury, kyc, factory, owner });

  const lp = await (await ethers.getContractFactory("AgentLaunchpad")).deploy(me.address, quote, treasury);
  await lp.deploymentTransaction().wait(2);
  const launchpad = await lp.getAddress();
  // Written before the wiring, so a failure below never loses the address.
  d.candidate = {
    commit: process.env.COMMIT || null, deployedAt: new Date().toISOString().slice(0, 10),
    launchpad, curveFactory: await lp.curveFactory(), owner,
  };
  write(d);
  console.log("candidate", d.candidate);

  await (await lp.setControllerFactory(factory)).wait(2);
  if (kyc !== ethers.ZeroAddress) await (await lp.setKycRegistry(kyc)).wait(2);
  await (await lp.setAuthorizedLauncher(owner, true)).wait(2);
  console.log("wired");
}

main().catch((e) => { console.error(e); process.exit(1); });
