// Read-only JSON-RPC proxy to Sepolia, so the browser never sees the RPC provider's key.
// Only reading methods are forwarded; anything that writes to the chain goes through /api/relay (demo accounts)
// or the visitor's own wallet (MetaMask).
const { json, limited, clientIp } = require("./_lib");

const RPC = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const READ = new Set(["eth_chainId", "net_version", "eth_blockNumber", "eth_call", "eth_getLogs", "eth_getBalance", "eth_getCode",
  "eth_getTransactionByHash", "eth_getTransactionReceipt", "eth_getTransactionCount", "eth_getBlockByNumber", "eth_gasPrice",
  "eth_estimateGas", "eth_feeHistory", "eth_maxPriorityFeePerGas"]);

module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "POST a JSON-RPC request" });
  if (limited(`rpc:${clientIp(req)}`, 600, 60_000)) return json(res, 429, { error: "Too many requests; slow down." });
  const body = req.body;
  const calls = Array.isArray(body) ? body : [body];
  if (!calls.length || calls.length > 20) return json(res, 400, { error: "1 to 20 calls per request" });
  for (const c of calls) {
    if (!c || !READ.has(c.method)) return json(res, 403, { jsonrpc: "2.0", id: c?.id ?? null, error: { code: -32601, message: `Method not allowed through this proxy: ${c?.method}` } });
  }
  try {
    const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const text = await r.text();
    res.statusCode = r.status;
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    res.end(text);
  } catch (e) {
    json(res, 502, { jsonrpc: "2.0", id: calls[0].id ?? null, error: { code: -32000, message: "The Sepolia RPC endpoint is unreachable." } });
  }
};
