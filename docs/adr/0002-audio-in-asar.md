# ADR 0002：音频打进 app.asar

- **状态**：已采纳（M6 打包）
- **背景**：早期设计是「安装包不含素材，首启走导入向导指定素材目录」，理由是体积与版权。但落地后暴露三个问题：用户装完是空壳，必须先找素材才能用；导入向导要额外做目录选择、完整性校验、缺失提示三套逻辑；素材路径从「用户选的任意目录」变成不可控输入，`resolveAssetFile` 的多根探测反而更难收敛。而数据侧已经定型：素材按级别分目录（`assets/raw/cet4`、`assets/raw/cet6`），`audio_assets.file_path` 只存级别内相对路径，解析入口只有 `resolveAssetFile(file_path, level)` 一处，随包分发不会引出第二套查找逻辑。当前素材量级：52 个音频文件、合计约 325MB。
- **决策**：`electron-builder.yml` 的 `files` 收 `assets/raw/cet4/**/*.{m4a,mp3}` 与 `assets/raw/cet6/**/*.{m4a,mp3}`，直接进 `app.asar`（安装后只有一个 asar，看不到散落音频）；`extraResources` 只保留 `migrations/` 与 `resources/`（词库 json）。打包态素材根只允许四类：`<userData>/assets`、`process.resourcesPath/assets`、`<exeDir>/{resources/,}assets`、`<appPath>/assets/raw/<level>`；开发目录（cwd 及其上溯）只在非打包态参与，外部目录必须用 `CET6_DEV_ASSETS` 显式开启。`dist:win` 前置 `scripts/check-assets.mjs`，两个级别任一缺失或无音频即 `exit 1`。
- **后果**：
  - 收益：开箱可播，无首启向导；路径来源单一，打包态只有四类根，冒烟测试不会误命中开发机目录；用户仍可用 `<userData>/assets` 覆盖内置素材。
  - 代价：安装包体积随素材线性增长（当前音频约 325MB，另需为程序本体留余量），分发渠道与下载体验受此约束；asar 内文件不可就地修改，替换素材只能走 `<userData>/assets`；每次构建都要重新打包全部音频，构建时间变长；electron-builder 对缺素材不报错，必须靠 `check-assets.mjs` 兜底。
  - 合规：素材随包分发即构成再分发，版权责任由发布方承担，不能只当作技术选择。
  - 验证纪律：测打包结果前必须确认 `<userData>/assets` 不是软链，否则根目录探测会跟随软链读到开发机素材，把「素材没打进去」测成通过。
- **失效条件**：素材总量超过可接受上限（例如突破 1GB 或分发渠道单包限制）；版权方要求不得随包分发；需要音频增量更新（只换一套卷而不重装整个应用）；或改为在线流式播放。任一条件成立即回退到「素材包单独下载 / `extraResources` 外置」方案。
