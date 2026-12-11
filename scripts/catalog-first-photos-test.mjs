import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setImmediate as tick } from "node:timers/promises";
import test from "node:test";
import sharp from "sharp";
import { compactCatalogPhoto, earlyCatalogPhotos, smallCatalogPhoto, createFirstPhotoCache } from "../api/catalog-first-photos.mjs";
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
  const actual=(await earlyCatalogPhotos(bytes)).data;let time=2_000_000,allow=true;const calls=[];
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    calls.push([url.href,options.headers["If-None-Match"]]);return new Response(bytes,{status:200,headers:{"Content-Type":"image/jpeg",ETag:"own-file","Cache-Control":allow?"public, max-age=300":"no-store"}});
  });
  const lookup=createFirstPhotoCache({now:()=>time,seeds:[{...local,data:wrong,etag:"other-erp",validUntil:time+86400}]});
  assert.equal(lookup(local),undefined);await until(()=>lookup(local)===actual);
  assert.deepEqual(calls[0],["http://erp-site.test/files/wood%20dining%20chair.jpg",undefined]);
  time+=301_000;allow=false;lookup(local);await tick();assert.equal(lookup(local),undefined);
});

test("A stalled supplier leaves a reader for the current ERP's own published photos", async () => {
  const local = { ...product, sku: "ERP", image: "/files/own.jpg" };
  const data = await webp("blue");
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const starts = [];
  const lookup = createFirstPhotoCache({ seeds: [], load: async source => {
    starts.push(String(source.url));
    if (source.url.hostname === "www.rewardhospitality.com.au") await gate;
    return { data };
  } });
  lookup(product); lookup(next); lookup(local, "small");
  try {
    await until(() => lookup(local, "small"));
    assert.equal(starts.length, 2);
    assert(starts.some(url => url.endsWith("/files/own.jpg")));
    assert.equal(lookup(next), undefined);
  } finally { release(); }
  await until(() => lookup(next) === data);
});

test("SSR starts precisely the adjacent filtered/sorted page and hands off available small photos before JavaScript", async () => {
  const groups = ["Tableware", "Other"].map(name => ({name, itemCount: 32}));
  const products = Array.from({length:46}, (_, i) => ({ ...product, sku:"S-"+i, name:"Item "+i,
    category:groups[i % 2].name, image:image.replace("sample", "photo"+i) }));
  const offsets = products.map((_, i) => i);
  const index = { products, groups, departments:[{id:"tools",label:"Tools",itemGroups:["Tableware"]}],
    groupMembers:{Tableware:["Tableware"],Other:["Other"]},departmentCounts:{tools:23},groupCounts:{Tableware:23,Other:23},
    orders:{featured:offsets,name_asc:offsets,name_desc:offsets.toReversed()} };
  const small = await webp("green");
  const lookup = (p, size) => size === "small" ? small : undefined;
  const html = await catalogPreview("/catalog/tools?sort=name_desc",null,null,async()=>({index,expiresAt:Date.now()+15000}),lookup);
  const seed = decode(html);
  const expected = products.filter(p=>p.category==="Tableware").toReversed().slice(12);
  assert.deepEqual(seed.nextPhotoOffers, expected.map(({sku,uom,image})=>({sku,uom,image})));
  for (const p of expected) assert(seed.photoPreviews.some(row=>row.sku===p.sku&&row.image===p.image&&row.data===small));
  assert.equal((html.match(/<article class="product-card"[^>]*>/g)||[]).length,12);
});

test("Verified supplier bootstrap is selected by catalogue identity, origin policy, checksum and expiry", async t => {
  const { buildPhotoSeeds } = await import("./build-catalog-photo-seeds.mjs");
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(tmpdir() + "/catalog-seed-");
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const bytes = await sharp({ create: { width:60,height:30,channels:3,background:"blue" } }).png().toBuffer();
  const file = dir + "/original.png"; await writeFile(file, bytes);
  const now = Date.now();
  const row = { ...product, finalUrl:product.image, file, sha256:createHash("sha256").update(bytes).digest("hex"),
    verifiedAt:new Date(now).toISOString(), cacheControl:"public, max-age=600", etag:"original" };
  const index = {products:[product],departments:[],departmentCounts:{},orders:{featured:[0]}};
  const [seed] = await buildPhotoSeeds([row],[index],now);
  assert.equal(seed.validUntil,now+600_000); assert.equal(seed.etag,"original"); assert(seed.small.startsWith("data:image/webp"));
  for (const invalid of [{sku:"other"},{cacheControl:"private, max-age=600"},{finalUrl:next.image},{verifiedAt:new Date(now-86400000).toISOString()}]) {
    assert.deepEqual(await buildPhotoSeeds([{...row,...invalid}],[index],now),[]);
  }
  await assert.rejects(buildPhotoSeeds([{...row,sha256:"wrong"}],[index],now),/checksum/);
});

