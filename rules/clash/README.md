# Clash Verge Rev 自动更新规则

首次使用时，打开 [clash.js](https://raw.githubusercontent.com/harryin777/goFKTGW/main/clash.js)，用全部内容替换原来那一份扩展脚本，保存并启用。保留机场订阅，在规则模式下使用。无需另建订阅，也无需同时启用两份脚本。

## 日常维护

只修改本目录的 `.list` 文件并提交到 `main`。Mihomo 通过 NOSA 每 3600 秒检查一次这五个列表，下载内容是规则文本。机场提供的节点和订阅地址留在客户端。小火箭的 `sward_V2.conf` 与这里独立维护。

| 匹配顺序 | 列表或配置 | 策略 | 更新方式 |
| --- | --- | --- | --- |
| 1 | [direct.list](direct.list) | DIRECT | 每小时，优先级最高，包括 PayPal 中国站 |
| 2 | [x.list](x.list) | SA | 每小时，X 和 Twitter |
| 3 | x_twitter_sa | SA | 原有 MetaCubeX MRS，每天 |
| 4 | 本地地址、回环 IPv4 和 IPv6 | DIRECT | 固定在脚本中 |
| 5 | [sa.list](sa.list) | SA | 每小时，Google 和 Claude |
| 6 | [gpt.list](gpt.list) | GPT | 每小时，OpenAI、ChatGPT、Codex |
| 7 | [nosa.list](nosa.list) | NOSA | 每小时，futunn 和 paypal |
| 8 | cn_domain、cn_ip | DIRECT | 原有 MetaCubeX MRS，每天 |
| 9 | 机场原规则、最终 MATCH | 原策略、最终 NOSA | 来自原订阅和扩展脚本 |

每行写一个 Mihomo `classical` 文本匹配条件，如 `DOMAIN-SUFFIX,example.org` 或 `DOMAIN-KEYWORD,example`。策略由列表所在位置决定，行末不要再加策略名。以 `#` 开头的行会被忽略。跨列表迁移时，同时删除旧条目，并检查是否有更早的关键词或后缀先命中。五个列表会独立刷新。

在规则集页面查找 `gofktgw_` 前缀，可以确认新列表是否加载，也可以手动刷新。支持 HTTP 规则集备用内容的内核在首次下载失败且无缓存时，可使用脚本内的初始 `payload` 快照。远程列表会替换备用内容，日常调整不需要同步编辑快照。

策略组、节点筛选、测速方式和规则集之间的先后顺序由本地脚本决定。改动这些设置需要重新加载相应脚本。修改远程列表只影响新的连接。
