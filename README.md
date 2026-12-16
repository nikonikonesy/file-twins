![File Twins · 只读重复文件查找工具](./cover.svg)

**按内容查找重复文件**　·　Node.js 22+　·　零第三方依赖　·　只读

同一份讲义，下载了三次，文件名却都不同。File Twins 根据内容找出这些副本，按重复字节数从大到小排列。扫描和计算都在本地完成，不上传、不移动、不删除文件。

[快速开始](#快速开始) · [示例报告](#示例报告) · [实现与边界](#实现与边界) · [测试](#测试)

## 快速开始

下载并解压仓库，在 `twins.mjs` 所在目录打开终端。先用当前文件夹试跑，再将 `.` 换成要检查的目录。

```sh
node twins.mjs .
node twins.mjs . --min-size 10MiB
node twins.mjs . --json
```

若要检查下载目录，Windows PowerShell 可用 `node twins.mjs "$HOME\Downloads"`，macOS 或 Linux 可用 `node twins.mjs "$HOME/Downloads"`。

| 参数 | 用途 |
| --- | --- |
| `--min-size 10MiB` | 只看单个文件至少 10 MiB 的副本。支持正整数和 B、KiB、MiB、GiB、TiB，默认 1 B |
| `--json` | 输出完整哈希、绝对路径、精确字节数和错误列表 |
| `--help` | 显示命令帮助 |

## 示例报告

假设两份笔记各含三个字节 `abc`，另有一份不同大小的文件。前两份需要计算哈希，最后一份只需查看大小。

```text
File Twins · 1 group · 3 B redundant

3 B redundant · 2 × 3 B · SHA-256 ba7816bf8f01
  "/demo/copy.txt"
  "/demo/notes.txt"

3 files · 2 hashed · 0 errors
```

重复量按每组保留一份计算。例如三份相同的 20 MiB 课件计为 40 MiB 重复内容。磁盘压缩或共享存储可能影响实际可用空间，清理前请人工复核。

<details>
<summary>在其他 Node.js 脚本里调用</summary>

```js
import { scan } from './twins.mjs'

const report = await scan('.', { minBytes: 1024 })
console.log(report.duplicateBytes)
for (const { paths, extra } of report.groups) {
  console.log(paths.length, extra)
}
```

`files` 统计符合大小条件的非空文件，`hashed` 统计成功计算哈希的候选项。`errors` 非空时报告可能不完整。命令行退出码 0 代表完成，1 代表部分路径出错，2 代表参数或根目录错误。

</details>

## 实现与边界

1. **收集元数据**　递归遍历子目录，跳过内部符号链接。通过设备号和 inode 合并同一文件的硬链接。
2. **按大小分组**　大小不同的文件一定不同。跳过单文件组，避免读取这些文件的内容。
3. **流式校验**　逐个计算候选项的 SHA-256，读取后复查文件状态。内存主要用于路径和元数据，无需一次装入整个大文件。

建议在稳定的本地目录中运行。扫描不会锁定文件，无法保证捕获所有并发写入。报告包含绝对路径，分享前请脱敏。若重定向输出，请将报告写到扫描范围之外。

## 测试

运行 `node --test`。测试覆盖中文子目录、同大小不同内容、空文件、硬链接、无效路径、排序、大小阈值和 JSON 输出。文件系统禁止创建硬链接时，会跳过该项。
