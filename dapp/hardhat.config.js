require("@nomicfoundation/hardhat-toolbox");
const path = require("path");
const { subtask } = require("hardhat/config");
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require("hardhat/builtin-tasks/task-names");

const SOLC_VERSION = "0.8.24";

// Use the Solidity compiler from the `solc` npm package (installed with `npm install`), so compiling works
// offline and on networks that block binaries.soliditylang.org.
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async (args, hre, runSuper) => {
  if (args.solcVersion === SOLC_VERSION) {
    return {
      compilerPath: path.join(__dirname, "node_modules", "solc", "soljson.js"),
      isSolcJs: true,
      version: SOLC_VERSION,
      longVersion: require("solc").version().replace(".Emscripten.clang", ""),
    };
  }
  return runSuper();
});

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: SOLC_VERSION,
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun" },
  },
  networks: {
    // When running `npx hardhat node`, also mine a block every 2 s so confirmations keep counting in the demo.
    // Tests (`npx hardhat test`) keep instant, on-demand blocks.
    hardhat: process.argv.includes("node") ? { mining: { auto: true, interval: 2000 } } : {},
    // `npx hardhat node` runs a local Ethereum chain on 127.0.0.1:8545 (chain id 31337)
    localhost: { url: "http://127.0.0.1:8545" },
    // Optional public test network. Set both variables to deploy; never commit a private key.
    ...(process.env.SEPOLIA_RPC_URL && process.env.DEPLOYER_PRIVATE_KEY
      ? { sepolia: { url: process.env.SEPOLIA_RPC_URL, accounts: [process.env.DEPLOYER_PRIVATE_KEY] } }
      : {}),
  },
  gasReporter: { enabled: !!process.env.REPORT_GAS },
};
