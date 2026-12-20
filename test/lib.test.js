import { test } from "node:test";
import assert from "node:assert/strict";
import { fenced, parseJsonLoose, shortModel, withHarness } from "../public/lib.js";

test("fenced extracts tagged blocks", () => {
  assert.equal(fenced("hi\n```json\n{\"a\":1}\n```", "json"), '{"a":1}');
  assert.equal(fenced("x\n```html\n<!doctype html><p>ok</p>\n```\n", "html"), "<!doctype html><p>ok</p>");
});

test("fenced falls back to raw json and html", () => {
  assert.equal(fenced('Sure: {"checks":[]} done', "json"), '{"checks":[]}');
  assert.equal(fenced("Here you go <!DOCTYPE html><html></html>", "html"), "<!DOCTYPE html><html></html>");
  assert.equal(fenced("nothing", "html"), null);
});

test("parseJsonLoose strips comments and trailing commas", () => {
  const raw = `{
    // plan
    "title": "Hi", /* inline */
    "checks": [
      {"name": "a", "js": "x // not a comment, /* keep */"},
    ],
    "url": "https://example.com/*x*/",
  }`;
  assert.deepEqual(parseJsonLoose(raw), {
    title: "Hi",
    checks: [{ name: "a", js: "x // not a comment, /* keep */" }],
    url: "https://example.com/*x*/",
  });
  assert.deepEqual(parseJsonLoose('{"a":[1,2,]}'), { a: [1, 2] });
  assert.throws(() => parseJsonLoose(null));
  assert.throws(() => parseJsonLoose('{"a":'));
});

test("shortModel strips account prefixes", () => {
  assert.equal(shortModel("accounts/fireworks/routers/kimi-k3p1-pro-ultrafast"), "kimi-k3p1-pro-ultrafast");
  assert.equal(shortModel("glm-5p3"), "glm-5p3");
});

test("withHarness injects right after <head>", () => {
  const out = withHarness("<html><head><title>t</title></head></html>");
  assert.match(out, /^<html><head><script>/);
  assert.ok(withHarness("<p>x</p>").startsWith("<script>"));
});
