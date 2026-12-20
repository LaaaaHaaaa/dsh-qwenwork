# Third-party notices

## dsh-qwenwork-connect

- Project: `dsh-qwenwork-connect`
- Author: AaIchhe
- License: MIT
- Repository: https://github.com/AlaIchhe/dsh-qwenwork-connect

`vendor/dsh-qwenwork-connect/` 内嵌该项目的协议层、运行时与界面实现（已改插件标识与路由前缀，
并作为本插件的基础代码）。原始项目版权归其作者所有，按 MIT 许可使用与再分发。

## AI-generated / modified code

`src/account-pool.js` 的自动选号排序思路参考了
[`dingminhua/dsh-connect-workbuddy`](https://github.com/dingminhua/dsh-connect-workbuddy)
的 `rankPool` 规则（按可用性、即将过期积分、余额、凭据新鲜度排序）；实现为面向千问办公
钱包结构的独立代码。
