import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setImmediate as tick } from "node:timers/promises";
import test from "node:test";
import sharp from "sharp";
import { compactCatalogPhoto, smallCatalogPhoto, createFirstPhotoCache } from "../api/catalog-first-photos.mjs";
import { catalogPreview } from "../api/catalog-preview.mjs";

const image = "https://www.rewardhospitality.com.au/Images/ProductImages/Medium/sample.jpg";
const product = { sku: "TEST-1", uom: "Each", category: "Tableware", name: "Plate", image };
const next = { ...product, sku: "TEST-2", image: image.replace("sample", "other") };
const decode = text => JSON.parse(text.match(/<template id="catalog-initial-data">([\s\S]+)<\/template>/)[1]
  .replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
const webp = async color => compactCatalogPhoto(await sharp({ create: { width: 500, height: 500, channels: 3, background: color } }).png().toBuffer());
const until = async condition => {
  for (let count = 0; count < 150; count++) { if (condition()) return; await new Promise(resolve => setTimeout(resolve, 3)); }
  assert.fail("Background photo preparation did not finish");
};

test("SSR cards carry their own bounded pictures, with each embedded body referenced from the seed", async () => {
  const first = await webp("orange"), second = await webp("green");
  const meta = await sharp(Buffer.from(first.split(",")[1], "base64")).metadata();
  assert.equal(meta.format, "webp"); assert.equal(meta.width, 320);
  assert.ok(Buffer.from(first.split(",")[1], "base64").length <= 6144);
  const index = {
    products: [product, next], orders: { featured: [1,0], name_asc: [0,1], name_desc: [1,0] },
    groups: [{ name:"Tableware", itemCount: 2 }], departments: [{ id:"tools", label:"Tools", itemGroups:["Tableware"] }],
    groupMembers: {Tableware:["Tableware"]}, departmentCounts:{tools:2}, groupCounts:{Tableware:2}
  };
  const tiny = [await smallCatalogPhoto(first), await smallCatalogPhoto(second)];
  for (const data of tiny) {
    const body = Buffer.from(data.split(",")[1], "base64");
    assert.ok(body.length <= 2048);
    assert.equal((await sharp(body).metadata()).width, 160);
  }
  const photos = (p, size) => {
    if (p.sku === product.sku && p.image === image) return size === "small" ? tiny[0] : first;
    if (p.sku === next.sku && p.image === next.image) return size === "small" ? tiny[1] : second;
  };
  const html = path => catalogPreview(path, null, null, async()=>({index, expiresAt:Date.now()+12_000}), photos);
  for (const [path,current,inline,alternate] of [["/catalog",product,first,next],["/catalog/tools",next,second,product]]) {
    const markup=await html(path), seed=decode(markup);
    const tags=[...markup.matchAll(/<img\s+[^>]+>/g)].map(m=>m[0]);
    assert(tags[0].includes('src="'+inline+'"') && !tags[0].includes("srcset="));
    assert.equal(markup.split(inline).length-1,1);
    assert(tags[0].includes("data-catalog-first-photo"));
    assert(tags[1].includes('data-catalog-photo="1"') && tags[1].includes(photos(alternate,"small")));
    assert.deepEqual(seed.photoPreviews, [
      {sku:current.sku, image:current.image, card:0},
      {sku:alternate.sku, image:alternate.image, card:1}
    ]);
  }
  const fallback=await catalogPreview("/catalog",null,null,async()=>({index,expiresAt:Date.now()+5000}),()=>undefined);
  assert(!fallback.includes("data-catalog-first-photo"));assert(fallback.includes('src="'+image+'"'));
});

test("A re-ranked new offer prepares off the request path, with no reuse across a change of published SKU or source", async () => {
  const photo = await webp("green");let finish;const gate = new Promise(resolve => { finish = resolve; });
  let loads=0;
  const lookup = createFirstPhotoCache({ seeds:[], load:async()=>{loads++;return gate;} });
  assert.equal(lookup(product), undefined); assert.equal(lookup(product), undefined);
  await tick();assert.equal(loads,1);finish({data:photo});await until(()=>lookup(product)===photo);
  assert.equal(lookup({...product, sku:"OTHER"}),undefined);
  assert.equal(lookup({...product, image:next.image}),undefined);
  assert.equal(lookup({...product, image:"https://unapproved.test/photo.png"}),undefined);
  assert.equal(lookup({...product, image:"/private/files/other"}),undefined);
});

test("Cold expired seeds validate before use; source changes and withdrawals replace or discard their bytes", async t => {
  let time=1_000_000, status=304, version="1";
  const old=await webp("orange"), newer=await sharp({create:{width:80,height:80,channels:3,background:"blue"}}).png().toBuffer();
  const requests=[];
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    requests.push([String(url),options.headers["If-None-Match"]]);
    return new Response(status===200?newer:null,{status,headers:{"Content-Type":"image/png",ETag:version}});
  });
  const lookup=createFirstPhotoCache({now:()=>time,seeds:[{...product,data:old,validUntil:time-1,etag:"1"}]});
  assert.equal(lookup(product),undefined);await until(()=>lookup(product)===old);assert.equal(requests[0][1],"1");
  status=503;time+=301_000;assert.equal(lookup(product),old);await tick();assert.equal(lookup(product),old);
  time+=300_001;assert.equal(lookup(product),undefined);await tick();
  status=200;version="2";time+=61_000;assert.equal(lookup(product),undefined);
  await until(()=>{const data=lookup(product);return data&&data!==old;});
  const changed=lookup(product);assert.equal(createHash("sha256").update(changed).digest("hex"),createHash("sha256").update(await compactCatalogPhoto(newer)).digest("hex"));
  status=410;time+=301_000;lookup(product);await tick();assert.equal(lookup(product),undefined);
});

test("Relative ERP sources are verified in their own environment and a no-store origin withdraws the cached thumbnail", async t => {
  const priorBase=process.env.ERPNEXT_BASE_URL;
  process.env.ERPNEXT_BASE_URL="http://erp-site.test";
  t.after(()=>{if(priorBase===undefined)delete process.env.ERPNEXT_BASE_URL;else process.env.ERPNEXT_BASE_URL=priorBase;});
  const local={...product,image:"/files/wood dining chair.jpg"},wrong=await webp("red");
  const bytes=await sharp({create:{width:160,height:160,channels:3,background:"blue"}}).jpeg().toBuffer();
  const actual=await compactCatalogPhoto(bytes);let time=2_000_000,allow=true;const calls=[];
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    calls.push([url.href,options.headers["If-None-Match"]]);return new Response(bytes,{status:200,headers:{"Content-Type":"image/jpeg",ETag:"own-file","Cache-Control":allow?"public, max-age=300":"no-store"}});
  });
  const lookup=createFirstPhotoCache({now:()=>time,seeds:[{...local,data:wrong,etag:"other-erp",validUntil:time+86400}]});
  assert.equal(lookup(local),undefined);await until(()=>lookup(local)===actual);
  assert.deepEqual(calls[0],["http://erp-site.test/files/wood%20dining%20chair.jpg",undefined]);
  time+=301_000;allow=false;lookup(local);await tick();assert.equal(lookup(local),undefined);
});
