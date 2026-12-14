# Endfield Studio 数据备份

快照时间为 2026-12-15 04:02:11（UTC+8）。这个独立分支保留了本机备份的目录结构。应用源码的版本信息和未提交变更清单见 [SNAPSHOT.json](SNAPSHOT.json)。

| 目录 | 内容 |
| --- | --- |
| [data/work/warfarin-cache](data/work/warfarin-cache) | 客户端主缓存，共 200 个文件，含目录索引、模型、纹理、动作、音频和元数据 |
| [Endfield-Studio](Endfield-Studio) | 快照时的 815 个源码及项目文件，含 [下载脚本](Endfield-Studio/scripts/research/warfarin_fetch.py) |
| [scene-check](Endfield-Studio/work/scene-check/work/warfarin-cache) 和 [scene-native](Endfield-Studio/work/scene-native/work/warfarin-cache) | 两份独立测试缓存，共 25 个文件 |

## 校验与恢复

下载此分支并解压，在包含 `SHA256SUMS` 的目录中运行以下命令。

```sh
shasum -a 256 -c SHA256SUMS
```

退出 Studio，先保留一份当前缓存，再按 [README.txt](README.txt) 恢复主缓存。测试缓存与主缓存分开保存。这里只包含快照时已经缓存的文件，索引列出的其他数据仍需联网读取。

数据来源为 [Warfarin Studio](https://studio.warfarin.wiki/)。项目代码的许可见 [LICENSE](Endfield-Studio/LICENSE)，第三方素材的权利归各自权利人所有。
