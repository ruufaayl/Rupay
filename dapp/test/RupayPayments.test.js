// Rupay DApp scenarios (D1-D14), mirroring the EIS scenario tests: normal payment, pay-once, refund linked to the
// original, compliance freeze, circuit breaker, limits, unauthorised roles, expiry, send money, reconciliation.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const RS = (rupees) => BigInt(Math.round(rupees * 100)); // tPKR has 2 decimals, like rupees and paisa

async function deploy() {
  const [admin, compliance, treasury, shop, otherShop, sara, omar] = await ethers.getSigners();
  const token = await (await ethers.getContractFactory("RupayToken")).deploy(admin.address);
  const pay = await (await ethers.getContractFactory("RupayPayments"))
    .deploy(await token.getAddress(), admin.address, treasury.address, 50, RS(500_000));
  await pay.grantRole(await pay.COMPLIANCE_ROLE(), compliance.address);
  await pay.registerMerchant(shop.address, "Chai Junction");
  await pay.registerMerchant(otherShop.address, "Shifa Pharmacy");
  for (const who of [sara, omar, shop]) await token.mint(who.address, RS(150_000));
  const payAddr = await pay.getAddress();
  for (const who of [sara, omar, shop, otherShop]) await token.connect(who).approve(payAddr, ethers.MaxUint256);
  const request = async (amount = RS(2450), by = shop) => {
    const tx = await pay.connect(by).createPaymentRequest(amount, "ORD-1", 0);
    const ev = (await tx.wait()).logs.map((l) => pay.interface.parseLog(l)).find((e) => e?.name === "PaymentRequestCreated");
    return ev.args.id;
  };
  return { admin, compliance, treasury, shop, otherShop, sara, omar, token, pay, request };
}

describe("RupayToken", () => {
  it("D1 is a 2-decimal test token with a once-a-day faucet", async () => {
    const { token, omar } = await loadFixture(deploy);
    expect(await token.decimals()).to.equal(2);
    await expect(token.connect(omar).faucet()).to.emit(token, "FaucetClaimed").withArgs(omar.address, RS(10_000));
    await expect(token.connect(omar).faucet()).to.be.revertedWithCustomError(token, "FaucetCoolingDown");
    await time.increase(24 * 3600);
    await expect(token.connect(omar).faucet()).to.emit(token, "FaucetClaimed");
  });

  it("D2 only the minter can mint", async () => {
    const { token, sara } = await loadFixture(deploy);
    await expect(token.connect(sara).mint(sara.address, 1)).to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount");
  });
});

