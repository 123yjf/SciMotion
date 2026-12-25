# 参与 SciMotion

欢迎提交能复现的问题、小范围修复和自包含的科普场景。新场景应使用可公开的原创或已有授权的素材，并写清演示假设与验证方法。

1. 从 `main` 建立分支。提交前检查本仓库的 Git 署名和邮箱，避免无意公开个人信息。
2. 运行 `make setup`、`make test`。涉及桌面应用时，在支持的 Mac 上运行 `make test-app`。例子应能在没有在线凭据的环境中验证。
3. 只暂存经过审阅的文件。新增或移除文件时，逐项检查并同步修改 `tools/public-files.txt`，再运行 `make check` 和 `git diff --cached --check`。
4. 在 PR 中说明要解决的问题、验证方式和已知限制。界面变更请附合成内容的截图。请勿提交用户工程、登录信息、个人路径或原始录音。

保持 Swift 与 CommonJS 文件现有的缩进和命名风格。若更改工程格式，请说明旧工程的兼容性。安全问题参见 [SECURITY.md](SECURITY.md)。

贡献按本项目的 [Apache-2.0](LICENSE) 许可提交。维护者发布前请阅读[发布流程](docs/PUBLISHING.md)。
