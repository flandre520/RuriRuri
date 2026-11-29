export type MemeType = 'gif' | 'png' | 'webp' | 'svg' | 'jpg';

export interface MemeItem {
  id: string;
  title: string;
  category: string;
  tags: string[];
  type: MemeType;
  aspectRatio: number; // height / width ratio for realistic waterfall flow
  width: number;
  height: number;
  fileSize: string;
  isFavorite: boolean;
  usageCount: number;
  createdAt: string;
  // Visual presentation: either custom SVG renderer id or image url/data
  svgType?: string;
  accentColor?: string;
  textColor?: string;
  caption?: string;
  bgTone?: 'teal' | 'warm-amber' | 'warm-cream' | 'mint' | 'peach' | 'sky';
  // Real imported image: file name inside userData/memes (served via memefile:// protocol)
  imageFile?: string;
}

export type MemeEdit = Partial<Pick<MemeItem, 'title' | 'category' | 'tags' | 'caption'>>;

export interface CategoryItem {
  id: string;
  name: string;
  icon: string;
  count: number;
  color?: string;
}

export const SYSTEM_CATEGORY_IDS = ['all', 'fav', 'recent', 'gif'] as const;

export const isSystemCategory = (id: string): boolean =>
  (SYSTEM_CATEGORY_IDS as readonly string[]).includes(id);
