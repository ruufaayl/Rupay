// Shared server-side helpers for the Vercel functions. Files starting with "_" are not exposed as routes.
const { ethers } = require("ethers");
const PaymentsArtifact = require("../frontend/src/contracts/RupayPayments.json");
const TokenArtifact = require("../frontend/src/contracts/RupayToken.json");

const RPC = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
// cacheTimeout -1: never reuse a cached answer (a cached transaction count would reuse a nonce right after a send).
const provider = new ethers.JsonRpcProvider(RPC, Number(process.env.DAPP_CHAIN_ID || 11155111), { staticNetwork: true, cacheTimeout: -1 });
const ROLES = [["admin", "ADMIN"], ["compliance", "COMPLIANCE"], ["treasury", "TREASURY"], ["chai", "MERCHANT"], ["shifa", "MERCHANT"], ["sara", "CUSTOMER"], ["omar", "CUSTOMER"]];

let walletsCache = null;
function wallets() {
  if (walletsCache) return walletsCache;
  const phrase = (process.env.DEMO_MNEMONIC || "").trim();
  if (!phrase || !ethers.Mnemonic.isValidMnemonic(phrase)) return null;
  const mn = ethers.Mnemonic.fromPhrase(phrase);
  walletsCache = Array.from({ length: 7 }, (_, i) => ethers.HDNodeWallet.fromMnemonic(mn, `m/44'/60'/0'/0/${i}`).connect(provider));
  return walletsCache;
}

// Best-effort limiter per client address and per warm instance (stops casual abuse of the demo's test ETH).
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > max;
}
const clientIp = (req) => String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

/** Addresses and demo accounts, derived from DEMO_MNEMONIC exactly as scripts/ensure-network.js derives them
 *  (deployer nonce 0 = RupayToken, nonce 1 = RupayPayments), so the functions never depend on build order. */
let deploymentCache = null;
async function getDeployment() {
  if (deploymentCache) return deploymentCache;
  const ws = wallets();
  if (!ws) return { status: "setup-required", people: {} };
  const deployer = ws[0].address;
  const RupayToken = ethers.getCreateAddress({ from: deployer, nonce: 0 });
  const RupayPayments = ethers.getCreateAddress({ from: deployer, nonce: 1 });
  const ready = (await provider.getCode(RupayPayments)) !== "0x";
  const d = { status: ready ? "ready" : "not-deployed", RupayToken, RupayPayments,
    people: Object.fromEntries(ROLES.map(([key, role], i) => [key, { index: i, role, address: ws[i].address }])) };
  if (ready) deploymentCache = d;
  return d;
}

module.exports = {
  ethers, provider, wallets, getDeployment, limited, clientIp, json,
  paymentsIface: new ethers.Interface(PaymentsArtifact.abi), tokenIface: new ethers.Interface(TokenArtifact.abi),
};
