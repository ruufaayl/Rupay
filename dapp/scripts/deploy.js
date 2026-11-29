// Deploy the Rupay DApp to the chosen network and seed synthetic demo data.
//   npx hardhat node                                  (terminal 1: local chain on 127.0.0.1:8545)
//   npx hardhat run scripts/deploy.js --network localhost   (terminal 2)
// Writes frontend/src/contracts/{deployment,RupayToken,RupayPayments}.json for the React app.
const fs = require("fs");
const path = require("path");
const { ethers, network, artifacts } = require("hardhat");

const RS = (rupees) => BigInt(Math.round(rupees * 100));

async function main() {
  const signers = await ethers.getSigners();
  const { PEOPLE } = require("../people");
  const [admin] = signers;
  const at = (key) => signers[PEOPLE.find((p) => p.key === key).index];
  console.log(`Network ${network.name}; deployer ${admin.address}`);

  const token = await (await ethers.getContractFactory("RupayToken")).deploy(admin.address);
  await token.waitForDeployment();
  const pay = await (await ethers.getContractFactory("RupayPayments"))
    .deploy(await token.getAddress(), admin.address, at("treasury").address, 50, RS(500_000));
  await pay.waitForDeployment();
  console.log("RupayToken   ", await token.getAddress());
  console.log("RupayPayments", await pay.getAddress());

  // Synthetic demo set-up (local chain only: these are Hardhat's well-known test accounts).
  const people = {};
  if (network.name === "localhost" || network.name === "hardhat") {
    await (await pay.grantRole(await pay.COMPLIANCE_ROLE(), at("compliance").address)).wait();
    for (const p of PEOPLE) {
      const address = signers[p.index].address;
      if (p.role === "MERCHANT") await (await pay.registerMerchant(address, p.name)).wait();
      if (p.tokens) await (await token.mint(address, RS(p.tokens))).wait();
      people[p.key] = { index: p.index, name: p.name, address, role: p.role };
    }
  }

  const out = path.join(__dirname, "..", "frontend", "src", "contracts");
  fs.mkdirSync(out, { recursive: true });
  const { chainId } = await ethers.provider.getNetwork();
  fs.writeFileSync(path.join(out, "deployment.json"), JSON.stringify({
    network: network.name, chainId: Number(chainId), deployedAt: new Date().toISOString(),
    block: await ethers.provider.getBlockNumber(),
    RupayToken: await token.getAddress(), RupayPayments: await pay.getAddress(), people,
  }, null, 2));
  for (const name of ["RupayToken", "RupayPayments"]) {
    const a = await artifacts.readArtifact(name);
    fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify({ contractName: name, abi: a.abi }, null, 2));
  }
  console.log(`Wrote ${out}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