test("A reachable supplier renews active preview bytes across the packaged seed deadline without a blank interval", async () => {
  const data = await webp("gold"), small = await smallCatalogPhoto(data);
  const day = 86_400_000;
  let now = 1000, reads = 0;
  const validUntil = now + day;
  const offers = [product, next];
  const lookup = createFirstPhotoCache({ now: () => now,
    seeds: offers.map(p => ({ ...p, validUntil, data, small, etag: p.sku })),
    load: async (_source, prior) => { reads++; return prior; } });
  for (let elapsed = 0; elapsed <= day + 4 * 60_000; elapsed += 4 * 60_000) {
    now = 1000 + elapsed;
    for (const p of offers) assert.equal(lookup(p, "small"), small, "blank at " + elapsed);
    await tick();
  }
  assert(reads > 100);
  assert.equal(lookup({ ...product, image: image.replace("sample","new-release") }, "small"), undefined);
  assert.equal(lookup({ ...product, sku:"NEW" }, "small"), undefined);
});

test("A missing first photo gets a bounded SSR opportunity only for the current environment's local media", async () => {
  const data = await webp("green");
  const local = { ...product, image: "/files/test.jpg" };
  const groups = [{ name:"Tableware", itemCount:1 }];
  function render(row, photoFor, freshness = 12_000) {
    const index = {products:[row], groups, departments:[], departmentCounts:{}, groupCounts:{Tableware:1},
      groupMembers:{Tableware:["Tableware"]}, orders:{featured:[0],name_asc:[0],name_desc:[0]}};
    return catalogPreview("/catalog",null,null,async()=>({index,expiresAt:Date.now()+freshness}),photoFor);
  }
  let ready = false, calls = 0;
  const localPhoto = p => ready && p.image === local.image ? data : undefined;
  localPhoto.isLocal = p => p.image.startsWith("/files/");
  localPhoto.waitFor = async ([p], timeout) => {
    calls++;
    assert.equal(p.image, local.image); assert(timeout > 0 && timeout <= 125);
    ready = true;
  };
  assert((await render(local, localPhoto)).includes('data-catalog-first-photo'));
  assert.equal(calls, 1);
  assert((await render(local, localPhoto)).includes('data-catalog-first-photo')); assert.equal(calls, 1);
  ready = false;
  assert(!(await render(product, localPhoto)).includes('data-catalog-first-photo')); assert.equal(calls, 1);
  assert(!(await render(local, localPhoto, 50)).includes('data-catalog-first-photo')); assert.equal(calls, 1);
  localPhoto.waitFor = async () => {};
  const fallback = await render(local, localPhoto);
  assert(fallback.includes('/api/files/test.jpg?w=480')); assert(!fallback.includes('data-catalog-first-photo'));
  assert(!fallback.includes('data-catalog-inline-card'));
});

test("A cold batch returns finished local bytes while a second local source is still blocked", async () => {
  const data = await webp("blue");
  let finish;
  const gate = new Promise(resolve => { finish = resolve; });
  const local = {...product, image:"/files/fast.jpg"}, slow = {...next, image:"/files/slow.jpg"};
  const cache = createFirstPhotoCache({ seeds:[], load: async source => {
    if (source.url.pathname.endsWith("slow.jpg")) await gate;
    return { data };
  }});
  cache(local, "small"); cache(slow, "small");
  try {
    const start = performance.now();
    await cache.waitFor([local, slow], 900, { partial:true });
    assert(performance.now() - start < 600);
    assert(cache(local, "small")); assert(!cache(slow, "small")); assert(cache.pending(slow));
  } finally { finish(); }
});

