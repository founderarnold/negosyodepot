import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const port=Number(process.env.HUB_OPERATOR_TEST_PORT||3223),target=process.env.HUB_OPERATOR_TEST_URL?.replace(/\/$/,"")||`http://127.0.0.1:${port}`;
const chromePath=process.env.CHROME_PATH||(process.platform==="win32"?"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe":undefined);
const assert=(condition,message)=>{if(!condition)throw new Error(message)},wait=ms=>new Promise(r=>setTimeout(r,ms));let server;
async function waitForServer(){for(let i=0;i<150;i++){try{if((await fetch(target)).status<500)return}catch{}await wait(400)}throw new Error(`Timed out waiting for ${target}`)}
if(!process.env.HUB_OPERATOR_TEST_URL){const nextBin=import.meta.resolve("next/dist/bin/next").replace(/^file:\/\//,"").replace(/^\/(.:\/)/,"$1");server=spawn(process.execPath,[nextBin,"dev","--hostname","127.0.0.1","--port",String(port)],{cwd:process.cwd(),env:{...process.env,NEXT_TELEMETRY_DISABLED:"1"},stdio:"ignore"});await waitForServer()}

const emptyDashboard=()=>({requests:[],reservations:[],ledger:[],thresholds:[],shipments:[],fees:[],payments:[],reconciliations:[],documents:[],notifications:[],messages:[],paymentConfirmations:[],handoffs:[]});
const fixture=status=>({ok:true,profile:[{field_name:"display_name",field_value:"Synthetic Hub Owner",source_version:"flame-v4"}],organizations:[{id:"8a111111-1111-4111-8111-111111111111",display_name:"Synthetic Hub",organization_type:"hub",status:"active"}],applications:[],application:{id:"8b111111-1111-4111-8111-111111111111",organization_id:"8a111111-1111-4111-8111-111111111111",reference_number:"FBM-HUB-001",status},facility:{storage_types:[],equipment:[],capabilities:[],operating_hours:{},capacity_bands:{}},areas:[],evidence:[],draft:{current_step:1,draft_version:1},reviews:[],hubLocation:null,catalog:[],transactions:[],dashboard:emptyDashboard(),reviewQueue:[],reviewDetail:null,applicationComplete:false});
const publicProfile={public_slug:"synthetic-reviewed-hub",display_name:"Reviewed Synthetic Hub",public_location:"Quezon City",coverage_summary:[{level:"city_municipality",name:"Quezon City"}],hours_summary:{opens:"08:00",closes:"18:00"},storage_types:["ambient"],equipment_summary:["Shelving"],services:["receiving","storage"],safety_summary:"Reviewed controls",exclusions:"Regulated goods",current_availability:"available"};

const browser=await chromium.launch({executablePath:chromePath,headless:true});
try{
  for(const width of [390,1280]){
    const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:"block"}),page=await context.newPage(),data=fixture("draft");let saveCount=0;
    await page.route("**/api/me",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({enabled:true,signedIn:true,member:{name:"Synthetic Hub Owner"}})}));
    await page.route(new RegExp("/api/fulfillment/hub-operator/public$"),r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,profiles:[publicProfile]})}));
    await page.route(new RegExp("/api/fulfillment/hub-operator$"),async r=>{if(r.request().method()==="GET")return r.fulfill({status:200,contentType:"application/json",body:JSON.stringify(data)});const body=r.request().postDataJSON();if(body.action==="saveDraft"){saveCount++;await wait(150);data.draft.current_step=body.currentStep;data.draft.draft_version++;return r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,confirmed:true,nextDraftVersion:data.draft.draft_version})})}if(body.action==="submit"){if(!body.confirmAccurate)return r.fulfill({status:428,contentType:"application/json",body:JSON.stringify({error:"submission_confirmation_required"})});data.application.status="submitted";return r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,confirmed:true,referenceNumber:"FBM-HUB-001",status:"submitted"})})}return r.fulfill({status:400,contentType:"application/json",body:'{"error":"unexpected"}'})});
    await page.goto(`${target}/#/fulfillmentbymsmes/hubs`,{waitUntil:"domcontentloaded"});
    await page.getByRole("heading",{level:1,name:"Present real operating capacity for review."}).waitFor();
    await page.getByText("Synthetic Hub Owner").waitFor();
    assert(await page.getByText("Reviewed Synthetic Hub").count()===1,`${width}px: reviewed public profile missing`);
    assert(!(await page.getByText(/exact private address/i).count()),`${width}px: private address leaked into public profile`);
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);assert(overflow===0,`${width}px: ${overflow}px document overflow`);
    const violations=(await new AxeBuilder({page}).analyze()).violations.filter(v=>["serious","critical"].includes(v.impact));assert(!violations.length,`${width}px accessibility: ${violations.map(v=>`${v.id} (${v.nodes.map(n=>n.target.join(" ")).join(";")})`).join(",")}`);
    await page.getByRole("button",{name:"Save draft and continue"}).click();assert(!(await page.getByRole("heading",{name:"Facility control and requested coverage"}).count()),`${width}px advanced before confirmation`);await page.getByRole("heading",{name:"Facility control and requested coverage"}).waitFor();
    await page.getByRole("button",{name:"Add coverage area"}).click();assert(await page.locator("[data-hub-area]").count()===2,`${width}px add coverage duplicated rows`);assert(saveCount===1,`${width}px incorrect save count`);
    await page.getByRole("button",{name:"Review & submit"}).click();await page.getByText("Submission is not approval.").waitFor();const submit=page.getByRole("button",{name:"Submit for review"});await submit.click();await page.getByText(/Submission stopped: Submission Confirmation Required/).waitFor();await page.locator("#hubSubmitConfirm").check();await submit.click();await page.getByText(/Submitted with reference/).waitFor();assert(!(await page.getByText(/^Approved$/).count()),`${width}px submitted shown approved`);
    await context.close();
  }

  const context=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:"block"}),page=await context.newPage(),approved=fixture("approved_for_pilot");approved.hubLocation={id:"8c111111-1111-4111-8111-111111111111"};approved.catalog=[{id:"9a111111-1111-4111-8111-111111111111",title:"Projected Product",image_urls:["data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="],catalog_version:5,price_version:8,marketplace_sku_links:[{id:"9b111111-1111-4111-8111-111111111111",merchant_sku:"PROJ-1",commercial_price_minor:25000,inventory_version:13}]}];
  await page.route("**/api/me",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({enabled:true,signedIn:true,member:{name:"Synthetic Hub Owner"}})}));
  await page.route(new RegExp("/api/fulfillment/hub-operator/public$"),r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,profiles:[]})}));await page.route(new RegExp("/api/fulfillment/hub-operator$"),r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify(approved)}));
  await page.goto(`${target}/#/fulfillmentbymsmes/hubs`,{waitUntil:"domcontentloaded"});await page.getByRole("heading",{name:"Request eligible products from brand owners"}).waitFor();await page.getByText("Catalog v5 · Price v8").waitFor();await page.getByText(/₱250 · Inventory v13/).waitFor();assert(await page.getByLabel("Intended use").count()===1,"intended-use request control missing");await context.close();

  console.log("Hub-operator UI passed: private application, confirmed progression, coverage warning, public-safe profile, catalog snapshots, accessibility, and responsive states.");
}finally{await browser.close();server?.kill()}
