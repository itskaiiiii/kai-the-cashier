import { execFile } from 'node:child_process'
import { mkdir, rename, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const source = fileURLToPath(new URL('../native/ocr.m', import.meta.url))
const cache = fileURLToPath(new URL('../.cache/', import.meta.url))
const binary = cache + 'vision-ocr-' + process.arch
let building

async function build() {
  const existing = await stat(binary).catch(() => null)
  if (existing && existing.mtimeMs >= (await stat(source)).mtimeMs) return
  await mkdir(cache, { recursive: true })
  const tmp = binary + '.' + process.pid
  await run('/usr/bin/xcode-select', ['-p'])
  await run(
    '/usr/bin/clang',
    [
      '-fobjc-arc',
      source,
      '-framework',
      'Foundation',
      '-framework',
      'Vision',
      '-framework',
      'ImageIO',
      '-framework',
      'CoreGraphics',
      '-o',
      tmp,
    ],
    { timeout: 45000 }
  )
  await rename(tmp, binary)
}

// Vision measures y from the bottom and can return each price as a separate block.
// Put labels and amounts from the same row back together before parsing totals.
export function readingOrder(blocks) {
  const rows = []
  for (const block of blocks.toSorted((a, b) => b.y - a.y)) {
    const row = rows.at(-1)
    if (row && row[0].y - block.y < 0.5 * Math.min(block.h, row[0].h)) {
      row.push(block)
    } else {
      rows.push([block])
    }
  }
  return rows
    .map((row) =>
      row
        .sort((a, b) => a.x - b.x)
        .map((b) => b.text)
        .join(' ')
    )
    .join('\n')
    .trim()
}

export async function ocr({ mime, bytes }) {
  if (process.platform !== 'darwin') {
    throw new Error('本地图片识别需要 macOS。请配置 OpenAI API 密钥，或粘贴账单文字。')
  }
  if (!mime?.startsWith('image/') || !bytes?.length) throw new Error('请上传有效的账单图片。')
  try {
    building ??= build().finally(() => {
      building = undefined
    })
    await building
  } catch {
    throw new Error('无法编译本地识别工具。请安装 Xcode 命令行工具，或粘贴账单文字。')
  }

  let result
  try {
    const job = run(binary, [], { timeout: 30000, killSignal: 'SIGKILL' })
    // If the helper exits early, report the process error instead of EPIPE.
    job.child.stdin.on('error', () => {})
    job.child.stdin.end(bytes)
    result = readingOrder(JSON.parse((await job).stdout))
  } catch (error) {
    if (error.code === 2) throw new Error('无法读取图片，请改用 JPEG 或 PNG 文件。')
    throw new Error('Mac 本地识别失败，请换一张清晰的账单照片或粘贴文字。')
  }
  if (!result) throw new Error('图片里没有识别到文字，请重拍或粘贴账单文字。')
  return result
}
