import { test } from "node:test";
import assert from "node:assert/strict";
import { correctWordNumberingCss } from "../app/lib/word-numbering-css.js";

test("mixed nested numbering retains the parent format and independent list formats", () => {
  const css = `p.word-document-num-1-0:before { content: ""counter(word-document-num-1-0, decimal)"."; }
p.word-document-num-1-1:before { content: ""counter(word-document-num-1-0, lower-alpha)"."counter(word-document-num-1-1, lower-alpha)")"; }
p.word-document-num-2-0:before { content: ""counter(word-document-num-2-0, upper-roman)"."; }
.word-document-wrapper { counter-reset: word-document-num-1-0 2 word-document-num-1-1 0 word-document-num-2-0 0; }`;
  const result = correctWordNumberingCss(css);
  assert.match(result, /num-1-1:before \{ content: ""counter\(word-document-num-1-0, decimal\)/);
  assert.match(result, /counter\(word-document-num-1-1, lower-alpha\)/);
  assert.match(result, /counter\(word-document-num-2-0, upper-roman\)/);
  assert.match(result, /counter-reset: word-document-num-1-0 2 word-document-num-1-1 0 word-document-num-2-0 0/);
  assert.equal(correctWordNumberingCss(result), result);
});

test("ordinary decimal numbering, bullets and non-numbering styles stay intact", () => {
  const css = `p.word-document-num-5-0:before { content: ""counter(word-document-num-5-0, decimal)"."; }
p.word-document-num-6-0 { list-style-type: disc; }
.word-document { font-size: 14pt; }`;
  assert.equal(correctWordNumberingCss(css), css);
});
