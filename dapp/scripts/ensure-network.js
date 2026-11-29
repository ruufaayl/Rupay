// Runs during the Vercel build. Makes sure the Rupay contracts exist on Sepolia and the demo is seeded, then writes
// frontend/src/contracts/*.json for the app. Safe to run on every build (idempotent):
//  - The contracts are the deployer's first two deployments, so their addresses are known in advance
//    (deployer nonce 0 = RupayToken, nonce 1 = RupayPayments). If code is already there, nothing is redeployed.
//  - Roles, shops, token balances and demo-account gas are topped up only when missing or low.
// Environment (server-side only, never sent to the browser):
//   DEMO_MNEMONIC     12 words of a NEW wallet used only for this demo (accounts listed in people.js). Required.
//   SEPOLIA_RPC_URL   Sepolia HTTPS endpoint (Alchemy, Infura, ...). Optional: a public endpoint is used otherwise.
// Without DEMO_MNEMONIC the app is built in "setup required" mode, so the site still deploys and explains what to do.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const OUT = path.join(__dirname, "..", "frontend", "src", "contracts");
const ART = path.join(__dirname, "..", "artifacts", "contracts");
const RPC = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const CHAIN_ID = Number(process.env.DAPP_CHAIN_ID || 11155111);   // override only for local rehearsals
const GAS_MIN = ethers.parseEther("0.0008");   // a demo account below this gets topped up (the relayer also tops up)
const GAS_TOPUP = ethers.parseEther("0.002");
const RESERVE = ethers.parseEther("0.004");     // the deployer keeps this much for the relayer's top-ups
const RS = (rupees) => BigInt(Math.round(rupees * 100));
const { PEOPLE, RETIRED_INDEXES } = require("../people");

const artifact = (name) => JSON.parse(fs.readFileSync(path.join(ART, `${name}.sol`, `${name}.json`), "utf8"));
function write(deployment) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "deployment.json"), JSON.stringify(deployment, null, 2));
  for (const name of ["RupayToken", "RupayPayments"]) {
    fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify({ contractName: name, abi: artifact(name).abi }, null, 2));
  }
}
const log = (...a) => console.log("[ensure-network]", ...a);