test("The first two missing local media use one SSR budget, while ready or supplier-only cards avoid it", async () => {
  const local = { ...product, image: "/files/first.png" };
  const local2 = { ...next, image: "/files/second.jpg" };
  const data = await webp("red");
  const ready = new Set(), calls = [];
  function photos(p) { return ready.has(p.sku) ? data : undefined; }
  photos.isLocal = p => p.image.startsWith("/files/");
  photos.waitFor = async (missing, ms) => {
    calls.push({ skus:missing.map(p=>p.sku), ms });
    for (const p of missing) ready.add(p.sku);
  };
  const render = rows => catalogPreview("/catalog",null,null,async()=>({index:{
    products:rows, groups:[], departments:[], groupMembers:{},departmentCounts:{},groupCounts:{},
    orders:{featured:[0,1], name_asc:[0,1], name_desc:[1,0]}},expiresAt:Date.now()+10000}),photos);
  const markup = await render([local, local2]);
  assert(markup.includes('data-catalog-photo="0"') && markup.includes('data-catalog-photo="1"'));
  assert.equal((markup.match(/data-catalog-inline-card/g) || []).length, 2);
  assert.match(markup, /data-catalog-photo="0"[^>]*decoding="sync"/);
  assert.match(markup, /data-catalog-photo="1"[^>]*decoding="async"/);
  assert.deepEqual(calls[0].skus,[local.sku,local2.sku]);assert(calls[0].ms > 0 && calls[0].ms <= 220);
  await render([local,local2]);assert.equal(calls.length,1);
  ready.delete(local2.sku);await render([local,local2]);assert.deepEqual(calls[1].skus,[local2.sku]);assert(calls[1].ms<=125);
  ready.clear();
  const native = await render([product,next]);
  assert.doesNotMatch(native, /data-catalog-inline-card|decoding="sync"/);
  assert.equal(calls.length,2);
});

test("A first-screen item already queued for the next page overtakes speculative requests", async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const data = await webp("blue");
  const started = [];
  const cache=createFirstPhotoCache({seeds:[],load:async source=>{
    const path=source.url.pathname;started.push(path);
    if(path.endsWith("0.jpg")||path.endsWith("1.jpg")) await gate;
    return {data};
  }});
  const products=Array.from({length:6},(_,i)=>({...product,sku:"LOCAL-"+i,image:"/files/"+i+".jpg"}));
  for (const p of products) cache(p,"small","ahead");
  cache(products[5],"first","screen");cache(products[4],"small","screen");
  await tick();
  assert.deepEqual(started.slice(0,2),["/files/0.jpg","/files/5.jpg"]);
  release();
  await cache.waitFor(products,1500);
  assert.equal(started[2],"/files/4.jpg");
});

test("The bounded decoded pixel buffer preserves orientation, transparent edges and small original dimensions", async () => {
  const rgba = Buffer.alloc(160 * 80 * 4);
  for (let y = 0; y < 80; y++) for (let x = 80; x < 160; x++) {
    const offset = (y * 160 + x) * 4; rgba[offset] = 250; rgba[offset + 3] = 255;
  }
  const original = await sharp(rgba, { raw:{width:160,height:80,channels:4} }).png().toBuffer();
  const decoded = await compactCatalogPhoto(original);
  const pixels = await sharp(Buffer.from(decoded.split(",")[1],"base64")).raw().toBuffer({resolveWithObject:true});
  assert.equal(pixels.info.width,160);assert.equal(pixels.info.height,80);assert.equal(pixels.info.channels,4);
  assert.equal(pixels.data[3],0);assert.equal(pixels.data[(159*4)+3],255);assert(pixels.data[159*4]>235);
  const rotated = await sharp({create:{width:400,height:200,channels:3,background:"blue"}})
    .jpeg().withMetadata({orientation:6}).toBuffer();
  const portrait = await compactCatalogPhoto(rotated);
  const meta = await sharp(Buffer.from(portrait.split(",")[1],"base64")).metadata();
  assert.equal(meta.width,160);assert.equal(meta.height,320);
});

test("Early local pixels preserve alpha, orientation and the two byte budgets, including noisy images", async () => {
  const color = await sharp({ create:{ width:512,height:256,channels:4,background:{r:0,g:100,b:250,alpha:0.4} } }).png().toBuffer();
  const result = await earlyCatalogPhotos(color);
  const decoded = await sharp(Buffer.from(result.data.split(",")[1],"base64")).raw().toBuffer({resolveWithObject:true});
  assert.equal(decoded.info.width,128);assert.equal(decoded.info.height,64);assert.equal(decoded.info.channels,4);
  assert(Math.abs(decoded.data[3] - 102) < 4);
  const pixels=Buffer.alloc(320*320*4);
  let state=7;
  for(let i=0;i<pixels.length;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;pixels[i]=state>>>24;}
  const noisy=await sharp(pixels,{raw:{width:320,height:320,channels:4}}).png().toBuffer();
  const noisyResult=await earlyCatalogPhotos(noisy);
  assert(Buffer.from(noisyResult.data.split(",")[1],"base64").length<=6144);
  assert(Buffer.from(noisyResult.small.split(",")[1],"base64").length<=2048);
  const oriented=await sharp({create:{width:400,height:200,channels:3,background:"green"}}).jpeg().withMetadata({orientation:6}).toBuffer();
  const portrait=await earlyCatalogPhotos(oriented);const meta=await sharp(Buffer.from(portrait.data.split(",")[1],"base64")).metadata();
  assert.equal(meta.width,64);assert.equal(meta.height,128);
});
