# 按创作者Handle处理功能说明

## 功能概述

新增了根据创作者Handle直接处理指定达人记录的功能。当在发起请求时携带了创作者的handle参数，系统会优先根据该handle查找飞书多维表格中对应的记录，并处理该记录的分析任务。

## 功能特点

1. **优先级处理**: 携带handle参数的请求优先于自动查找待处理记录
2. **智能搜索**: 根据handle精确匹配飞书多维表格中的记录
3. **随机选择**: 如果找到多条记录，随机选择一条进行处理
4. **条件检查**: 只有当"Gemini达人分析报告"和"审核意见"字段都为空时才发起分析请求
5. **避免重复**: 如果记录已经完成分析，会跳过处理并返回相应提示
6. **友好提示**: 如果找不到对应记录，返回清晰的提示信息
7. **向后兼容**: 不携带handle参数时，保持原有的自动处理逻辑

## 请求格式

### 携带handle的请求

```json
{
  "creatorHandle": "达人handle名称"
}
```

**注意**: 
- handle名称不包含@前缀
- 系统会自动为搜索值添加@前缀以匹配飞书多维表格中的格式
- 例如：如果达人的handle是"@test_creator"，则请求参数应该是"test_creator"

### 不携带handle的请求

```json
{}
```

或者直接发送空请求体，系统会使用原有的自动查找逻辑。

## 处理流程

### 1. 携带handle的请求处理流程

```
请求携带creatorHandle参数
    ↓
根据handle搜索飞书多维表格
    ↓
是否找到记录？
    ├─ 是 → 随机选择一条记录
    └─ 否 → 返回错误提示
    ↓
检查分析状态（Gemini达人分析报告 + 审核意见）
    ↓
是否已完成分析？
    ├─ 是 → 返回已处理提示
    └─ 否 → 标记为已发起分析请求
    ↓
继续后续分析流程
```

### 2. 不携带handle的请求处理流程

```
请求不携带creatorHandle参数
    ↓
使用原有逻辑查找待处理记录
    ↓
是否找到待处理记录？
    ├─ 是 → 处理该记录
    └─ 否 → 返回无待处理记录信息
```

## 代码实现

### 新增函数

#### `searchRecordsByHandle(creatorHandle: string, env: Env)`

**功能**: 根据创作者Handle搜索飞书多维表格中的记录

**参数**:
- `creatorHandle`: 创作者Handle（不包含@前缀）
- `env`: 环境变量对象

**返回**: 找到的记录数组，如果没有找到则返回空数组

**实现逻辑**:
```typescript
// 注意：飞书多维表格中的handle值包含@前缀，所以需要添加@前缀进行搜索
const searchValue = creatorHandle.startsWith('@') ? creatorHandle : `@${creatorHandle}`;

const payload = {
  filter: {
    conditions: [
      {
        field_name: '创作者 Handle',
        operator: 'is',
        value: searchValue
      }
    ]
  },
  page_size: 100
};
```

### 修改的主要逻辑

#### 请求处理逻辑

```typescript
// 解析请求体，检查是否携带了创作者handle参数
let requestBody: any = {};
try {
  const requestText = await request.text();
  if (requestText) {
    requestBody = JSON.parse(requestText);
  }
} catch (parseError) {
  console.log('No valid JSON body in request, proceeding with default logic');
}

// 检查是否携带了创作者handle参数
if (requestBody.creatorHandle) {
  // 根据handle搜索记录
  const foundRecords = await searchRecordsByHandle(requestBody.creatorHandle, env);
  
  if (foundRecords.length === 0) {
    return new Response(JSON.stringify({ 
      success: false, 
      message: `请先新增此达人"${requestBody.creatorHandle}"至多维表格` 
    }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // 若有多行，则随机取一行
  const randomIndex = Math.floor(Math.random() * foundRecords.length);
  recordData = foundRecords[randomIndex];
} else {
  // 原有的逻辑：查找下一条需要处理的记录
  recordData = await findNextRecordToProcess(env);
}
```

## 响应格式

### 成功响应

```json
{
  "success": true,
  "message": "Successfully processed record [record_id]."
}
```

### 错误响应

#### 1. 找不到对应记录

```json
{
  "success": false,
  "message": "请先新增此达人\"[handle]\"至多维表格"
}
```

**HTTP状态码**: 404

#### 2. 无待处理记录（不携带handle时）

```json
{
  "success": true,
  "message": "No pending records found to process."
}
```

#### 3. 其他错误

```json
{
  "success": false,
  "error": "错误详情"
}
```

**HTTP状态码**: 500

## 使用示例

### 示例1: 处理指定达人的记录

**请求**:
```bash
curl -X POST https://your-worker.your-subdomain.workers.dev \
  -H "Content-Type: application/json" \
  -d '{"creatorHandle": "test_creator"}'
```

**响应**:
```json
{
  "success": true,
  "message": "Successfully processed record rec123456789."
}
```

### 示例2: 处理已完成的达人

**请求**:
```bash
curl -X POST https://your-worker.your-subdomain.workers.dev \
  -H "Content-Type: application/json" \
  -d '{"creatorHandle": "completed_creator"}'
```

**响应**:
```json
{
  "success": true,
  "message": "记录 rec123456789 已经完成分析，无需重复处理",
  "recordId": "rec123456789",
  "status": "already_processed"
}
```

### 示例3: 处理不存在的达人

**请求**:
```bash
curl -X POST https://your-worker.your-subdomain.workers.dev \
  -H "Content-Type: application/json" \
  -d '{"creatorHandle": "non_existent_creator"}'
```

**响应**:
```json
{
  "success": false,
  "message": "请先新增此达人\"non_existent_creator\"至多维表格"
}
```

### 示例4: 自动处理待处理记录

**请求**:
```bash
curl -X POST https://your-worker.your-subdomain.workers.dev
```

**响应**:
```json
{
  "success": true,
  "message": "Successfully processed record rec123456789."
}
```

## 日志输出

### 携带handle的请求日志

```
Step 1: Processing request with specified creator handle: test_creator
Searching for records with creator handle: test_creator
Search payload: {
  "filter": {
    "conditions": [
      {
        "field_name": "创作者 Handle",
        "operator": "is",
        "value": "@test_creator"
      }
    ]
  },
  "page_size": 100
}
Found 2 records for creator handle: test_creator
Selected record rec123456789 from 2 found records
```

### 找不到记录的日志

```
Step 1: Processing request with specified creator handle: non_existent_creator
Searching for records with creator handle: non_existent_creator
No records found for creator handle: non_existent_creator
```

## 测试

可以使用 `test-handle-search.js` 文件进行功能测试：

```bash
node test-handle-search.js
```

## 注意事项

1. **Handle格式**: 请求中的handle参数不包含@前缀，系统会自动添加@前缀以匹配飞书多维表格中的格式
2. **字段匹配**: 确保飞书多维表格中的"创作者 Handle"字段名称与代码中使用的名称一致
3. **权限要求**: 确保访问令牌具有搜索飞书多维表格的权限
4. **随机选择**: 当找到多条记录时，系统会随机选择一条进行处理，确保负载均衡
5. **错误处理**: 系统会优雅地处理各种错误情况，并提供清晰的错误信息

## 兼容性

- **向后兼容**: 不携带handle参数的请求会使用原有的自动处理逻辑
- **不影响现有功能**: 新增功能不会影响现有的自动处理功能
- **API兼容**: 原有的API调用方式仍然有效

## 部署说明

1. 确保代码已正确修改并保存
2. 使用 `wrangler deploy` 部署到Cloudflare Workers
3. 测试新功能是否正常工作
4. 监控日志确保功能正常运行 