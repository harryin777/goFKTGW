// Run from the repository root with node --test tests/test_clash.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const main = vm.runInNewContext(fs.readFileSync(path.join(root, "clash.js"), "utf8") + "\nmain");
const run = config => JSON.parse(JSON.stringify(main(config)));

test("lists are independent HTTP classical text providers in the original order", () => {
  const result = run({
    "rule-providers": { preserved: { type: "file", path: "vendor.list" } },
    rules: ["RULE-SET,cn_domain,NOSA", "RULE-SET,preserved,DIRECT", "MATCH,REJECT"],
  });
  const providers = result["rule-providers"];
  assert.equal(providers.preserved.path, "vendor.list");
  assert.deepEqual(result.rules, [
    "RULE-SET,gofktgw_direct,DIRECT",
    "RULE-SET,gofktgw_x,SA",
    "RULE-SET,x_twitter_sa,SA",
    "DOMAIN,localhost,DIRECT",
    "DOMAIN-SUFFIX,localhost,DIRECT",
    "DOMAIN-SUFFIX,local,DIRECT",
    "IP-CIDR,127.0.0.0/8,DIRECT,no-resolve",
    "IP-CIDR6,::1/128,DIRECT,no-resolve",
    "RULE-SET,gofktgw_sa,SA",
    "RULE-SET,gofktgw_gpt,GPT",
    "RULE-SET,gofktgw_nosa,NOSA",
    "RULE-SET,cn_domain,DIRECT",
    "RULE-SET,cn_ip,DIRECT",
    "RULE-SET,preserved,DIRECT",
    "MATCH,NOSA",
  ]);
  const caches = new Set();
  for (const key of ["direct", "x", "sa", "gpt", "nosa"]) {
    const p = providers["gofktgw_" + key];
    assert(!("payload" in p), key + " must use only the remote list and its cache");
    assert.equal(p.path, "./ruleset/gofktgw_" + key + ".list");
    assert.deepEqual([p.type, p.behavior, p.format, p.proxy, p.interval],
      ["http", "classical", "text", "NOSA", 3600]);
    const file = "rules/clash/" + key + ".list";
    assert.equal(p.url, "https://raw.githubusercontent.com/harryin777/goFKTGW/main/" + file);
    assert(!caches.has(p.path), "duplicate cache " + p.path);
    caches.add(p.path);
    const seen = new Set();
    for (const line of fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/)) {
      const rule = line.trim();
      if (!rule || rule.startsWith("#")) continue;
      assert.match(rule, /^DOMAIN(?:-SUFFIX|-KEYWORD)?,[^,\s]+$/, file + " " + rule);
      assert(!seen.has(rule), "duplicate in " + file + " " + rule);
      seen.add(rule);
    }
  }
  for (const key of ["x_twitter_sa", "cn_domain", "cn_ip"]) {
    const p = providers[key];
    assert.deepEqual([p.format, p.interval, p.proxy], ["mrs", 86400, "NOSA"]);
  }
});

test("Singapore selection, fallback and other subscription groups", () => {
  const groups = names => run({
    proxies: names.map(name => ({ name })),
    "proxy-groups": [{ name: "SA" }, { name: "vendor" }],
  })["proxy-groups"];
  const a = groups(["新加坡 01", "新加坡 04", "新加坡 02 到期", "日本 01", "DIRECT"]);
  assert.deepEqual(a[0].proxies, ["新加坡 01"]);
  assert.deepEqual(a[1].proxies, ["新加坡 01", "新加坡 04"]);
  assert.deepEqual(a[2].proxies, a[1].proxies);
  assert.deepEqual(a.slice(0, 3).map(p => [p.name, p.interval, p.tolerance]),
    [["SA", 60, 50], ["GPT", 600, 200], ["NOSA", 60, 50]]);
  assert.deepEqual(a.slice(3).map(p => p.name), ["🚀 节点选择", "🐟 漏网之鱼", "🎯 全球直连", "vendor"]);
  assert.deepEqual(groups(["新加坡 04"])[0].proxies, ["新加坡 04"]);
  assert.deepEqual(groups(["日本 01"])[0].proxies, ["DIRECT"]);
});
