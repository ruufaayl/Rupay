# Security policy

Rupay is an **academic project** (CS3017 Enterprise Systems & Applications, Fall 2026). It runs on synthetic data only and moves no real money, so there is no production system to protect. We still treat security as part of the design: see the threat model in [docs/architecture/11-threat-model.md](docs/architecture/11-threat-model.md) and the evidence in [evidence/security/](evidence/security/).

## Reporting a problem

If you find a vulnerability in the code or in the public demo, please open a GitHub issue titled **"Security:"** with a short description. Do not include real personal or financial data, real credentials or working exploits against third-party systems.

## Rules for the public demo

- Use only the synthetic demo accounts. Never enter real CNIC numbers, bank details, card numbers or passwords.
- The demo may be reset at any time.
- The blockchain DApp runs on the Sepolia **test** network with a worthless test token.
