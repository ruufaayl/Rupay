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
  const [admin, compliance, treasury, chai, shifa, sara, omar] = signers;
  console.log(`Network ${network.name}; deployer ${admin.address}`);

  const token = await (await ethers.getContractFactory("RupayToken")).deploy(admin.address);
  await token.waitForDeployment();
  const pay = await (await ethers.getContractFactory("RupayPayments"))
    .deploy(await token.getAddress(), admin.address, (treasury || admin).address, 50, RS(500_000));
  await pay.waitForDeployment();
  console.log("RupayToken   ", await token.getAddress());
  console.log("RupayPayments", await pay.getAddress());

  // Synthetic demo set-up (local chain only: these are Hardhat's well-known test accounts).
  const people = {};
  if (network.name === "localhost" || network.name === "hardhat") {
    await (await pay.grantRole(await pay.COMPLIANCE_ROLE(), compliance.address)).wait();
    await (await pay.registerMerchant(chai.address, "Chai Junction")).wait();
    await (await pay.registerMerchant(shifa.address, "Shifa Pharmacy")).wait();
    await (await token.mint(sara.address, RS(150_000))).wait();
    await (await token.mint(omar.address, RS(20_000))).wait();
    Object.assign(people, {
      admin: { index: 0, name: "Admin (Rupay operations)", address: admin.address, role: "ADMIN" },
      compliance: { index: 1, name: "Compliance officer", address: compliance.address, role: "COMPLIANCE" },
      treasury: { index: 2, name: "Rupay treasury (fees)", address: treasury.address, role: "TREASURY" },
      chai: { index: 3, name: "Chai Junction", address: chai.address, role: "MERCHANT" },
      shifa: { index: 4, name: "Shifa Pharmacy", address: shifa.address, role: "MERCHANT" },
      sara: { index: 5, name: "Sara Ahmed", address: sara.address, role: "CUSTOMER" },
      omar: { index: 6, name: "Omar Farooq", address: omar.address, role: "CUSTOMER" },
    });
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
