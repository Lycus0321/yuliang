### 安装与校验

在 Assets 下载 `yuliang-android.apk` 和同名 `.sha256` 文件，放在同一目录。Android 直连拓竹 API，无需部署 Worker。

- 同包名、同签名且版本号不回退时可覆盖安装。
- **从旧调试签名版迁移**：正式签名不同，无法直接覆盖。请先导出偏好并另行记下已处理任务，再卸载旧版、安装新版。卸载会清除本机打印记账记录，偏好 JSON 不包含这些记录。
- Linux：运行 `sha256sum -c yuliang-android.apk.sha256`。Windows PowerShell：运行 `Get-FileHash .\yuliang-android.apk -Algorithm SHA256`，与校验文件首列比较。若不一致，请勿安装。
