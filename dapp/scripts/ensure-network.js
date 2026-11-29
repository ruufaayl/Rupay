// Runs during the Vercel build. Makes sure the Rupay contracts exist on Sepolia and the demo is seeded, then writes
// frontend/src/contracts/*.json for the app. Safe to run on every build (idempotent):
//  - The contracts are the deployer's first two deployments, so their addresses are known in advance
//    (deployer nonce 0 = RupayToken, nonce 1 = RupayPayments). If code is already there, nothing is redeployed.
//  - Roles, shops, token balances and demo-account gas are topped up only when missing or low.
// Environment (server-side only, never sent to the browser):
//   DEMO_MNEMONIC     12 words of a NEW wallet used only for this demo (accounts 0-6). Required.
//   SEPOLIA_RPC_URL   Sepolia HTTPS endpoint (Alchemy, Infura, ...). Optional: a public endpoint is used otherwise.
// Without DEMO_MNEMONIC the app is built in "setup required" mode, so the site still deploys and explains what to do.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const OUT = path.join(__dirname, "..", "frontend", "src", "contracts");
const ART = path.join(__dirname, "..", "artifacts", "contracts");
const RPC = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const CHAIN_ID = Number(process.env.DAPP_CHAIN_ID || 11155111);   // override only for local rehearsals
const GAS_MIN = ethers.parseEther("0.002");    // a demo account below this gets topped up
const GAS_TOPUP = ethers.parseEther("0.005");
const RS = (rupees) => BigInt(Math.round(rupees * 100));
const PEOPLE = [
  ["admin", "Admin (Rupay operations)", "ADMIN"], ["compliance", "Compliance officer", "COMPLIANCE"],
  ["treasury", "Rupay treasury (fees)", "TREASURY"], ["chai", "Chai Junction", "MERCHANT"],
  ["shifa", "Shifa Pharmacy", "MERCHANT"], ["sara", "Sara Ahmed", "CUSTOMER"], ["omar", "Omar Farooq", "CUSTOMER"],
];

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
  const wallets = PEOPLE.map((_, i) => ethers.HDNodeWallet.fromMnemonic(mn, `m/44'/60'/0'/0/${i}`).connect(provider));
  const [deployer] = wallets;
  const people = Object.fromEntries(PEOPLE.map(([key, name, role], i) => [key, { index: i, name, address: wallets[i].address, role }]));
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

  const token = new ethers.Contract(tokenAddr, artifact("RupayToken").abi, deployer);
  const pay = new ethers.Contract(payAddr, artifact("RupayPayments").abi, deployer);
  const send = async (label, txp) => { const tx = await txp; log(label, tx.hash); await tx.wait(); };

  // ---- seed (each step only if needed)
  const COMPLIANCE = await pay.COMPLIANCE_ROLE();
  if (!(await pay.hasRole(COMPLIANCE, people.compliance.address))) await send("grant compliance", pay.grantRole(COMPLIANCE, people.compliance.address));
  for (const k of ["chai", "shifa"]) {
    const m = await pay.merchants(people[k].address);
    if (!m.active) await send(`register ${people[k].name}`, pay.registerMerchant(people[k].address, people[k].name));
  }
  for (const [k, target] of [["sara", RS(150_000)], ["omar", RS(20_000)], ["chai", RS(20_000)], ["shifa", RS(20_000)]]) {
    const bal = await token.balanceOf(people[k].address);
    if (bal < target / 2n) await send(`mint ${people[k].name}`, token.mint(people[k].address, target - bal));
  }
  for (const k of ["compliance", "chai", "shifa", "sara", "omar"]) {
    const eth = await provider.getBalance(people[k].address);
    if (eth < GAS_MIN) await send(`gas for ${people[k].name}`, deployer.sendTransaction({ to: people[k].address, value: GAS_TOPUP }));
  }
  if (await pay.paused()) await send("unpause", pay.unpause());

  write({
    network: "sepolia", chainId: CHAIN_ID, status: "ready", deployedAt: new Date().toISOString(),
    block: Number(await pay.deployBlock()), RupayToken: tokenAddr, RupayPayments: payAddr,
    explorer: "https://sepolia.etherscan.io", people,
  });
  log("Ready.");
}

main().catch((e) => { console.error("[ensure-network] FAILED:", e.shortMessage || e.message); process.exit(1); });
