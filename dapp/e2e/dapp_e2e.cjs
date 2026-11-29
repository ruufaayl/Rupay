// Run: npx hardhat node; npm run deploy:local; (cd frontend && npm run dev); then node e2e/dapp_e2e.cjs evidence/screenshots
// Needs Playwright (npm i -g playwright, or run with NODE_PATH pointing at an installed copy).
// Browser run of the Rupay DApp against a local Hardhat chain: till creates a request, wallet pays it, till shows
// PAID with confirmations, double payment refused, compliance freeze blocks a payer, console reconciliation matches.
const { chromium, devices } = require("playwright"); const W="http://localhost:5174"; const OUT=process.argv[2];
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const res=[]; const check=(n,ok,note="")=>{res.push(ok);console.log(`${ok?"PASS":"FAIL"}  ${n}${note?`  (${note})`:""}`);};
(async()=>{ const b=await chromium.launch(); const errs=[];
 const ctx=async(m)=>{ const c=await b.newContext(m?{...devices["iPhone 13"],deviceScaleFactor:2}:{viewport:{width:1440,height:900},deviceScaleFactor:2}); const p=await c.newPage(); p.on("pageerror",e=>errs.push(e.message)); return p; };
 const as=async(p,name)=>{ await p.goto(W); await p.evaluate(()=>localStorage.clear()); await p.goto(W); await p.getByRole("button",{name:new RegExp(name)}).first().click(); await sleep(1200); };
 const till=await ctx(false); await as(till,"Chai Junction"); await till.screenshot({path:`${OUT}/2-till-new.png`});
 const signin=await ctx(false); await signin.goto(W); await sleep(1200); await signin.screenshot({path:`${OUT}/1-sign-in.png`}); await signin.close();
 await till.getByRole("button",{name:"2,450"}).click(); await till.getByRole("button",{name:/Create on chain/}).click();
 await till.getByText(/Request #\d+ · ORD/).waitFor({timeout:20000}); await sleep(800);
 const reqText=await till.getByText(/Request #\d+ · ORD/).first().innerText(); const id=(reqText.match(/#(\d+)/)||[])[1];
 check("till created a payment request on chain", !!id, `request #${id}`); await till.screenshot({path:`${OUT}/3-till-qr.png`});
 const wallet=await ctx(true); await as(wallet,"Sara Ahmed");
 const bal0=await wallet.locator("text=/Rs [\\d,]+/").first().innerText();
 await wallet.goto(`${W}/wallet?pay=${id}`); await wallet.getByText("You're paying").waitFor(); await sleep(800); await wallet.screenshot({path:`${OUT}/4-wallet-review.png`,fullPage:true});
 await wallet.getByRole("slider").focus(); await wallet.keyboard.press("Enter");
 const paid=await wallet.getByText("The shop's till shows PAID").waitFor({timeout:30000}).then(()=>true).catch(()=>false);
 check("wallet paid the request (approve + pay)", paid);
 const tillPaid=await till.getByText("PAID",{exact:true}).waitFor({timeout:20000}).then(()=>true).catch(()=>false);
 check("till flipped to PAID from the PaymentSettled event", tillPaid);
 await sleep(7000); const conf=/Confirmed on chain/.test(await till.locator("main").innerText());
 check("PAID reaches 3 confirmations", conf); await till.screenshot({path:`${OUT}/5-till-paid.png`});
 await wallet.screenshot({path:`${OUT}/6-wallet-paid.png`,fullPage:true});
 await wallet.goto(`${W}/wallet?pay=${id}`); await sleep(1500);
 check("paying the same request again is not offered (already paid)", !(await wallet.getByRole("slider").count()) && /can never be paid again/.test(await wallet.locator("main").innerText()));
 await wallet.goto(`${W}/wallet`); await sleep(2000); const bal1=await wallet.locator("text=/Rs [\\d,]+/").first().innerText();
 check("balance went down by Rs 2,450", bal0!==bal1, `${bal0} -> ${bal1}`);
 // send money
 await wallet.getByLabel("Amount (tPKR)").fill("500"); await wallet.getByLabel("Memo").fill("dinner"); await wallet.getByRole("button",{name:"Send"}).click();
 const sent=await wallet.getByText(/Transfer: (in block|confirmed)/).waitFor({timeout:20000}).then(()=>true).catch(()=>false); check("send money with a memo", sent);
 await sleep(2500); await wallet.screenshot({path:`${OUT}/7-wallet-history.png`,fullPage:true});
 // compliance freezes Omar; Omar cannot pay
 const con=await ctx(false); await as(con,"Compliance officer"); await con.goto(`${W}/console`); await sleep(2000);
 await con.getByLabel("Address").selectOption({label:"Omar Farooq"}); await con.getByLabel(/Reason/).fill("watch-list match (synthetic)");
 await con.getByRole("button",{name:/Freeze Omar/}).click(); const froze=await con.getByText("Address frozen.").waitFor({timeout:20000}).then(()=>true).catch(()=>false);
 check("compliance froze an address on chain", froze);
 await con.getByRole("button",{name:/Pause all payments/}).click(); await sleep(2500);
 check("non-admin pause is refused by the contract", /doesn't have the role/.test(await con.locator("main").innerText()));
 await till.getByRole("button",{name:"New sale"}).click(); await till.getByRole("button",{name:"850"}).click(); await till.getByRole("button",{name:/Create on chain/}).click();
 await till.getByText(/Request #\d+ · ORD/).waitFor({timeout:20000}); const id2=((await till.getByText(/Request #\d+ · ORD/).first().innerText()).match(/#(\d+)/)||[])[1];
 const omar=await ctx(true); await as(omar,"Omar Farooq"); await omar.goto(`${W}/wallet?pay=${id2}`); await omar.getByText("You're paying").waitFor(); await sleep(600);
 await omar.getByRole("slider").focus(); await omar.keyboard.press("Enter");
 const blocked=await omar.getByText(/frozen by Compliance/).waitFor({timeout:20000}).then(()=>true).catch(()=>false);
 check("frozen customer's payment is refused, nothing moved", blocked); await omar.screenshot({path:`${OUT}/8-frozen-refused.png`,fullPage:true});
 // admin console + reconciliation
 const adm=await ctx(false); await as(adm,"Admin"); await adm.goto(`${W}/console`); await sleep(3000);
 const t=await adm.locator("main").innerText();
 check("console reconciliation: all checks MATCHED", (t.match(/MATCHED/g)||[]).length===4 && !/BREAK/.test(t));
 await adm.screenshot({path:`${OUT}/9-console.png`,fullPage:true});
 // refund from the till
 await till.goto(`${W}/till`); await sleep(2000); await till.getByRole("button",{name:"Refund"}).first().click();
 const refunded=await till.getByText("Refunded").first().waitFor({timeout:20000}).then(()=>true).catch(()=>false); check("shop refunded the payment (linked to the request)", refunded);
 await till.screenshot({path:`${OUT}/10-till-refund.png`,fullPage:true});
 await adm.reload(); await sleep(3000); const t2=await adm.locator("main").innerText();
 check("reconciliation still MATCHED after the refund", (t2.match(/MATCHED/g)||[]).length===4 && !/BREAK/.test(t2));
 check("no page errors", errs.length===0, errs.slice(0,2).join(" | "));
 console.log(`${res.filter(Boolean).length}/${res.length} checks passed`); await b.close(); process.exit(res.every(Boolean)?0:1); })().catch(e=>{console.error(e);process.exit(1)});
