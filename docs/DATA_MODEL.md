# ONE MVP 数据模型

## 2026-11-10 外部成果的证据维度

按[外部接口交付契约](EXTERNAL-DELIVERY-CONTRACT-20261110.md)，完整 ONE 成果、外部成功回执和后台检查分别持久化。沿用现有私有操作、TaskStep、WorkRun 和结果消息，所有证据绑定 Workspace、用户、operation、checkpoint、源成果摘要和目标。通知使用原结果版本去重。

成功回执完成外部写入的交付事实。后台检查保存覆盖完整、确切缺失或暂无法判断，以及源块位置、计数、时间、重试次数与期限。诊断公开安全摘要，原稿仅在原所有者任务结果中访问，凭证与完整上游错误不进入公开投影。

旧 receipt 的原始摘要、比较版本、写入状态和历史检查结果保持原义。当前完成投影可以采用已证明的交付事实，独立检查失败不会改写已确认的交付。具体字段以服务端类型及公开 API 白名单为准，本节不新增数据库迁移或知识平台全文同步。

> 状态：关系存储生产基线已存在；2026-09-14 本轮本地变更待发布，新增 `002-chat-operations.sql` 待执行。此文不代表生产已迁移。

## 已有核心对象

### `users`

`id`、`username`、`password_hash`、`role`、`default_workspace_id`、`enabled`、时间戳。

本轮增加可选 `profile` JSON：`workspaceId`、`displayName`、`onboarding` 和 `updatedAt`。`onboarding` 保存首次称呼时间、知识步骤选择（pending/connected/skipped）、步骤时间、完成时间。称呼不修改唯一用户名；引导按账号持久化，不按浏览器或 U 盘重复。资料修改必须验证启用账号、默认 Workspace、有效 Membership 和在场 Key。此字段复用已有用户记录，不新增资料表。

### `workspaces`

租户根：`id`、`name`、`slug`、`status`、时间戳。

### `workspace_members`

`workspace_id`、`user_id`、`role`，唯一约束 `(workspace_id, user_id)`。

### `knowledge_connections`

- `id`、`workspace_id`、`provider`；
- `status`：`pending | connected | error | revoked`；
- `client_id`、`encrypted_api_key`；
- `credential_expires_at`、`last_checked_at`、`last_error`；
- 时间戳。

`provider_space_id/name` 仅作为旧数据兼容字段，不再是首版全局召回的前提。

### `retrieval_logs`

`workspace_id`、`user_id`、`conversation_id`、`query`、`provider`、命中摘要、注入上下文和时间戳。上线前评审原文保留策略。

## ONE Key 首版新增

### `one_key_devices`

`id`、`serialNumber`、`workspaceId`、`userId`、`status=active|revoked`、`publicKey`、`createdAt`、`lastUsedAt`、`revokedAt`。当前预绑定模式没有未激活状态或用户认领记录。

### 设备私钥与电脑安装身份

服务端数据库只保存 Ed25519 公钥，不存在独立 `device_credentials` 表；初始化响应只下载一次私钥，灌装到 U 盘 `.one/credential.json`。普通文件凭证仍可能被复制。

`installationId` 由电脑本地生成并保留，禁止随 U 盘灌装；它是本机安装身份而非硬件证明。服务器把此身份嵌入登录 challenge、登录码和 Session，并与当前在线 Launcher 匹配；同一枚 Key 插到电脑 B 不能为电脑 A 的旧 Session 提供在场证明。

### `device_challenges`

`id`、`deviceId`、`installationId`、随机 `nonce`、过期时间、使用时间、失败次数。当前登录 challenge 为 2 分钟，最多 5 次失败。请求级短时 challenge 则仅在内存，消费后删除，不形成周期性业务数据库写入。

### `one_time_login_codes`

只保存 Token 哈希：`deviceId`、`installationId`、`workspaceId`、`userId`、过期时间和兑换时间。当前 TTL 为 60 秒，必须单次使用。

### 浏览器 Session（非独立表）

当前使用签名 Session Token + HttpOnly Cookie，带 `sub`、`role`、`workspaceId`、`deviceId`、`installationId` 和过期时间，不存在独立 `sessions` 表。每个请求重新读取账号角色/启用状态、Membership 与 Key 状态，不能靠未过期 Token 绕过挂失或停用。缺失 installationId 的旧 Session 需要新版启动器重新登录。

## 强制约束

- 所有业务记录使用 `workspace_id` 作为首要查询边界；
- 设备只能绑定一个有效 Workspace，换绑必须审计；
- challenge 和登录码过期或使用后不能重放；
- Knowledge Connection 不能跨 Workspace 读取；
- 断开连接必须清除加密 API Key；
- Migration 进入共享环境后只能追加。

