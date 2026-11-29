// Demo relayer: signs transactions for the demo accounts so visitors without a wallet can try the DApp.
// The keys come from DEMO_MNEMONIC (server-side only). Each account may call only the functions its role needs;
// anything that changes the system's set-up (minting, roles, fees, limits, shop registry) is never relayed.
// POST { persona: "sara", to: "0x...", data: "0x..." }  ->  { hash }   or a revert as { error: { message, data } }
// POST { persona: "admin", action: "reset-demo" }       ->  unfreezes the demo accounts and resumes payments
const { ethers, json, limited, clientIp, wallets, getDeployment, provider, paymentsIface, tokenIface } = require("./_lib");

const sel = (iface, name) => iface.getFunction(name).selector;
const P = (n) => sel(paymentsIface, n);
const T = (n) => sel(tokenIface, n);
const ALLOWED = {
  CUSTOMER: [T("faucet"), T("approve"), P("pay"), P("sendMoney")],
  MERCHANT: [T("faucet"), T("approve"), P("createPaymentRequest"), P("cancelPaymentRequest"), P("refund"), P("sendMoney")],
  COMPLIANCE: [P("setFrozen"), P("pause")],          // pause is refused by the contract: Compliance is not admin (a demo point)
  ADMIN: [P("pause"), P("unpause"), P("setFrozen")],
};
const GAS_MIN = ethers.parseEther("0.0015");
const GAS_TOPUP = ethers.parseEther("0.004");

async function topUp(ws, who) {
  const bal = await provider.getBalance(who.address);
  if (bal >= GAS_MIN) return;
  const tx = await ws[0].sendTransaction({ to: who.address, value: GAS_TOPUP });
  await tx.wait();
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: { message: "POST only" } });
  const deployment = await getDeployment();
  if (deployment.status !== "ready") return json(res, 503, { error: { message: "The DApp is not set up yet." } });
  const ws = wallets();
  if (!ws) return json(res, 503, { error: { message: "DEMO_MNEMONIC is not configured on the server." } });
  if (limited(`relay:${clientIp(req)}`, 40, 10 * 60_000)) return json(res, 429, { error: { message: "Too many transactions from your network. Wait a few minutes." } });

  const { persona, to, data, action } = req.body || {};
  const person = deployment.people[persona];
  if (!person || person.role === "TREASURY") return json(res, 400, { error: { message: "Unknown demo account." } });
  const wallet = ws[person.index];

  try {
    if (action === "reset-demo") {
      // Shared demo: anyone can put it back to a clean state (unfreeze demo accounts, resume payments).
      const pay = new ethers.Contract(deployment.RupayPayments, paymentsIface, ws[0]);
      const hashes = [];
      for (const p of Object.values(deployment.people)) {
        if (await pay.frozen(p.address)) { const tx = await pay.setFrozen(p.address, false, "demo reset"); hashes.push(tx.hash); await tx.wait(); }
      }
      if (await pay.paused()) { const tx = await pay.unpause(); hashes.push(tx.hash); await tx.wait(); }
      return json(res, 200, { hashes });
    }
    const target = String(to || "").toLowerCase();
    if (![deployment.RupayPayments.toLowerCase(), deployment.RupayToken.toLowerCase()].includes(target)) {
      return json(res, 400, { error: { message: "Only the Rupay contracts can be called." } });
    }
    const selector = String(data || "").slice(0, 10);
    if (!(ALLOWED[person.role] || []).includes(selector)) return json(res, 403, { error: { message: "That action isn't available to this demo account." } });
    if (selector === T("approve")) {
      const [spender] = tokenIface.decodeFunctionData("approve", data);
      if (spender.toLowerCase() !== deployment.RupayPayments.toLowerCase()) return json(res, 403, { error: { message: "Approvals are only for the Rupay payments contract." } });
    }
    const txReq = { to, data };
    try { txReq.gasLimit = ((await wallet.estimateGas(txReq)) * 12n) / 10n; }
    catch (e) {   // the contract refused: return its revert data so the app can explain it in plain words
      const revert = e?.data || e?.info?.error?.data || e?.error?.data;
      return json(res, 400, { error: { message: e?.shortMessage || "The contract refused this transaction.", data: typeof revert === "string" ? revert : revert?.data } });
    }
    await topUp(ws, wallet);
    txReq.nonce = await provider.getTransactionCount(wallet.address, "pending");   // always fresh from the node
    const tx = await wallet.sendTransaction(txReq);
    return json(res, 200, { hash: tx.hash });
  } catch (e) {
    return json(res, 500, { error: { message: e?.shortMessage || e?.message || "Relay failed." } });
  }
};
