# Obsidian LinkHealer

死链修复增强插件 — 扫描并修复 Obsidian 死链，支持 Ollama 本地 AI 辅助修复。

## 功能

- **全库死链扫描**：检测所有 `[[链接]]`，验证目标文件是否存在
- **自动匹配修复**：基于文件名编辑距离自动推荐匹配项
- **AI 辅助修复**：对接 Ollama 本地大模型，对不确定的死链提供上下文分析
- **批量处理**：支持多条死链一次性提交 AI 分析并批量修复
- **修复快照**：每次修复自动记录快照，支持一键回滚
- **排除路径**：可配置不扫描的目录

## 安装

1. 下载 Releases 中的 `main.js` + `manifest.json` + `styles.css`
2. 放入 vault 的 `.obsidian/plugins/linkhealer/` 目录
3. 在 Obsidian 设置 → 第三方插件中启用

## 开发

```bash
git clone <repo>
npm install
npm run dev    # 开发模式（监听编译）
npm run build  # 生产构建
```

## 设置

| 配置项 | 默认值 | 说明 |
|--------|--------|------|
| Ollama API 地址 | http://localhost:11434 | Ollama 服务地址 |
| Ollama 模型 | llama3 | 模型名称 |
| AI 温度 | 0.3 | 越低越稳定 |
| 排除路径 | .git, node_modules, .obsidian, tmp | 不扫描的目录 |
| 自动备份 | 开启 | 修复前自动备份 |
| AI 建议 | 开启 | 启用 AI 辅助分析 |

## 技术栈

- TypeScript + esbuild
- Obsidian API (ItemView / Modal)
- Ollama REST API (OpenAI 兼容格式)
- Levenshtein 距离模糊匹配