## 知识连接凭据

`knowledge_connections` 以 `workspace_id + provider` 唯一。GetNote 保存加密 API Key；Notion 保存加密 access token、refresh token、OAuth client secret、过期时间，以及用于展示的 Workspace 名称。公开接口只能返回状态、展示名称和检查时间，不能返回任何加密字段或上游用户标识。

`knowledge_connections.authorizationSession` 保存十分钟级别的嵌入式授权事务，包含 `workspaceId`、`userId`、连接器、协议、状态和过期时间。OAuth state 只保存哈希；设备码、PKCE verifier 等载荷加密保存。一个 Workspace 的同一连接器最多存在一笔进行中的事务；完成、取消或失败后立即清除，不能跨 Workspace/用户轮询或复用。它复用现有关系记录，不需要为短期状态增加独立数据库权限或迁移表。

知识凭据的新密文使用 Workspace、平台和字段名作为 AES-GCM 附加认证数据。数据库记录误绑定到另一账户时不能成功解密；V1 旧密文仅为滚动兼容保留。

## 本机执行

### `execution_tasks`

保存 `workspace_id`、`user_id`、`conversation_id`、作为上下文终点的 `source_message_id`、`device_id`、执行提供方、内部执行说明、目标目录显示名、状态和时间戳。公开序列化必须移除内部执行说明和设备 ID。

### `execution_events`

保存 `workspace_id`、`user_id`、`task_id`、事件类型、展示文本和时间戳。事件只能由与任务完全匹配的已认证设备写入；每个任务限制事件数量和单条长度。

## 模型与电力

- `models`：接口协议、Base URL、加密 API Key、模型 ID、公开展示名、默认状态，以及每百万输入/输出 Token 的对外电力价与采购成本；采购成本仅超管可见。
- `power_accounts`：`workspace_id + user_id` 精确绑定的微电力余额，reservedMicros 对应持久化的未决调用；重启不把未知用量当免费，而是转入待核对并重建预占。
- `power_ledger`：充值、赠送、调用、调整和退款；每条保存变动前后余额，调用条目关联模型与 usage。
- `recharge_orders`：申请电力、应付人民币、下单时汇率快照和订单状态。
- `model_usage_records`：输入/输出 Token、实扣、成本、请求 ID 和状态。
- 普通问答、执行指令整理和 Local Agent 每一步都先原子预占再结算，多个并发请求不能重复花同一份余额。使用记录以独立 ID 实现幂等结算，保存价格快照、用途、开始时间和耗时。状态为 pending/success/failed/needs_review/waived；source=provider/fixed/unknown（旧 estimated 仅兼容历史）。没有 usage 的文本调用不估算收费，等待人工核对；图片使用明确的固定单次售价与成本。
- 模型成本是按管理员进价配置计算的估算，不等于中转站实际账单；缺失成本必须显示未确认，赠送电力的消耗不能作为现金收入或实际利润。
- 当前 MySQL 存储仍由单进程加载业务状态并串行提交事务；部署必须保持 ONE 单实例。多进程/多机器扩容前必须改为数据库原子扣款/锁，不能直接增加实例。
- `audit_logs`：登录、模型配置、知识故障、充值和聊天完成等非内容操作事件；不得自动保存聊天正文或凭据。`beta.feedback` 是显式用户反馈事件，details 仅含 helped/not_solved、是否同意分享及可选说明；同一回答最新反馈计入统计，重复相同提交不新增事件。普通审计列表不展示说明，超管专用反馈接口只展示用户明确同意交出的说明。

## 本轮请求去重与消息连续性

### `chat_operations`（追加迁移 002）

- 精确绑定 `workspaceId + userId + operationId`，存 `payloadHash`、原 `requestId`、状态 pending/completed/failed/interrupted、对话/回答 ID、是否可重试和时间戳；不保存第二份问题或聊天正文。
- operationId 相同但 payloadHash 不同必须拒绝；同一对话有 pending 时禁止另一个新提交并行。
- completed 与回答入库在同一事务提交；重复请求查原消息，不重复调用或计费。原对话删除后仍保留去重 tombstone，旧请求不会重新执行。
- 启动恢复只把 pending 标为 interrupted，未知上游执行结果不自动重试。与模型 usage 的独立幂等结算是两层不同保护。
- 数据库唯一 lookup key 与工作区/用户/父对象索引由 `deploy/migrations/002-chat-operations.sql` 创建；先迁移后部署，运行账号不需要新增 DDL 权限。

### `messages` / `attachments`

