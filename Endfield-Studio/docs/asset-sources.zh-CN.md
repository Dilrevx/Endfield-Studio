# 《终末地》预览器可用的数据源

2026 年 12 月 13 日核对。以下均为第三方项目，目录和接口可能随版本变化。代码仓库和 Mac 应用不附带远端模型、动作或贴图。

| 来源 | 实际内容 | 对当前 Mac 版的用途 |
| --- | --- | --- |
| [Warfarin Studio](https://studio.warfarin.wiki/) | 角色模型、独立纹理、动作索引和部分剧情清单 | 在线角色库和剧情预览已接入。实测目录列出 36 个角色、4 段剧情。角色库与剧情目录彼此独立。 |
| [4163 的莱万汀资料库](https://github.com/4163/laevatain-assets) | 语音、图片、资料和资产路径。抽查的[动作文件](https://github.com/4163/laevatain-assets/blob/main/assets/assets/beyond/arts/entity/actor/lady/laevat/animations/3c/a_actor_laevat_relax_sp_02.fbx)实际是 JSON 描述。 | 可用于核对命名。未验证有可直接加载的整套骨骼模型。 |
| [EndfieldData](https://github.com/rmxlinux/EndfieldData) | 配置表、Lua 和 JSON 数据。作者说明用脚本生成、手动更新。 | 适合查表和关联 ID。 |
| [ak-endfield-api-archive](https://github.com/daydreamer-json/ak-endfield-api-archive) | 用 GitHub Actions 自动归档接口响应，跟踪版本和资源清单。 | 可用于发现版本变更，未提供可直接导入的角色包。 |
| [fluorite.moe](https://github.com/Eltik/fluorite.moe) | 作者描述了无需本机游戏安装的数据提取流程，列出的输出包括表格、配置和纹理。 | 仅核过文档，未验证其支持角色、骨架和动画的完整导出。 |
| [Endfield-map-extractor](https://github.com/An1X3R/Endfield-map-extractor) | 基于本地游戏数据导出 Blender 场景、角色、骨架和动作。仓库只提供工具。 | 后续补场景时有参考价值。未在本机执行。 |

## 本机查看

从「在线角色库」按名字查找。诀对应 Arcane，动作清单有 480 条。祀对应 Si，动作清单有 548 条。数字包括短片段和可能需要配套道具的动作。可先搜索 `ui overview loop` 或 `dialog state idle loop`。单个片段的显示效果会受材质、角色朝向、缺失的道具和叠加动画影响。

[预览器说明](macos-stage.md)列出操作、缓存位置与当前支持范围。
