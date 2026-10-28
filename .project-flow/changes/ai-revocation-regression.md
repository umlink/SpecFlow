# BE-22 在途AI与真实业务撤权组合回归

## 目标与边界

关联REQ-005/006/011、B-01/05/07/09/10、AC-093/097，验证已自测的AI与需求删除/组织停用/成员移除在真实HTTP和MySQL下组合执行。仅替换外部模型Provider为可控暂停桩；不改工作项/Workspace业务规则。

## 行为与验收

模型发送后暂停：真实DELETE需求使请求同事务失效，迟到草稿不交付，旧创建/生成/确认键不能泄露已删正文或建任务；平台真实停用并恢复组织不复活原周报请求；Owner通过真实成员移除接口撤销普通发起人资格，迟到周报不保存/不通知，原账号仍正常。三种场景均保留供应商实际usage，不重复累计。

## 契约与数据影响

无接口/迁移变更。夹具仅创建独立测试租户/账号/配置，清理限定自身ID；状态动作走生产Controller/Service/事务实现。

## 最小任务

三种暂停Provider竞态 → 定向真实HTTP/DB回归及JSON证据 → 根交付单独计入BE-22，不能混入已启动全集报告。

## 验证结果

定向真实Fastify/MySQL三场景3/3通过，JSON报告success=true、failedSuites=0，场景时间合计16.77s；TypeScript、目标ESLint与Prettier通过。原始结果见[evidence](../evidence/ai-revocation-regression-results.json)，边界/断言及文件hash见[validation](../evidence/ai-revocation-regression-validation.json)。初轮仅afterAll遗漏平台操作tenantId=null审计的actor外键，已修为自身tenant/actor范围清理并清除该次专属fixture后复跑通过。业务实现没有修改；此结果独立于已启动的根总suite统计，不合并冒充其覆盖。