- 消息保留 `attachmentIds`、`requestId`、`knowledgeDiagnostics`、`attachmentWarning`。重启恢复只挂回相同用户、Workspace 和对话的附件公开摘要，绝不返回 storagePath。
- 后续问题从同一对话最近的用户附件中选择上下文；当前上传优先，数量/图片数/文字预算有上限。超限、部分未纳入会留下明确提示。
- 知识诊断保留 used/no_match/not_connected/partial/failed 和脱敏原因；不把临时连接错误等同于永久撤销。知识连接的成功/失败更新须防止过时请求覆盖更新的授权或断开。
- 附件原件仍在应用私有文件存储；数据库记录与 COS 数据库备份不包含这些原件的完整异地副本。本轮完整附件/密钥备份与恢复演练暂缓。
- 新附件增加 `status`（uploading/queued/parsing/ready/failed）、`uploadedBytes`、`parseError`、`textChars`、`segmentCount`；沿用 JSON 记录存储，无表结构迁移。全文保存在原件旁的私有 `.segments`，`extractedText` 仅兼容旧记录。解析文件访问再次验证用户、Workspace 与对话。

### 内测有效使用统计

从精确用户/Workspace 的 `chat.completed` 事件统计完成回答、knowledgeUsed、第一次成功/知识回答、有效活跃天数和跨日再次使用；已完成本机任务另计。登录、失败调用及 Local Agent 内部模型步骤不冒充用户完成问答，不需要读取私人内容。

## V1 物理存储

- 每类业务对象使用独立 MySQL 表，每个对象独立一行；不再把完整系统状态写入单条 `app_state`。
- `workspace_id`、`user_id` 和父对象 ID 使用独立索引列，JSON 只承载当前 MVP 的完整对象结构。
- 用户名、Workspace slug、Workspace 成员关系、知识连接、ONE Key 序列号、一次性登录码和电力账户使用数据库唯一键防止重复。
- 每次业务变更在单个 InnoDB 事务内提交；失败时内存状态同步回滚。
- 首次切换自动从现有 `db.json` 导入；原文件和切换前环境配置保留为回退快照。
- 后续迁移只能通过追加 `schema_migrations` 版本完成，逐步把高频查询字段从 JSON 提升为普通列。


## 2026-10-10 企业基础准备

追加兼容字段：Workspace.kind/revision/company；WorkspaceMember.status/permissions；OfficialFeatureRecord.workspaceId/companyReleases；ModelUsageRecord.payerUserId；PowerLedgerEntry.actorUserId；RechargeOrder.corporatePayment。沿用 record_json 持久化，不重写历史迁移。公司账户主体 company:<workspaceId>，员工重启时不生成个人体验余额。

详细边界见 [企业基础准备](./ENTERPRISE-PREPARATION.md)。

## 个人会员额度与预占

复用 power_accounts / recharge_orders 的 JSON 记录，增加可选字段；不修改已有余额、不删旧流水、不改已共享 SQL migration。

- settings.membershipBilling：版本化目录及开关。2026-10 试行发布一次性启用，已保存配置在重新加载时保留。settings.membershipTrialRollout 为持久化启用标记；后续重启不得重新启用被管理员关闭的购买开关。
- recharge_orders.product：服务端商品快照，含价格、档位、月数、每月额度、配置版本。套餐 requestedMicros 为 0，不是普通充值。
- recharge_orders.fulfilledDeviceId / membershipActivatedAt：交付与激活分离。externalPaymentReference 记录线下首购唯一收款凭据。
- power_accounts.membershipPeriods：每月独立来源，含开始、到期、初始及剩余额度；未来月份不能提前使用，过期额度不并入钱包。升级平移未用完的普通会员时间，保留已消耗额度。
- power_accounts.powerHolds：以用量 ID 冻结本月额度和钱包来源。跨月结算扣原月份，不影响新月额度；未知用量待核对及重启后保留原来源。
- power_ledger.membershipMicros：会员支付部分；paidPrincipalMicros 仅为已充值本金，bonusMicros 包含会员及赠送额度，不能用赠送额度生成分身收入。

账号与订单精确绑定 workspaceId + userId，个人会员不能进入企业资金池。核验、发放和审计在同次 Store.mutate 中持久化；重复通知、重试及激活不会重复发放。

- 试行启用仅发布目录并固定新充值汇率为 ¥7 / 电力，不修改任何旧账户余额、充值本金、预留、会员周期或待付订单快照。旧电力展示为长期有效的额外额度；月额度不累计。新版不再允许创建金额/电力充值订单，只允许套餐订单。

