import assert from "node:assert/strict";
import { productDescription as text } from "../src/lib/productDescription.mjs";

assert.equal(text("<p>Outdoor Table &amp; Chair</p><p>25&nbsp;per case</p>", "", 100), "Outdoor Table & Chair 25 per case");
assert.equal(text("6 &#215; 2&#x20;L &ndash; 5&deg;C", "", 100), "6 × 2 L – 5°C");
assert.equal(text("1 < 3 and 5 > 2", "", 100), "1 < 3 and 5 > 2");
assert.equal(text("<p>&nbsp;</p>", "Ask sales", 100), "Ask sales");
assert.equal(text("&amp;lt; &unknown; &#99999999;", "", 100), "&lt; &unknown; &#99999999;");
assert.equal(text("<b>abc</b>d", "", 3), "abc");
console.log("Product description text checks passed.");
