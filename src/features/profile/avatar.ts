/** 头像文件处理：校验类型/体积，居中裁切到正方形并压缩为 JPEG data URL。 */

export const AVATAR_ACCEPT = 'image/png,image/jpeg,image/webp'
export const AVATAR_MAX_INPUT_BYTES = 12 * 1024 * 1024
export const AVATAR_MAX_SIDE = 512
export const AVATAR_MAX_OUTPUT_CHARS = 2_800_000

export type AvatarErrorCode = 'type' | 'size' | 'read' | 'encode'

export class AvatarImageError extends Error {
  code: AvatarErrorCode

  constructor(code: AvatarErrorCode) {
    super(code)
    this.code = code
    this.name = 'AvatarImageError'
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new AvatarImageError('read'))
    img.src = url
  })
}

export async function fileToAvatarDataUrl(file: File, maxOutputChars = AVATAR_MAX_OUTPUT_CHARS): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new AvatarImageError('type')
  }
  if (file.size > AVATAR_MAX_INPUT_BYTES) {
    throw new AvatarImageError('size')
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await loadImage(objectUrl)
    const sourceWidth = img.naturalWidth || img.width
    const sourceHeight = img.naturalHeight || img.height
    if (!sourceWidth || !sourceHeight) throw new AvatarImageError('read')

    const side = Math.min(sourceWidth, sourceHeight)
    const sx = Math.floor((sourceWidth - side) / 2)
    const sy = Math.floor((sourceHeight - side) / 2)
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new AvatarImageError('encode')

    for (const size of [AVATAR_MAX_SIDE, 256, 128, 64]) {
      const outputSide = Math.min(size, side)
      canvas.width = outputSide
      canvas.height = outputSide
      ctx.fillStyle = '#f5f3ef'
      ctx.fillRect(0, 0, outputSide, outputSide)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, sx, sy, side, side, 0, 0, outputSide, outputSide)
      for (const quality of [0.86, 0.76, 0.66]) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality)
        if (dataUrl.length <= maxOutputChars) return dataUrl
      }
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
  throw new AvatarImageError('encode')
}
