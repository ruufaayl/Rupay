// The demo cast, shared by the local deploy script, the Sepolia build step and the relayer.
// `index` is the account number in the wallet (m/44'/60'/0'/0/index). Indexes 3-6 were the first demo cast
// (Chai Junction, Shifa Pharmacy, Sara, Omar) and are retired; scripts/ensure-network.js sweeps their test ETH back.
// `tokens` is the tPKR balance each account is topped up to (whole rupees).
const PEOPLE = [
  { key: "admin", index: 0, name: "Admin (Rupay operations)", role: "ADMIN" },
  { key: "compliance", index: 1, name: "Compliance officer", role: "COMPLIANCE" },
  { key: "treasury", index: 2, name: "Rupay treasury (fees)", role: "TREASURY" },

  { key: "rufayl", index: 7, name: "Rufayl Waseem", role: "CUSTOMER", tokens: 50_000_000 },
  { key: "taha", index: 8, name: "Taha Ali", role: "CUSTOMER", tokens: 50_000_000 },
  { key: "kanz", index: 9, name: "Kanz ur Rehman", role: "CUSTOMER", tokens: 50_000_000 },
  { key: "harris", index: 10, name: "Harris Safi", role: "CUSTOMER", tokens: 50_000_000 },
  { key: "mudaser", index: 11, name: "Mudaser Waleed", role: "CUSTOMER", tokens: 50_000_000 },

  { key: "fastcafe", index: 12, name: "Fast Cafe", role: "MERCHANT" },
  { key: "faststationery", index: 13, name: "Fast Stationery", role: "MERCHANT" },
  { key: "fastkhoka", index: 14, name: "Fast Khoka", role: "MERCHANT" },
  { key: "kfc", index: 15, name: "KFC", role: "MERCHANT" },
  { key: "mcdonalds", index: 16, name: "McDonald's", role: "MERCHANT" },
  { key: "chayekhana", index: 17, name: "Chayekhana", role: "MERCHANT" },
  { key: "khattak", index: 18, name: "Khattak Store", role: "MERCHANT" },
  { key: "shahg", index: 19, name: "Shah G Foods", role: "MERCHANT" },
];
const RETIRED_INDEXES = [3, 4, 5, 6];

module.exports = { PEOPLE, RETIRED_INDEXES };
