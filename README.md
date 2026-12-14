# Endfield Studio 数据备份

源码与初始缓存的快照时间为 2026-12-15 04:02:11（UTC+8）。这个独立分支保留了本机备份的目录结构。应用源码的版本信息和未提交变更清单见 [SNAPSHOT.json](SNAPSHOT.json)。

| 目录 | 内容 |
| --- | --- |
| [data/work/warfarin-cache](data/work/warfarin-cache) | 客户端主缓存，共 280 个文件，含目录索引、模型、纹理、动作、音频和元数据 |
| [Endfield-Studio](Endfield-Studio) | 快照时的 815 个源码及项目文件，含 [下载脚本](Endfield-Studio/scripts/research/warfarin_fetch.py) |
| [scene-check](Endfield-Studio/work/scene-check/work/warfarin-cache) 和 [scene-native](Endfield-Studio/work/scene-native/work/warfarin-cache) | 两份独立测试缓存，共 25 个文件 |

## 本次补充的角色

本次为下表四个角色补齐模型、配套纹理、动作索引、表情、菜单和镜头配置。主缓存新增 80 个文件，复用 39 个已有文件。逐项清单见 [WHITELIST.json](WHITELIST.json)。

| 角色 | ID | 主模型 | 动作目录 | 默认待机 | 展示待机 | 对话待机 |
| --- | --- | --- | --- | --- | --- | --- |
| 赛希 | `chr_0011_seraph` | [模型](data/work/warfarin-cache/models/3ae9f02be2e2bac9.bin) | [索引](data/work/warfarin-cache/data/e105aa20a67bc255.json) | [默认](data/work/warfarin-cache/clips/cac6253ac34da93e.bin) | [展示](data/work/warfarin-cache/clips/3dcf8555ebf01bd8.bin) | [对话](data/work/warfarin-cache/clips/1cac01259c5539f4.bin) |
| 洁尔佩塔 | `chr_0013_aglina` | [模型](data/work/warfarin-cache/models/968aea11dc76ab39.bin) | [索引](data/work/warfarin-cache/data/8ff05d3718a5c60e.json) | [默认](data/work/warfarin-cache/clips/46f87b0e2f24ee0d.bin) | [展示](data/work/warfarin-cache/clips/d9c4c9a5c52f0135.bin) | [对话](data/work/warfarin-cache/clips/46f87b0e2f24ee0d.bin) |
| 管理员（女） | `chr_0003_endminf` | [模型](data/work/warfarin-cache/models/b1054a26637cf371.bin) | [索引](data/work/warfarin-cache/data/5e573ed4962300b1.json) | [默认](data/work/warfarin-cache/clips/b40734c93a43bb72.bin) | [展示](data/work/warfarin-cache/clips/87d212d77509d946.bin) | [对话](data/work/warfarin-cache/clips/700fa8b7971cef36.bin) |
| 管理员（男） | `chr_0002_endminm` | [模型](data/work/warfarin-cache/models/858a5f03b6a28078.bin) | [索引](data/work/warfarin-cache/data/660874e353ba070e.json) | [默认](data/work/warfarin-cache/clips/0a0ed89670042105.bin) | [展示](data/work/warfarin-cache/clips/95891765fbe14d7b.bin) | [对话](data/work/warfarin-cache/clips/bcd6565cf46c9b93.bin) |

本次备份 11 个不同的待机片段。洁尔佩塔的默认待机和对话待机共用一个文件。其他动作可按需在线加载。上表链接指向缓存文件，恢复时请按下文复制整个主缓存，保留原始文件名。

## 校验与恢复

下载此分支并解压，在包含 `SHA256SUMS` 的目录中运行以下命令。

```sh
shasum -a 256 -c SHA256SUMS
```

退出 Studio，先保留一份当前缓存，再按 [README.txt](README.txt) 恢复主缓存。测试缓存与主缓存分开保存。索引列出的其他数据仍需联网读取。

数据来源为 [Warfarin Studio](https://studio.warfarin.wiki/)。项目代码的许可见 [LICENSE](Endfield-Studio/LICENSE)，第三方素材的权利归各自权利人所有。
