export type DuplicateStatus = 'unique' | 'exact' | 'similar'

export type DuplicateScope = 'library' | 'batch'

export interface DuplicateMatch {
  scope: DuplicateScope
  imageFile: string
  title: string
  distance?: number
}

export interface DuplicateCheckItem {
  fileName: string
  sha256: string | null
  dhash: string | null
  status: DuplicateStatus
  match: DuplicateMatch | null
}