async function main() {
  const phrase = (process.env.DEMO_MNEMONIC || "").trim();
  if (!phrase) {
    log("DEMO_MNEMONIC is not set: building in setup-required mode.");
    write({ network: "sepolia", chainId: CHAIN_ID, status: "setup-required", people: {} });
    return;
  }
  if (!ethers.Mnemonic.isValidMnemonic(phrase)) {
    log("DEMO_MNEMONIC is not a valid 12/24-word phrase: building in setup-required mode.");
    write({ network: "sepolia", chainId: CHAIN_ID, status: "invalid-mnemonic", people: {} });
    return;
  }
  const provider = new ethers.JsonRpcProvider(RPC, CHAIN_ID, { staticNetwork: true, cacheTimeout: -1 });
  const mn = ethers.Mnemonic.fromPhrase(phrase);
  const walletAt = (i) => ethers.HDNodeWallet.fromMnemonic(mn, `m/44'/60'/0'/0/${i}`).connect(provider);
  const deployer = walletAt(0);
  const people = Object.fromEntries(PEOPLE.map((p) => [p.key, { index: p.index, name: p.name, address: walletAt(p.index).address, role: p.role }]));
  const tokenAddr = ethers.getCreateAddress({ from: deployer.address, nonce: 0 });
  const payAddr = ethers.getCreateAddress({ from: deployer.address, nonce: 1 });

  let code = await provider.getCode(payAddr);
  if (code === "0x") {
    const nonce = await provider.getTransactionCount(deployer.address);
    const balance = await provider.getBalance(deployer.address);
    if (nonce > 1 || (nonce === 1 && (await provider.getCode(tokenAddr)) === "0x")) {
      throw new Error(`The deployer ${deployer.address} has already sent transactions, so the contracts can't be placed at their expected addresses. Use a NEW wallet's mnemonic for DEMO_MNEMONIC.`);
    }
    if (balance < ethers.parseEther("0.02")) {
      log(`Deployer ${deployer.address} has ${ethers.formatEther(balance)} Sepolia ETH; needs about 0.05. Building in needs-funds mode.`);
      write({ network: "sepolia", chainId: CHAIN_ID, status: "needs-funds", deployer: deployer.address, people: {} });
      return;
    }
    if (nonce === 0) {
      log("Deploying RupayToken ...");
      const t = await new ethers.ContractFactory(artifact("RupayToken").abi, artifact("RupayToken").bytecode, deployer).deploy(deployer.address);
      await t.waitForDeployment();
    }
    log("Deploying RupayPayments ...");
    const p = await new ethers.ContractFactory(artifact("RupayPayments").abi, artifact("RupayPayments").bytecode, deployer)
      .deploy(tokenAddr, deployer.address, people.treasury.address, 50, RS(500_000));
    await p.waitForDeployment();
    code = await provider.getCode(payAddr);
  }
  log(`RupayToken ${tokenAddr}, RupayPayments ${payAddr}`);

  // One transaction at a time, each confirmed before the next: public Sepolia endpoints reject a burst of
  // back-to-back transactions from one account. A failed step is retried once with a fresh nonce.
  const token = new ethers.Contract(tokenAddr, artifact("RupayToken").abi, deployer);
  const pay = new ethers.Contract(payAddr, artifact("RupayPayments").abi, deployer);
  const send = async (label, make) => {
    for (let attempt = 1; ; attempt++) {
      let tx = null;
      try { tx = await make(); log(label, tx.hash); await tx.wait(); return; }
      catch (e) {
        if (attempt >= 2 || tx) throw e;            // never resend a transaction that was already accepted
        log(`${label}: ${e.shortMessage || e.message}; retrying`);
        await new Promise((r) => setTimeout(r, 6000));
      }
    }
  };
  // ---- seed (each step only if needed)
  const COMPLIANCE = await pay.COMPLIANCE_ROLE();
  if (!(await pay.hasRole(COMPLIANCE, people.compliance.address))) await send("grant compliance", () => pay.grantRole(COMPLIANCE, people.compliance.address));
  for (const p of PEOPLE.filter((x) => x.role === "MERCHANT")) {
    const m = await pay.merchants(people[p.key].address);
    if (!m.active) await send(`register ${p.name}`, () => pay.registerMerchant(people[p.key].address, p.name));
  }
  for (const p of PEOPLE.filter((x) => x.tokens)) {
    const target = RS(p.tokens);
    const bal = await token.balanceOf(people[p.key].address);
    if (bal < target / 2n) await send(`mint ${p.name}`, () => token.mint(people[p.key].address, target - bal));
  }
  if (await pay.paused()) await send("unpause", () => pay.unpause());
  let spare = (await provider.getBalance(deployer.address)) - RESERVE;
  for (const p of PEOPLE.filter((x) => ["COMPLIANCE", "MERCHANT", "CUSTOMER"].includes(x.role))) {
    const eth = await provider.getBalance(people[p.key].address);
    if (eth >= GAS_MIN) continue;
    if (spare < GAS_TOPUP) { log(`low on Sepolia ETH: ${p.name} gets gas from the relayer on first use`); continue; }
    await send(`gas for ${p.name}`, () => deployer.sendTransaction({ to: people[p.key].address, value: GAS_TOPUP }));
    spare -= GAS_TOPUP;
  }
  // Best effort: return the test ETH left in the retired demo accounts to the deployer. Never blocks the build
  // (a deployer upgraded to a MetaMask smart account needs more than 21,000 gas to receive ETH, for example).
  const fee = await provider.getFeeData();
  const maxFee = (fee.maxFeePerGas ?? fee.gasPrice ?? 0n) * 2n;
  for (const i of RETIRED_INDEXES) {
    try {
      const w = walletAt(i);
      const bal = await provider.getBalance(w.address);
      if (maxFee === 0n || bal < ethers.parseEther("0.001")) continue;
      const gasLimit = ((await provider.estimateGas({ from: w.address, to: deployer.address, value: 1n })) * 13n) / 10n;
      const cost = gasLimit * maxFee;
      if (bal <= cost) continue;
      const tx = await w.sendTransaction({ to: deployer.address, value: bal - cost, gasLimit, maxFeePerGas: maxFee,
        maxPriorityFeePerGas: fee.maxPriorityFeePerGas ?? maxFee });
      log(`return ETH from retired account ${i}`, tx.hash);
      await tx.wait();
    } catch (e) { log(`skipped returning ETH from retired account ${i}: ${e.shortMessage || e.message}`); }
  }

  write({
    network: "sepolia", chainId: CHAIN_ID, status: "ready", deployedAt: new Date().toISOString(),
    block: Number(await pay.deployBlock()), RupayToken: tokenAddr, RupayPayments: payAddr,
    explorer: "https://sepolia.etherscan.io", people,
  });
  log("Ready.");
}

main().catch((e) => {
  console.error("[ensure-network] FAILED:", e.shortMessage || e.message);
  const detail = e?.error?.message || e?.info?.error?.message || e?.info?.responseStatus;
  if (detail) console.error("[ensure-network] node said:", detail);
  process.exit(1);
});
