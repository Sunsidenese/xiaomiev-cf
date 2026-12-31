# 现有 Worker 的生产部署

`production` 是生产分支。`main` 用于跟踪上游。合并上游改动前，检查同步逻辑、登录处理、数据表结构和构建命令。仅将审核过的变更合入 `production`。

## Cloudflare Workers Builds

1. 在现有 `xiaomiev-cf` Worker 的构建设置中选择本仓库，生产分支选择 `production`，根目录使用仓库根目录。关闭其他分支的预览构建。
2. 在构建环境中将 `D1_DATABASE_ID` 设为当前 `DB` 所绑定的 `xiaomiev-cf-db` 的 UUID。使用 Cloudflare 托管的部署凭据。运行时密钥保留在 Worker 的 Secrets 中。
3. 构建命令填写 `node scripts/prepare-production.mjs`，部署命令填写 `npx wrangler deploy --config wrangler.production.toml --keep-vars`。构建脚本只生成 Git 忽略的临时配置，不读取业务数据。
4. 部署后检查 `DB`、`ASSETS`、每小时整点任务、登录页和导出接口的访问控制。核对历史记录数和同步进度。

常规升级不运行初始化部署脚本、密码重置脚本或数据库迁移。若上游引入新的数据表变更，先单独审核并准备恢复点。回退代码时在原 Worker 的部署历史中选择上一个已验证版本，保留数据库和原有密钥。
