export type QQFaceTypeFilter = 'all' | 'gif' | 'jpg' | 'png'

export type QQFaceExt = 'jpg' | 'gif' | 'png'

export interface QQFaceItemMeta {
  index: number
  ordinal: number
  name: string
  ext: QQFaceExt
  size: number
}

export interface QQFacePageItem extends QQFaceItemMeta {
  thumbnailDataUrl: string | null
}

export interface QQFaceScanResult {
  available: boolean
  path: string
  total: number
  counts: Record<QQFaceExt, number>
  error?: string
}

export interface QQFacePageQuery {
  dbPath: string
  page: number
  pageSize: number
  filter: QQFaceTypeFilter
}

export interface QQFaceStageInput {
  dbPath: string
  indexes: number[]
}

export interface QQFacePage {
  items: QQFacePageItem[]
  total: number
  page: number
  pageSize: number
}