- settings.membershipOnlyRollout：一次性切换会员制及老用户赠送的活动ID、执行时间、发放人数。重启不重复发放，未来新账号不参加此次活动。
- power_accounts.membershipWelcomeGift：每人一次的3个月普通会员赠送来源与生效时间，在一个已授权个人空间发放；已购买的周期不覆盖，赠送接在它们之后。赠送不是充值订单，不生成付款、钱包入账或本金。企业协议资金池独立，不参与个人会员赠送。


## 行业工作台私有状态（2026-11-04）

`User.industry` 为可选私有状态，包含电商任务、商品资料、模板、评价规则及版本、评价批次、用量授权与辅助操作回执。每条记录带 `workspaceId` 及 `userId` 或 `ownerId`，不因共用公司空间开放私人内容。该字段沿现有 users JSON/关系 payload 事务持久化，不新增顶层未注册集合或 DDL，并从 `PublicUser` 排除。

`IndustryStore` 在原 Store 事务内将领域集合投影与回写；禁止已存在记录的空间/所有者改绑。附件继续存在 ONE `attachments` 集合，私有 `conversationId=industry:commerce` 标记限定这些工具的素材；业务记录引用阻止通用附件接口误删。用量授权保存用户明确确认的总上限与原 ONE Key 绑定，模型用量仍由现有账本负责。

行业工作台收藏：`User.industry.favorites` 为可选私有数组，每条包含 `workspaceId`、`userId`、白名单 `workbenchId` 和 `updatedAt`。同一用户/空间/工作台仅一条，取消收藏删除该偏好。旧记录无字段时按空收藏读取，不改变其他工作台数据；`PublicUser` 不返回整个 `industry` 字段。

课程工作台沿用私有 `User.teaching`：课程持有材料、知识库授权引用和课程预算；活动对应四类工具的保存项。课程与活动可选 `deletedAt/deletedBy` 支持软删除；学生原提交、成绩、操作及账本不物理删除。活动可选 `slug/isOpen/sessionsRevokedAt/accessRevision` 支持独立开放与撤销，学生会话绑定具体活动及其访问版本。课程的 `materialRevision` 与 `sessionsRevokedAt` 分别表达资料变动和会话撤销，不再把任意修改时间等同于关闭整个课程。新增字段兼容旧课程链接与快照，不新增 DDL。

学生会话与提交的 `participantClass` 班级兼容旧记录；名字、班级由学生自己的课程会话绑定，不接受上传请求伪造另一个学生的身份。教师试问/试玩操作标记 `preview` 并按具体活动、对话编号隔离历史，不计入学生学情。

活动的可选 `publicRevision` 将学生任务版本与内部评分版本分开。只修改私有评分要求不改变学生已打开的任务版本，学生仍可提交附件并核对同一原请求；提交快照继续记录实际内部活动版本。

作业原始 `activitySnapshot` 不变。教师在收件后明确采用新版标准时，保存独立 `gradingSnapshot`、递增 `gradingRevision` 及绑定时间，清除尚未发布的旧建议。AI 操作与人工复核核对该版本；晚到的旧评分不覆盖新依据，已发布成绩不能通过换标准改写。私有文件仍通过课程、所有者或学生会话精确鉴权；被课程、作业、原始快照或评阅快照引用的原件不能由上传清理接口删除。

通用附件六条读取、下载、分片、完成、重试、删除路径拒绝 `conversationId=teaching:*` 的文件；教学文件必须通过课程专用路径重新验证当前课程与会话，回收站状态不能被通用接口绕过。

### ONE 号

保留既有用户主键和设备归属。个人用户、管理员及已有个人 Key 记录的历史访客在 `users.record_json` 内持久化可选的 `oneNumber`。普通访客及企业空间账号不会因这次升级统一发号。历史账号首次加载补号，后续开户或符合条件时发号，停用和改名保留。展示号不用于登录、跨工作空间查找私人资料或合并外部身份。

发号事务先锁已有的 `system_settings.main`，核对已提交号码后分配。旧库须按原部署方式先停写再切换，避免旧进程覆盖新增字段。原有进程缓存仍需单写入服务。已有重复、异常或并发变动的持久化号码会阻止覆盖，应先核对原始记录。无需新增表或手工执行 DDL。

发布前只读检查用户表主键与 JSON 内部 ID 是否一致。出现 `ONE_ACCOUNT_ID_REVIEW_REQUIRED` 时保留当前服务并单独核对历史记录，不自动改号或合并账号。用户及设备新增均使用 INSERT，唯一键冲突时整个事务回滚。更新设备时同时匹配序列号、用户、空间、业务设备 ID 与原状态，兼容历史表中设备主键与业务 ID 不同的存量行。无法从现存行还原已被旧版本覆盖的历史记录。
