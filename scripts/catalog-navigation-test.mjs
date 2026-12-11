import assert from "node:assert/strict";
import { catalogActionPath, catalogRouteMap, catalogUrl, parseCatalogLocation, resolveCatalogSelection, slugify } from "../src/lib/catalogNavigation.mjs";
import express from "express";
import { catalogRouteMap as serverRoutes, installPublicNavigation } from "../api/public-navigation.mjs";

const groups = ["Cleaning", "Floor Care", "Steam & Soap", "Glasses", "Empty subgroup", "Hidden"].map(name =>
  ({ name, itemCount: name === "Empty subgroup" ? 0 : 8, showOnStorefront: name !== "Hidden" }));
const departments = [{ id: "cleaning", label: "Housekeeping", itemGroups: ["Floor Care", "Floor Care", "Steam & Soap", "Empty subgroup"] },
  { id: "unstocked", label: "Unstocked", itemGroups: [] }];
const map = catalogRouteMap(groups, departments);
const pick = (url, routes = map) => resolveCatalogSelection(routes, url);
assert.equal(slugify("  Steam & Soap! "), "steam-and-soap");
for (const [path, departmentId, category, categories] of [
  ["/", "", "", ""], ["/catalog/", "", "", ""], ["/catalog?q=steam", "", "", ""],
  ["/catalog/cleaning", "cleaning", "", "Floor Care,Steam & Soap,Empty subgroup"],
  ["/catalog/floor-care", "", "Floor Care", ""], ["/catalog/cleaning/floor-care", "cleaning", "Floor Care", ""],
  ["/catalog/cleaning/steam-and-soap?q=test", "cleaning", "Steam & Soap", ""], ["/catalog/empty-subgroup", "", "Empty subgroup", ""]
]) {
  const selected=pick(path);
  assert.ok(selected, path);
  assert.deepEqual([selected.departmentId, selected.category, selected.categories],[departmentId,category,categories],path);
}
for (const bad of ["/catalog/cleaning/glasses", "/catalog/missing", "/catalog/unstocked", "/catalog/hidden", "/catalog/cleaning/not-published",
  "/catalog/cleaning/floor-care/more", "/catalog//floor-care", "/account"]) assert.equal(pick(bad),null,bad);
assert.equal(pick("/catalog/products",catalogRouteMap([{name:"Products",itemCount:9}],[])),null);
assert.equal(pick("/catalog/internal",catalogRouteMap([{name:"Internal",parent:"Freight",itemCount:9}],[])),null);
const legacy = serverRoutes([...groups,{name:"Products",showOnStorefront:true,itemCount:2}],departments);
assert.equal(legacy.get("/catalog/products").selectable,false);
assert.equal(pick("/catalog/products",legacy),null);
assert.equal(pick("/catalog/cleaning",legacy).departmentId,"cleaning");

const from="/catalog/cleaning/floor-care?q=mop&sort=name_desc&page=2";
for (const [url,action,next] of [
  [from,{type:"group",name:"Floor Care"},from],
  ["/catalog/cleaning?page=2&q=paper",{type:"department",id:"cleaning"},"/catalog/cleaning?page=2&q=paper"],
  [from,{type:"department",id:"cleaning"},"/catalog/cleaning?q=mop&sort=name_desc"],
  [from,{type:"group",name:"Glasses",search:""},"/catalog/glasses?sort=name_desc"],
  [from,{type:"all"},"/catalog?q=mop&sort=name_desc"],
  [from,{type:"all",search:""},"/catalog?sort=name_desc"],
  [from,{type:"clear"},"/catalog"], ["/catalog",{type:"clear"},"/catalog"],
  ["/",{type:"search",value:"steam cleaner"},"/?q=steam+cleaner"],
  ["/catalog/cleaning?page=2",{type:"sort",value:"featured"},"/catalog/cleaning?page=2"],
  ["/catalog/cleaning?page=2",{type:"sort",value:"popular"},"/catalog/cleaning?sort=popular"],
  [from,{type:"group",name:"Unpublished"},null], [from,{type:"department",id:"unstocked"},null],
  [from,{type:"page",value:0},null],["/account",{type:"all"},null],["/catalog?page=2",{type:"sort",value:"invalid"},null]
]) assert.equal(catalogActionPath(map,url,action),next,url+JSON.stringify(action));
assert.equal(catalogActionPath(null,"/",{type:"department",id:"cleaning"}),"/catalog/cleaning");
assert.equal(catalogActionPath(null,"/catalog/cleaning",{type:"group",name:"Floor Care",departmentId:"cleaning"}),"/catalog/cleaning/floor-care");
const nested="/catalog/cleaning/floor-care?page=2";
const seed={documentPath:nested,...map.get("/catalog/cleaning/floor-care")};
assert.equal(resolveCatalogSelection(null,nested,seed).category,"Floor Care");
assert.equal(resolveCatalogSelection(null,"/catalog/cleaning/floor-care",seed),null);
assert.equal(resolveCatalogSelection(null,nested,{...seed,category:"Glasses"}),null);
assert.equal(resolveCatalogSelection(new Map(),nested,seed),null);
assert.equal(parseCatalogLocation(nested).page,2);
assert.equal(parseCatalogLocation("/catalog/cleaning/floor-care/more"),null);
const changed=catalogActionPath(map,nested,{type:"department",id:"cleaning"});
assert.equal(changed,"/catalog/cleaning");
for (const url of [nested,changed,nested]) {
  const state=parseCatalogLocation(url);
  assert.equal(catalogUrl(state.pathname,state.search,state.sort,state.page),url);
  assert.equal(pick(url).category,url===nested?"Floor Care":"");
}
const app=express();
let publicPaths=[];
installPublicNavigation(app, async () => [], async () => publicPaths);
const server=app.listen(0,"127.0.0.1");
try {
  await new Promise(resolve => server.once("listening",resolve));
  const url="http://127.0.0.1:" + server.address().port + "/catalog/newly-published";
  assert.equal((await fetch(url)).status,404);
  publicPaths=["/catalog/newly-published"];
  assert.equal((await fetch(url)).headers.get("x-accel-redirect"),"/__catalog_shell");
  publicPaths=[];
  assert.equal((await fetch(url)).status,404);
} finally {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
console.log("Shared catalog route selection, idempotent navigation and history round trips passed.");
