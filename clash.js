function main(config) {
  const proxies = Array.isArray(config.proxies) ? config.proxies : [];

  const allNodeNames = proxies
    .map((p) => p && p.name)
    .filter(Boolean)
    .filter((name) => {
      return (
        name !== "DIRECT" &&
        name !== "REJECT" &&
        !name.includes("套餐") &&
        !name.includes("订阅") &&
        !name.includes("到期") &&
        !name.includes("重置") &&
        !name.includes("获取时间") &&
        !name.includes("流量") &&
        name.includes("新加坡")
      );
    });

  const saNodes = allNodeNames.filter((name) => {
    return (
      name.includes("新加坡 01") ||
      name.includes("新加坡 02") ||
      name.includes("新加坡 03")
    );
  });

  // GPT 当前只使用新加坡节点
  const gptNodes = allNodeNames.filter((name) => {
    return (
      name.includes("新加坡")
      // name.includes("日本")
      // name.includes("土耳其") ||
      // name.includes("英国") ||
      // name.includes("韩国") ||
      // name.includes("德国") ||
      // name.includes("美国")
    );
  });

  const safeNOSA = allNodeNames.length > 0 ? allNodeNames : ["DIRECT"];
  const safeSA = saNodes.length > 0 ? saNodes : safeNOSA;
  const safeGPT = gptNodes.length > 0 ? gptNodes : safeNOSA;

  // 保留订阅自带的其他规则集。
  const oldRuleProviders =
    config["rule-providers"] &&
    typeof config["rule-providers"] === "object" &&
    !Array.isArray(config["rule-providers"])
      ? config["rule-providers"]
      : {};

  // 自定义域名由 Mihomo 每小时从 GitHub 更新。只下载规则文本，不执行远程脚本。
  // 下方 payload 是首次启动时的备用快照。正常更新只改仓库 rules/clash 里的 .list。
  const baseURL = "https://raw.githubusercontent.com/harryin777/goFKTGW/main/rules/clash/";
  const remote = (file, payload) => ({
    type: "http",
    behavior: "classical",
    format: "text",
    url: baseURL + file + ".list",
    path: "./ruleset/gofktgw_" + file + ".list",
    interval: 3600,
    proxy: "NOSA",
    payload,
  });

  config["rule-providers"] = {
    ...oldRuleProviders,

    gofktgw_direct: remote("direct", [
      "DOMAIN-SUFFIX,paypal.cn",
    ]),

    gofktgw_x: remote("x", [
      "DOMAIN-SUFFIX,x.com",
      "DOMAIN-SUFFIX,twitter.com",
      "DOMAIN-SUFFIX,t.co",
      "DOMAIN-SUFFIX,twimg.com",
      "DOMAIN-SUFFIX,twvid.com",
      "DOMAIN-SUFFIX,twitter.map.fastly.net",
      "DOMAIN-SUFFIX,twimg.com.akahost.net",
      "DOMAIN-SUFFIX,twimg.co",
      "DOMAIN-SUFFIX,twimg.org",
      "DOMAIN-SUFFIX,twitter.co",
      "DOMAIN-SUFFIX,tweetdeck.com",
      "DOMAIN-SUFFIX,periscope.tv",
      "DOMAIN-SUFFIX,pscp.tv",
      "DOMAIN-SUFFIX,vine.co",
      "DOMAIN-SUFFIX,twitpic.com",
      "DOMAIN-SUFFIX,twttr.com",
      "DOMAIN-SUFFIX,twttr.net",
      "DOMAIN-SUFFIX,twtrdns.net",
      "DOMAIN-SUFFIX,twitter.biz",
      "DOMAIN-SUFFIX,twitter.jp",
      "DOMAIN-SUFFIX,twitterinc.com",
      "DOMAIN-SUFFIX,twittercommunity.com",
      "DOMAIN-SUFFIX,twitterflightschool.com",
      "DOMAIN-SUFFIX,twitteroauth.com",
      "DOMAIN-SUFFIX,twitterstat.us",
      "DOMAIN-SUFFIX,cms-twdigitalassets.com",
      "DOMAIN-SUFFIX,ads-twitter.com",
      "DOMAIN-SUFFIX,tellapart.com",
    ]),

    gofktgw_sa: remote("sa", [
      "DOMAIN-KEYWORD,google",
      "DOMAIN-KEYWORD,accounts",
      "DOMAIN-KEYWORD,myaccount",
      "DOMAIN-KEYWORD,oauth",
      "DOMAIN-KEYWORD,googleapis",
      "DOMAIN-KEYWORD,gstatic",
      "DOMAIN-KEYWORD,gmail",
      "DOMAIN-KEYWORD,youtube",
      "DOMAIN-KEYWORD,ytimg",
      "DOMAIN-KEYWORD,ggpht",
      "DOMAIN-KEYWORD,googlevideo",
      "DOMAIN-SUFFIX,google.com",
      "DOMAIN-SUFFIX,googleapis.com",
      "DOMAIN-SUFFIX,gstatic.com",
      "DOMAIN-SUFFIX,gmail.com",
      "DOMAIN-SUFFIX,youtube.com",
      "DOMAIN-SUFFIX,ytimg.com",
      "DOMAIN-SUFFIX,googlevideo.com",
      "DOMAIN-SUFFIX,ai.google.dev",
      "DOMAIN-KEYWORD,claude",
      "DOMAIN-KEYWORD,anthropic",
      "DOMAIN-SUFFIX,claude.ai",
      "DOMAIN-SUFFIX,claude.com",
      "DOMAIN-SUFFIX,anthropic.com",
    ]),

    gofktgw_gpt: remote("gpt", [
      "DOMAIN-KEYWORD,codex",
      "DOMAIN-KEYWORD,chatgpt",
      "DOMAIN-KEYWORD,gpt",
      "DOMAIN-KEYWORD,openai",
      "DOMAIN-SUFFIX,openai.com",
      "DOMAIN-SUFFIX,chatgpt.com",
      "DOMAIN-SUFFIX,oaistatic.com",
      "DOMAIN-SUFFIX,oaiusercontent.com",
      "DOMAIN-SUFFIX,auth0.com",
      "DOMAIN-SUFFIX,intercom.io",
      "DOMAIN-SUFFIX,intercomcdn.com",
      "DOMAIN-SUFFIX,sentry.io",
      "DOMAIN-SUFFIX,statsigapi.net",
    ]),

    gofktgw_nosa: remote("nosa", [
      "DOMAIN-KEYWORD,futunn",
      "DOMAIN-KEYWORD,paypal",
    ]),

    // 与现有 CN 规则集使用同一来源，每天检查一次 X / Twitter 域名更新
    x_twitter_sa: {
      type: "http",
      behavior: "domain",
      format: "mrs",
      url: "https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo/geosite/twitter.mrs",
      path: "./ruleset/x_twitter_sa.mrs",
      interval: 86400,
      proxy: "NOSA",
    },

    cn_domain: {
      type: "http",
      behavior: "domain",
      format: "mrs",
      url: "https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo/geosite/cn.mrs",
      path: "./ruleset/cn_domain.mrs",
      interval: 86400,
      // 通过普通代理组下载，避免 raw.githubusercontent.com 直连不稳定
      proxy: "NOSA",
    },

    cn_ip: {
      type: "http",
      behavior: "ipcidr",
      format: "mrs",
      url: "https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo/geoip/cn.mrs",
      path: "./ruleset/cn_ip.mrs",
      interval: 86400,
      proxy: "NOSA",
    },
  };

  const customProxyGroups = [
    {
      name: "SA",
      type: "url-test",
      url: "http://cp.cloudflare.com/generate_204",
      interval: 60,
      tolerance: 50,
      proxies: safeSA,
    },
    {
      name: "GPT",
      type: "url-test",
      url: "http://cp.cloudflare.com/generate_204",
      interval: 600,
      tolerance: 200,
      proxies: safeGPT,
    },
    {
      name: "NOSA",
      type: "url-test",
      url: "http://cp.cloudflare.com/generate_204",
      interval: 60,
      tolerance: 50,
      proxies: safeNOSA,
    },

    // 兼容 wegetcloud 原始订阅规则
    {
      name: "🚀 节点选择",
      type: "select",
      proxies: ["NOSA", "GPT", "SA", ...safeNOSA],
    },
    {
      name: "🐟 漏网之鱼",
      type: "select",
      proxies: ["NOSA", "GPT", "SA", ...safeNOSA],
    },
    {
      name: "🎯 全球直连",
      type: "select",
      proxies: ["DIRECT", "NOSA"],
    },
  ];

  // 保留订阅中除上述同名组之外的其他策略组，避免原规则引用的组被删除
  const oldProxyGroups = Array.isArray(config["proxy-groups"])
    ? config["proxy-groups"]
    : [];

  const customGroupNames = new Set(
    customProxyGroups.map((group) => group.name)
  );

  config["proxy-groups"] = [
    ...customProxyGroups,
    ...oldProxyGroups.filter((group) => {
      return (
        group &&
        typeof group.name === "string" &&
        !customGroupNames.has(group.name)
      );
    }),
  ];

  // 依旧从上到下匹配。X 的自定义列表和原有的 MRS 均排在本地规则之前。
  const customRules = [
    "RULE-SET,gofktgw_direct,DIRECT", // PayPal 中国站优先于 accounts、oauth、paypal
    "RULE-SET,gofktgw_x,SA",
    "RULE-SET,x_twitter_sa,SA",

    // 保留原有本地规则和 no-resolve，不依赖远程下载。
    "DOMAIN,localhost,DIRECT",
    "DOMAIN-SUFFIX,localhost,DIRECT",
    "DOMAIN-SUFFIX,local,DIRECT",
    "IP-CIDR,127.0.0.0/8,DIRECT,no-resolve",
    "IP-CIDR6,::1/128,DIRECT,no-resolve",

    "RULE-SET,gofktgw_sa,SA",     // Google、Claude
    "RULE-SET,gofktgw_gpt,GPT",   // OpenAI、ChatGPT、Codex
    "RULE-SET,gofktgw_nosa,NOSA", // futunn、paypal
    "RULE-SET,cn_domain,DIRECT",
    "RULE-SET,cn_ip,DIRECT",
  ];

  // 仅去掉最终 MATCH 和本脚本接管的规则集引用，其余订阅规则按原顺序保留。
  const oldRules = Array.isArray(config.rules) ? config.rules : [];
  const managedRefs = customRules
    .filter((rule) => rule.startsWith("RULE-SET,"))
    .map((rule) => rule.slice(0, rule.lastIndexOf(",") + 1));
  const cleanedOldRules = oldRules.filter((rule) => {
    return (
      typeof rule === "string" &&
      !rule.startsWith("MATCH,") &&
      !managedRefs.some((prefix) => rule.startsWith(prefix))
    );
  });

  config.rules = [
    ...customRules,
    ...cleanedOldRules,
    "MATCH,NOSA",
  ];

  return config;
}