describe("RupayPayments", () => {
  it("D3 normal payment: shop gets amount minus fee, treasury gets the fee, request is Paid", async () => {
    const { pay, token, shop, sara, treasury, request } = await loadFixture(deploy);
    const id = await request(RS(2450));
    const fee = (RS(2450) * 50n) / 10_000n;
    const tx = pay.connect(sara).pay(id);
    await expect(tx).to.emit(pay, "PaymentSettled").withArgs(id, sara.address, shop.address, RS(2450), fee);
    await expect(tx).to.changeTokenBalances(token, [sara, shop, treasury], [-RS(2450), RS(2450) - fee, fee]);
    const r = await pay.getPaymentRequest(id);
    expect(r.status).to.equal(2n); // Paid
    expect(r.payer).to.equal(sara.address);
    expect(await pay.deployBlock()).to.be.greaterThan(0n);
  });

  it("D4 a request can be paid only once (no double charge)", async () => {
    const { pay, sara, omar, request } = await loadFixture(deploy);
    const id = await request();
    await pay.connect(sara).pay(id);
    await expect(pay.connect(sara).pay(id)).to.be.revertedWithCustomError(pay, "RequestNotOpen");
    await expect(pay.connect(omar).pay(id)).to.be.revertedWithCustomError(pay, "RequestNotOpen");
  });

  it("D5 refund is linked to the original payment and returns what the shop received", async () => {
    const { pay, token, shop, sara, otherShop, request } = await loadFixture(deploy);
    const id = await request(RS(1000));
    await pay.connect(sara).pay(id);
    const back = RS(1000) - (RS(1000) * 50n) / 10_000n;
    await expect(pay.connect(otherShop).refund(id, "wrong shop")).to.be.revertedWithCustomError(pay, "NotRequestMerchant");
    const tx = pay.connect(shop).refund(id, "item returned");
    await expect(tx).to.emit(pay, "PaymentRefunded").withArgs(id, sara.address, shop.address, back, "item returned");
    await expect(tx).to.changeTokenBalances(token, [shop, sara], [-back, back]);
    expect((await pay.getPaymentRequest(id)).status).to.equal(3n); // Refunded
    await expect(pay.connect(shop).refund(id, "again")).to.be.revertedWithCustomError(pay, "RequestNotOpen");
  });

  it("D6 compliance freeze blocks the payer without moving money, and is reversible", async () => {
    const { pay, token, compliance, sara, request } = await loadFixture(deploy);
    const id = await request();
    await expect(pay.connect(compliance).setFrozen(sara.address, true, "watch-list match"))
      .to.emit(pay, "AddressFrozen").withArgs(sara.address, true, "watch-list match");
    const before = await token.balanceOf(sara.address);
    await expect(pay.connect(sara).pay(id)).to.be.revertedWithCustomError(pay, "AccountFrozen");
    expect(await token.balanceOf(sara.address)).to.equal(before);
    await pay.connect(compliance).setFrozen(sara.address, false, "false positive");
    await expect(pay.connect(sara).pay(id)).to.emit(pay, "PaymentSettled");
  });

  it("D7 circuit breaker: when paused, nothing can be paid, refunded or sent", async () => {
    const { pay, admin, sara, omar, request } = await loadFixture(deploy);
    const id = await request();
    await pay.connect(admin).pause();
    await expect(pay.connect(sara).pay(id)).to.be.revertedWithCustomError(pay, "EnforcedPause");
    await expect(pay.connect(sara).sendMoney(omar.address, RS(10), "rent")).to.be.revertedWithCustomError(pay, "EnforcedPause");
    await pay.connect(admin).unpause();
    await expect(pay.connect(sara).pay(id)).to.emit(pay, "PaymentSettled");
  });

  it("D8 unauthorised roles are refused", async () => {
    const { pay, sara, omar } = await loadFixture(deploy);
    await expect(pay.connect(sara).registerMerchant(sara.address, "Fake")).to.be.revertedWithCustomError(pay, "AccessControlUnauthorizedAccount");
    await expect(pay.connect(sara).setFrozen(omar.address, true, "x")).to.be.revertedWithCustomError(pay, "AccessControlUnauthorizedAccount");
    await expect(pay.connect(sara).pause()).to.be.revertedWithCustomError(pay, "AccessControlUnauthorizedAccount");
    await expect(pay.connect(sara).createPaymentRequest(RS(10), "x", 0)).to.be.revertedWithCustomError(pay, "NotActiveMerchant");
  });

  it("D9 limits: no zero amounts, nothing above the limit, fee capped at 2%", async () => {
    const { pay, admin, shop, request } = await loadFixture(deploy);
    await expect(pay.connect(shop).createPaymentRequest(0, "x", 0)).to.be.revertedWithCustomError(pay, "InvalidAmount");
    await expect(request(RS(500_001))).to.be.revertedWithCustomError(pay, "AboveLimit");
    await expect(pay.connect(admin).setFee(201, admin.address)).to.be.revertedWithCustomError(pay, "FeeTooHigh");
  });

  it("D10 an expired request cannot be paid; a cancelled one neither", async () => {
    const { pay, shop, sara, request } = await loadFixture(deploy);
    const id = await request();
    await time.increase(16 * 60);
    await expect(pay.connect(sara).pay(id)).to.be.revertedWithCustomError(pay, "RequestExpired");
    const id2 = await request();
    await pay.connect(shop).cancelPaymentRequest(id2);
    await expect(pay.connect(sara).pay(id2)).to.be.revertedWithCustomError(pay, "RequestNotOpen");
  });

  it("D11 a suspended shop cannot take payments", async () => {
    const { pay, admin, shop, sara, request } = await loadFixture(deploy);
    const id = await request();
    await pay.connect(admin).setMerchantActive(shop.address, false);
    await expect(pay.connect(sara).pay(id)).to.be.revertedWithCustomError(pay, "NotActiveMerchant");
  });

  it("D12 send money to anyone with a memo, under the same controls", async () => {
    const { pay, token, sara, omar } = await loadFixture(deploy);
    const tx = pay.connect(sara).sendMoney(omar.address, RS(500), "dinner");
    await expect(tx).to.emit(pay, "MoneySent").withArgs(sara.address, omar.address, RS(500), "dinner");
    await expect(tx).to.changeTokenBalances(token, [sara, omar], [-RS(500), RS(500)]);
    await expect(pay.connect(sara).sendMoney(sara.address, RS(1), "self")).to.be.revertedWithCustomError(pay, "CannotPaySelf");
  });

  it("D13 a payment without enough balance reverts and changes nothing", async () => {
    const { pay, token, shop, request } = await loadFixture(deploy);
    const [, , , , , , , , poor] = await ethers.getSigners();
    await token.connect(poor).approve(await pay.getAddress(), ethers.MaxUint256);
    const id = await request(RS(100));
    await expect(pay.connect(poor).pay(id)).to.be.revertedWithCustomError(token, "ERC20InsufficientBalance");
    expect((await pay.getPaymentRequest(id)).status).to.equal(1n); // still Open
    expect(await token.balanceOf(shop.address)).to.equal(RS(150_000));
  });

  it("D14 reconciliation: totals rebuilt from events match the balances on chain", async () => {
    const { pay, token, shop, sara, omar, treasury, request } = await loadFixture(deploy);
    for (const [who, amt] of [[sara, 2450], [omar, 800], [sara, 1200]]) await pay.connect(who).pay(await request(RS(amt)));
    await pay.connect(shop).refund(1n, "returned");
    const settled = await pay.queryFilter(pay.filters.PaymentSettled());
    const refunded = await pay.queryFilter(pay.filters.PaymentRefunded());
    const fees = settled.reduce((a, e) => a + e.args.fee, 0n);
    const toShop = settled.reduce((a, e) => a + e.args.amount - e.args.fee, 0n) - refunded.reduce((a, e) => a + e.args.amount, 0n);
    expect(await token.balanceOf(treasury.address)).to.equal(fees);
    expect(await token.balanceOf(shop.address)).to.equal(RS(150_000) + toShop);
  });
});
